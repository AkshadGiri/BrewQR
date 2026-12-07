import type { RepaymentMode } from "@prisma/client";
import { prisma, withTx, type Tx } from "../db";
import { AppError, Errors } from "../errors";
import { ref } from "../ids";
import { audit, type Actor } from "../audit";
import { EventBag, Rooms } from "../realtime";
import { formatINR } from "../money";
import { confirmOrderAndCreateKot, lockPayment, notify, transitionPayment } from "./core";
import { cancelOrderAfterRefund, getOrCreateWallet, postWalletEntry } from "./wallet.service";
import type { InitiateResult, PaymentMethodService, RefundInput, RefundResult } from "./types";

type CreditRow = { id: string; userId: string; isEnabled: boolean; limitPaise: number; outstandingPaise: number };

/** SELECT ... FOR UPDATE — serialises every credit operation for one customer. */
async function lockCredit(tx: Tx, userId: string): Promise<CreditRow | null> {
  const rows = await tx.$queryRaw<CreditRow[]>`
    SELECT id, "userId", "isEnabled", "limitPaise", "outstandingPaise"
    FROM "CustomerCredit" WHERE "userId" = ${userId} FOR UPDATE`;
  return rows[0] ?? null;
}

export async function creditSummary(userId: string) {
  const c = await prisma.customerCredit.findUnique({ where: { userId } });
  const cafeUser = await prisma.user.findUnique({ where: { id: userId }, include: { cafe: true } });
  const globalOn = cafeUser?.cafe.udhaarGlobal ?? false;
  if (!c) return { enabled: false, limitPaise: 0, outstandingPaise: 0, availablePaise: 0 };
  const enabled = c.isEnabled && globalOn;
  return {
    enabled,
    limitPaise: c.limitPaise,
    outstandingPaise: c.outstandingPaise,
    availablePaise: enabled ? Math.max(0, c.limitPaise - c.outstandingPaise) : 0,
  };
}

export class UdhaarPaymentService implements PaymentMethodService {
  readonly method = "UDHAAR" as const;

  async initiate(paymentId: string, actor: Actor): Promise<InitiateResult> {
    const bag = new EventBag();
    const outcome = await withTx(async (tx) => {
      const payment = await lockPayment(tx, paymentId);
      if (payment.method !== "UDHAAR") throw Errors.invalid("Not an Udhaar payment");
      if (payment.customerId !== actor.id) throw Errors.forbidden();
      if (payment.status === "AUTHORIZED") return { ok: true as const };
      if (payment.status !== "INITIATED") throw new AppError("INVALID_STATE", `Payment is ${payment.status}`, 409);

      const cafe = await tx.cafe.findFirstOrThrow({ where: { users: { some: { id: payment.customerId } } } });
      const credit = await lockCredit(tx, payment.customerId);
      let failure: string | null = null;
      if (!cafe.udhaarGlobal) failure = "Udhaar is currently disabled by the cafe";
      else if (!credit || !credit.isEnabled) failure = "You are not authorized for Udhaar. Please ask the owner.";
      else if (credit.outstandingPaise + payment.amountPaise > credit.limitPaise)
        failure = `Credit limit exceeded. Available: ${formatINR(Math.max(0, credit.limitPaise - credit.outstandingPaise))}`;

      if (failure) {
        await transitionPayment(tx, payment, "FAILED", { actorId: actor.id, source: "CUSTOMER", note: failure, data: { failureReason: failure } });
        await tx.order.update({ where: { id: payment.orderId! }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: failure } });
        await audit(tx, { actor, action: "UDHAAR_DECLINED", entityType: "Payment", entityId: payment.id, metadata: { reason: failure, amountPaise: payment.amountPaise } });
        return { ok: false as const, failure, code: !credit || !credit.isEnabled || !cafe.udhaarGlobal ? "UDHAAR_NOT_AUTHORIZED" : "CREDIT_LIMIT_EXCEEDED" };
      }

      // Conditional update is a second guard on top of the row lock.
      const rows = await tx.$queryRaw<{ outstandingPaise: number }[]>`
        UPDATE "CustomerCredit"
        SET "outstandingPaise" = "outstandingPaise" + ${payment.amountPaise}, "updatedAt" = now()
        WHERE id = ${credit!.id} AND "isEnabled" = true AND "outstandingPaise" + ${payment.amountPaise} <= "limitPaise"
        RETURNING "outstandingPaise"`;
      if (!rows.length) throw new AppError("CREDIT_LIMIT_EXCEEDED", "Credit limit exceeded", 402);

      await tx.creditLedger.create({
        data: {
          entryRef: ref.credit(),
          creditId: credit!.id,
          type: "CHARGE",
          amountPaise: payment.amountPaise,
          outstandingAfterPaise: Number(rows[0].outstandingPaise),
          orderId: payment.orderId,
          paymentId: payment.id,
          recordedById: actor.id,
          idempotencyKey: `udhaar-charge:${payment.id}`,
          note: "Order on credit",
        },
      });
      await transitionPayment(tx, payment, "AUTHORIZED", { actorId: actor.id, source: "CUSTOMER", note: "Credit authorized against owner-approved limit" });
      await confirmOrderAndCreateKot(tx, bag, payment.orderId!);
      await audit(tx, { actor, action: "UDHAAR_CHARGED", entityType: "Payment", entityId: payment.id, metadata: { amountPaise: payment.amountPaise, outstandingAfterPaise: Number(rows[0].outstandingPaise) } });
      bag.push(Rooms.user(payment.customerId), "credit.updated", {});
      return { ok: true as const };
    });
    bag.flush();
    if (!outcome.ok) throw new AppError(outcome.code, outcome.failure, 402);
    return { status: "AUTHORIZED", next: "DONE" };
  }

  /** Reverse an Udhaar order. Outstanding is reduced; if the customer already repaid, the excess goes to their wallet. */
  async refund(paymentId: string, actor: Actor, input: RefundInput): Promise<RefundResult> {
    const bag = new EventBag();
    const r = await withTx(async (tx) => {
      const payment = await lockPayment(tx, paymentId);
      if (payment.method !== "UDHAAR") throw Errors.invalid("Not an Udhaar payment");
      const existing = await tx.refund.findUnique({ where: { idempotencyKey: `refund:${payment.id}` } });
      if (existing) return { refund: existing, status: payment.status };
      if (payment.status !== "AUTHORIZED") throw new AppError("NOT_REFUNDABLE", `Only AUTHORIZED Udhaar payments can be reversed (current: ${payment.status})`, 409);
      const credit = await lockCredit(tx, payment.customerId);
      if (!credit) throw Errors.notFound("Credit account");
      const reduce = Math.min(payment.amountPaise, credit.outstandingPaise);
      const excess = payment.amountPaise - reduce;
      if (reduce > 0) {
        const rows = await tx.$queryRaw<{ outstandingPaise: number }[]>`
          UPDATE "CustomerCredit" SET "outstandingPaise" = "outstandingPaise" - ${reduce}, "updatedAt" = now()
          WHERE id = ${credit.id} RETURNING "outstandingPaise"`;
        await tx.creditLedger.create({
          data: {
            entryRef: ref.credit(),
            creditId: credit.id,
            type: "REVERSAL",
            amountPaise: reduce,
            outstandingAfterPaise: Number(rows[0].outstandingPaise),
            orderId: payment.orderId,
            paymentId: payment.id,
            recordedById: actor.id,
            idempotencyKey: `udhaar-reversal:${payment.id}`,
            note: `Reversal: ${input.reason}`,
          },
        });
      }
      if (excess > 0) {
        const wallet = await getOrCreateWallet(tx, payment.customerId);
        await postWalletEntry(tx, {
          walletId: wallet.id,
          direction: "CREDIT",
          reason: "UDHAAR_EXCESS_REFUND",
          amountPaise: excess,
          idempotencyKey: `udhaar-excess:${payment.id}`,
          paymentId: payment.id,
          orderId: payment.orderId,
          actorId: actor.id,
          note: "Udhaar already repaid — reversal credited to wallet",
        });
      }
      const refund = await tx.refund.create({
        data: { refundRef: ref.refund(), paymentId: payment.id, amountPaise: payment.amountPaise, status: "PROCESSED", reason: input.reason, initiatedById: actor.id, idempotencyKey: `refund:${payment.id}`, processedAt: new Date() },
      });
      await transitionPayment(tx, payment, "REFUNDED", { actorId: actor.id, source: "OWNER", note: `Udhaar reversed: ${input.reason}` });
      await cancelOrderAfterRefund(tx, bag, payment.orderId, input.reason);
      await notify(tx, bag, payment.customerId, { type: "REFUND", title: "Udhaar charge reversed", body: `${formatINR(payment.amountPaise)} removed from your outstanding balance${excess ? ` (${formatINR(excess)} credited to wallet)` : ""}.`, orderId: payment.orderId });
      await audit(tx, { actor, action: "UDHAAR_REVERSED", entityType: "Payment", entityId: payment.id, metadata: { reducedPaise: reduce, walletCreditPaise: excess, reason: input.reason } });
      return { refund, status: "REFUNDED" as const };
    });
    bag.flush();
    return { refundId: r.refund.id, status: r.refund.status, paymentStatus: r.status };
  }

  /** Owner-only: enable/disable credit and set limit. Revoking never erases outstanding debt. */
  async updateSettings(customerId: string, actor: Actor, input: { isEnabled: boolean; limitPaise: number }) {
    if (actor.role !== "OWNER") throw Errors.forbidden("Only the owner can authorize Udhaar");
    if (actor.id === customerId) throw Errors.forbidden("You cannot authorize credit for yourself");
    if (!Number.isSafeInteger(input.limitPaise) || input.limitPaise < 0 || input.limitPaise > 10_000_000) throw Errors.invalid("Limit must be between ₹0 and ₹1,00,000");
    const customer = await prisma.user.findUnique({ where: { id: customerId } });
    if (!customer || customer.role !== "CUSTOMER") throw Errors.notFound("Customer");
    return withTx(async (tx) => {
      await tx.customerCredit.upsert({ where: { userId: customerId }, update: {}, create: { userId: customerId } });
      const before = await lockCredit(tx, customerId);
      const now = new Date();
      const updated = await tx.customerCredit.update({
        where: { userId: customerId },
        data: {
          isEnabled: input.isEnabled,
          limitPaise: input.limitPaise,
          authorizedById: actor.id,
          authorizedAt: input.isEnabled && !before?.isEnabled ? now : undefined,
          revokedAt: !input.isEnabled && before?.isEnabled ? now : input.isEnabled ? null : undefined,
        },
      });
      await audit(tx, {
        actor,
        action: input.isEnabled ? (before?.isEnabled ? "UDHAAR_LIMIT_CHANGED" : "UDHAAR_ENABLED") : "UDHAAR_REVOKED",
        entityType: "CustomerCredit",
        entityId: updated.id,
        metadata: { customerId, before: { isEnabled: before?.isEnabled, limitPaise: before?.limitPaise }, after: { isEnabled: updated.isEnabled, limitPaise: updated.limitPaise }, outstandingPaise: updated.outstandingPaise },
      });
      return updated;
    });
  }

  /**
   * Record a partial or full repayment. Owner/cashier record cash/card/UPI received;
   * a customer may repay from their own wallet (mode WALLET, atomic debit).
   */
  async recordRepayment(customerId: string, actor: Actor, input: { amountPaise: number; mode: RepaymentMode; reference?: string; idempotencyKey: string }) {
    const isStaff = actor.role === "OWNER" || actor.role === "CASHIER";
    if (!isStaff && !(actor.role === "CUSTOMER" && actor.id === customerId && input.mode === "WALLET")) throw Errors.forbidden();
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) throw Errors.invalid("Repayment must be a positive amount");
    const bag = new EventBag();
    const res = await withTx(async (tx) => {
      const dup = await tx.creditLedger.findUnique({ where: { idempotencyKey: `repay:${input.idempotencyKey}` } });
      if (dup) return { entry: dup, duplicate: true };
      const credit = await lockCredit(tx, customerId);
      if (!credit) throw Errors.notFound("Credit account");
      if (input.amountPaise > credit.outstandingPaise) throw Errors.invalid(`Repayment exceeds outstanding balance of ${formatINR(credit.outstandingPaise)}`);
      if (input.mode === "WALLET") {
        const wallet = await getOrCreateWallet(tx, customerId);
        const d = await postWalletEntry(tx, {
          walletId: wallet.id,
          direction: "DEBIT",
          reason: "ADJUSTMENT",
          amountPaise: input.amountPaise,
          idempotencyKey: `repay-wallet:${input.idempotencyKey}`,
          actorId: actor.id,
          note: "Udhaar repayment from wallet",
        });
        if (!d.ok) throw new AppError("INSUFFICIENT_BALANCE", "Wallet balance is too low for this repayment", 402);
        bag.push(Rooms.user(customerId), "wallet.updated", { balancePaise: d.balanceAfterPaise });
      }
      const rows = await tx.$queryRaw<{ outstandingPaise: number }[]>`
        UPDATE "CustomerCredit" SET "outstandingPaise" = "outstandingPaise" - ${input.amountPaise}, "updatedAt" = now()
        WHERE id = ${credit.id} AND "outstandingPaise" >= ${input.amountPaise} RETURNING "outstandingPaise"`;
      if (!rows.length) throw Errors.conflict("CONCURRENT_UPDATE", "Outstanding changed, please retry");
      const entry = await tx.creditLedger.create({
        data: {
          entryRef: ref.credit(),
          creditId: credit.id,
          type: "REPAYMENT",
          amountPaise: input.amountPaise,
          outstandingAfterPaise: Number(rows[0].outstandingPaise),
          repaymentMode: input.mode,
          reference: input.reference?.slice(0, 60),
          recordedById: actor.id,
          idempotencyKey: `repay:${input.idempotencyKey}`,
          note: Number(rows[0].outstandingPaise) === 0 ? "Full repayment — account settled" : "Partial repayment",
        },
      });
      await audit(tx, { actor, action: "UDHAAR_REPAYMENT", entityType: "CustomerCredit", entityId: credit.id, metadata: { customerId, amountPaise: input.amountPaise, mode: input.mode, outstandingAfterPaise: entry.outstandingAfterPaise } });
      await notify(tx, bag, customerId, { type: "UDHAAR_REPAYMENT", title: "Udhaar repayment recorded", body: `${formatINR(input.amountPaise)} received via ${input.mode}. Outstanding: ${formatINR(entry.outstandingAfterPaise)}.` });
      bag.push(Rooms.user(customerId), "credit.updated", {});
      return { entry, duplicate: false };
    });
    bag.flush();
    return res;
  }
}

export const udhaarService = new UdhaarPaymentService();
