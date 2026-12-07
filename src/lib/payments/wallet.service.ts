import type { LedgerDirection, WalletEntryReason } from "@prisma/client";
import { prisma, withTx, type Tx } from "../db";
import { AppError, Errors } from "../errors";
import { ref } from "../ids";
import { audit, type Actor } from "../audit";
import { EventBag, Rooms } from "../realtime";
import { formatINR } from "../money";
import { confirmOrderAndCreateKot, lockPayment, notify, transitionPayment } from "./core";
import type { InitiateResult, PaymentMethodService, RefundInput, RefundResult } from "./types";

export async function getOrCreateWallet(db: Tx | typeof prisma, userId: string) {
  return db.wallet.upsert({ where: { userId }, update: {}, create: { userId } });
}

/**
 * Low-level ledger posting. The balance change is a single conditional UPDATE
 * (atomic, row-locked by Postgres) and the ledger row's unique idempotencyKey
 * makes a second identical posting impossible.
 */
export async function postWalletEntry(
  tx: Tx,
  input: {
    walletId: string;
    direction: LedgerDirection;
    reason: WalletEntryReason;
    amountPaise: number;
    idempotencyKey: string;
    paymentId?: string | null;
    orderId?: string | null;
    actorId?: string | null;
    note?: string;
    isDemo?: boolean;
  },
): Promise<{ ok: true; balanceAfterPaise: number; duplicate: boolean } | { ok: false; code: "INSUFFICIENT_BALANCE" }> {
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) throw Errors.invalid("Amount must be a positive number of paise");

  const existing = await tx.walletLedger.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) return { ok: true, balanceAfterPaise: existing.balanceAfterPaise, duplicate: true };

  const delta = input.direction === "CREDIT" ? input.amountPaise : -input.amountPaise;
  const rows =
    input.direction === "CREDIT"
      ? await tx.$queryRaw<{ balancePaise: number }[]>`
          UPDATE "Wallet" SET "balancePaise" = "balancePaise" + ${delta}, "updatedAt" = now()
          WHERE id = ${input.walletId} RETURNING "balancePaise"`
      : await tx.$queryRaw<{ balancePaise: number }[]>`
          UPDATE "Wallet" SET "balancePaise" = "balancePaise" + ${delta}, "updatedAt" = now()
          WHERE id = ${input.walletId} AND "balancePaise" >= ${input.amountPaise} RETURNING "balancePaise"`;
  if (!rows.length) return { ok: false, code: "INSUFFICIENT_BALANCE" };

  await tx.walletLedger.create({
    data: {
      entryRef: ref.wallet(),
      walletId: input.walletId,
      direction: input.direction,
      reason: input.reason,
      amountPaise: input.amountPaise,
      balanceAfterPaise: Number(rows[0].balancePaise),
      idempotencyKey: input.idempotencyKey,
      paymentId: input.paymentId ?? null,
      orderId: input.orderId ?? null,
      actorId: input.actorId ?? null,
      note: input.note,
      isDemo: input.isDemo ?? false,
    },
  });
  return { ok: true, balanceAfterPaise: Number(rows[0].balancePaise), duplicate: false };
}

export class WalletPaymentService implements PaymentMethodService {
  readonly method = "WALLET" as const;

  async initiate(paymentId: string, actor: Actor): Promise<InitiateResult> {
    const bag = new EventBag();
    const outcome = await withTx(async (tx) => {
      const payment = await lockPayment(tx, paymentId);
      if (payment.method !== "WALLET" || payment.purpose !== "ORDER") throw Errors.invalid("Not a wallet order payment");
      if (payment.customerId !== actor.id) throw Errors.forbidden();
      if (payment.status === "PAID") return { ok: true as const, duplicate: true };
      if (payment.status !== "INITIATED") throw new AppError("INVALID_STATE", `Payment is ${payment.status}`, 409);

      const wallet = await getOrCreateWallet(tx, payment.customerId);
      const debit = await postWalletEntry(tx, {
        walletId: wallet.id,
        direction: "DEBIT",
        reason: "ORDER_PAYMENT",
        amountPaise: payment.amountPaise,
        idempotencyKey: `order-pay:${payment.id}`,
        paymentId: payment.id,
        orderId: payment.orderId,
        actorId: actor.id,
        note: "Order payment",
        isDemo: payment.isDemo,
      });

      if (!debit.ok) {
        await transitionPayment(tx, payment, "FAILED", {
          actorId: actor.id,
          source: "CUSTOMER",
          note: "Insufficient wallet balance",
          data: { failureReason: "INSUFFICIENT_BALANCE" },
        });
        await tx.order.update({
          where: { id: payment.orderId! },
          data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: "Wallet payment failed: insufficient balance" },
        });
        await audit(tx, { actor, action: "WALLET_PAYMENT_DECLINED", entityType: "Payment", entityId: payment.id, metadata: { amountPaise: payment.amountPaise, balancePaise: wallet.balancePaise } });
        return { ok: false as const, balance: wallet.balancePaise, amount: payment.amountPaise };
      }

      await transitionPayment(tx, payment, "PAID", { actorId: actor.id, source: "CUSTOMER", note: "Wallet debited", data: { paidAt: new Date() } });
      await confirmOrderAndCreateKot(tx, bag, payment.orderId!);
      await audit(tx, { actor, action: "WALLET_PAYMENT_SUCCESS", entityType: "Payment", entityId: payment.id, metadata: { amountPaise: payment.amountPaise, balanceAfterPaise: debit.balanceAfterPaise } });
      bag.push(Rooms.user(payment.customerId), "wallet.updated", { balancePaise: debit.balanceAfterPaise });
      return { ok: true as const, duplicate: false };
    });
    bag.flush();
    if (!outcome.ok) {
      throw new AppError("INSUFFICIENT_BALANCE", `Wallet balance ${formatINR(outcome.balance)} is less than ${formatINR(outcome.amount)}. Please top up or choose another method.`, 402);
    }
    return { status: "PAID", next: "DONE" };
  }

  async refund(paymentId: string, actor: Actor, input: RefundInput): Promise<RefundResult> {
    const bag = new EventBag();
    const r = await withTx(async (tx) => {
      const payment = await lockPayment(tx, paymentId);
      if (payment.method !== "WALLET") throw Errors.invalid("Not a wallet payment");
      const existing = await tx.refund.findUnique({ where: { idempotencyKey: `refund:${payment.id}` } });
      if (existing) return { refund: existing, status: payment.status };
      if (payment.status !== "PAID") throw new AppError("NOT_REFUNDABLE", `Only PAID payments can be refunded (current: ${payment.status})`, 409);

      const wallet = await getOrCreateWallet(tx, payment.customerId);
      const credit = await postWalletEntry(tx, {
        walletId: wallet.id,
        direction: "CREDIT",
        reason: "REFUND",
        amountPaise: payment.amountPaise,
        idempotencyKey: `refund:${payment.id}`,
        paymentId: payment.id,
        orderId: payment.orderId,
        actorId: actor.id,
        note: `Refund: ${input.reason}`,
      });
      if (!credit.ok) throw new Error("unreachable");
      const refund = await tx.refund.create({
        data: { refundRef: ref.refund(), paymentId: payment.id, amountPaise: payment.amountPaise, status: "PROCESSED", reason: input.reason, initiatedById: actor.id, idempotencyKey: `refund:${payment.id}`, processedAt: new Date() },
      });
      await transitionPayment(tx, payment, "REFUNDED", { actorId: actor.id, source: "OWNER", note: input.reason });
      await cancelOrderAfterRefund(tx, bag, payment.orderId, input.reason);
      await notify(tx, bag, payment.customerId, { type: "REFUND", title: "Refund credited to wallet", body: `${formatINR(payment.amountPaise)} has been returned to your BrewQR wallet.`, orderId: payment.orderId });
      await audit(tx, { actor, action: "WALLET_REFUND", entityType: "Payment", entityId: payment.id, metadata: { amountPaise: payment.amountPaise, reason: input.reason, refundId: refund.id } });
      bag.push(Rooms.user(payment.customerId), "wallet.updated", { balancePaise: credit.balanceAfterPaise });
      return { refund, status: "REFUNDED" as const };
    });
    bag.flush();
    return { refundId: r.refund.id, status: r.refund.status, paymentStatus: r.status };
  }
}

/** Shared helper: after a refund, a not-yet-served order is cancelled; its KOT leaves the board. */
export async function cancelOrderAfterRefund(tx: Tx, bag: EventBag, orderId: string | null, reason: string) {
  if (!orderId) return;
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
  if (order.status === "CONFIRMED" || order.status === "PENDING_PAYMENT") {
    await tx.order.update({ where: { id: orderId }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: `Refunded: ${reason}` } });
    bag.push(Rooms.role("KITCHEN"), "kot.updated", { orderId, cancelled: true });
  }
  bag.orderChanged(order, { refunded: true });
}

/** Credits a verified top-up. Called by the UPI service inside its capture transaction. */
export async function creditWalletTopup(tx: Tx, bag: EventBag, payment: { id: string; walletId: string | null; customerId: string; amountPaise: number; isDemo: boolean }) {
  if (!payment.walletId) throw new Error("Top-up payment has no wallet");
  const res = await postWalletEntry(tx, {
    walletId: payment.walletId,
    direction: "CREDIT",
    reason: "TOPUP",
    amountPaise: payment.amountPaise,
    idempotencyKey: `topup:${payment.id}`,
    paymentId: payment.id,
    note: payment.isDemo ? "DEMO top-up (simulated UPI)" : "Top-up via Razorpay UPI",
    isDemo: payment.isDemo,
  });
  if (!res.ok) throw new Error("unreachable");
  bag.push(Rooms.user(payment.customerId), "wallet.updated", { balancePaise: res.balanceAfterPaise });
  await notify(tx, bag, payment.customerId, {
    type: "WALLET_TOPUP",
    title: payment.isDemo ? "DEMO wallet top-up successful" : "Wallet top-up successful",
    body: `${formatINR(payment.amountPaise)} added. New balance ${formatINR(res.balanceAfterPaise)}.`,
  });
  return res;
}

export const walletService = new WalletPaymentService();
