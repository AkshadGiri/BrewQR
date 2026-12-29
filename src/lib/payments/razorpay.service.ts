import type { GatewayProvider, Payment, Prisma } from "@prisma/client";
import { prisma, withTx, isUniqueViolation, type Tx } from "../db";
import { AppError, Errors } from "../errors";
import { ref } from "../ids";
import { audit, type Actor } from "../audit";
import { EventBag, Rooms } from "../realtime";
import { formatINR } from "../money";
import { confirmOrderAndCreateKot, lockPayment, notify, transitionPayment, type Source } from "./core";
import { activeProvider, getGateway, GatewayError, type GatewayPayment } from "./gateway";
import { demoMode } from "../demo";
import { mockGatewayAllowed } from "../env";
import { cancelOrderAfterRefund, creditWalletTopup, getOrCreateWallet } from "./wallet.service";
import type { CheckoutPayload, InitiateResult, PaymentMethodService, RefundInput, RefundResult } from "./types";

const AUTO_CAPTURE = () => process.env.RAZORPAY_AUTO_CAPTURE !== "false";
export const UPI_EXPIRY_MINUTES = Number(process.env.UPI_EXPIRY_MINUTES ?? 20);

async function findPaymentByProviderOrder(providerOrderId: string) {
  const direct = await prisma.payment.findUnique({ where: { providerOrderId } });
  if (direct) return direct;
  const attempt = await prisma.paymentAttempt.findFirst({ where: { providerOrderId }, select: { paymentId: true } });
  return attempt ? prisma.payment.findUnique({ where: { id: attempt.paymentId } }) : null;
}

function attemptStatusFor(gp: GatewayPayment) {
  return gp.status === "captured" ? "CAPTURED" : gp.status === "authorized" ? "AUTHORIZED" : gp.status === "failed" ? "FAILED" : "CREATED";
}

export class RazorpayPaymentService implements PaymentMethodService {
  readonly method = "UPI" as const;

  /** Create a gateway order for the payment and move it to PENDING. Network call happens OUTSIDE any DB transaction. */
  async initiate(paymentId: string, actor: Actor): Promise<InitiateResult> {
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (payment.method !== "UPI") throw Errors.invalid("Not a UPI payment");
    if (payment.customerId !== actor.id) throw Errors.forbidden();
    if (payment.status === "PENDING" && payment.providerOrderId) return { status: "PENDING", next: "GATEWAY_CHECKOUT", checkout: await this.checkoutPayload(payment.id) };
    if (payment.status !== "INITIATED" && payment.status !== "FAILED") throw new AppError("INVALID_STATE", `Payment is ${payment.status}`, 409);
    if (payment.orderId) {
      const order = await prisma.order.findUniqueOrThrow({ where: { id: payment.orderId } });
      if (order.status !== "PENDING_PAYMENT") throw Errors.conflict("ORDER_NOT_PAYABLE", `Order is ${order.status}`);
    }

    const provider = payment.provider ?? activeProvider();
    if (!provider) throw new AppError("ONLINE_UPI_OFF", "Online UPI payments are turned off. Please choose another method.", 400);
    const gateway = getGateway(provider);
    let gOrder;
    try {
      gOrder = await gateway.createOrder({
        amountPaise: payment.amountPaise,
        receipt: payment.txnRef,
        notes: { internalPaymentId: payment.id, purpose: payment.purpose, orderId: payment.orderId ?? "" },
      });
    } catch (e) {
      await audit(prisma, { actor, action: "UPI_ORDER_CREATE_FAILED", entityType: "Payment", entityId: payment.id, metadata: { error: (e as Error).message } });
      throw new AppError("GATEWAY_UNAVAILABLE", "Could not reach the payment gateway. Please try again or choose another method.", 502);
    }
    if (gOrder.amount !== payment.amountPaise) throw new AppError("AMOUNT_MISMATCH", "Gateway order amount mismatch", 502);

    const bag = new EventBag();
    await withTx(async (tx) => {
      const p = await lockPayment(tx, payment.id);
      await transitionPayment(tx, p, "PENDING", {
        actorId: actor.id,
        source: "CUSTOMER",
        note: `${provider === "MOCK" ? "DEMO " : ""}gateway order ${gOrder.id} created`,
        data: { providerOrderId: gOrder.id, provider, isDemo: provider === "MOCK" || p.isDemo },
      });
      await tx.paymentAttempt.create({
        data: { paymentId: p.id, provider, providerOrderId: gOrder.id, status: "CREATED", amountPaise: gOrder.amount, source: "CHECKOUT_INIT", raw: gOrder as unknown as Prisma.InputJsonValue },
      });
      await audit(tx, { actor, action: "UPI_ORDER_CREATED", entityType: "Payment", entityId: p.id, metadata: { provider, providerOrderId: gOrder.id, amountPaise: p.amountPaise } });
      if (p.orderId) {
        const order = await tx.order.findUniqueOrThrow({ where: { id: p.orderId } });
        bag.orderChanged(order, { paymentStatus: "PENDING" });
      }
    });
    bag.flush();
    return { status: "PENDING", next: "GATEWAY_CHECKOUT", checkout: await this.checkoutPayload(payment.id) };
  }

  async checkoutPayload(paymentId: string): Promise<CheckoutPayload> {
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { order: true } });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: p.customerId }, include: { cafe: true } });
    if (!p.providerOrderId || !p.provider) throw Errors.invalid("Payment has no gateway order");
    return {
      provider: p.provider,
      isDemo: p.provider === "MOCK",
      keyId: getGateway(p.provider).keyId,
      providerOrderId: p.providerOrderId,
      amountPaise: p.amountPaise,
      currency: p.currency,
      paymentId: p.id,
      txnRef: p.txnRef,
      name: user.cafe.name,
      description: p.purpose === "WALLET_TOPUP" ? "Wallet top-up" : `Order #${p.order?.orderNumber}`,
      prefill: { name: user.name, email: user.email ?? undefined, contact: user.phone ?? undefined },
    };
  }

  /** Customer retries a failed UPI payment on a still-open order. */
  async retry(paymentId: string, actor: Actor) {
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (p.customerId !== actor.id) throw Errors.forbidden();
    if (p.status !== "FAILED") throw Errors.conflict("NOT_RETRYABLE", `Payment is ${p.status}`);
    return this.initiate(paymentId, actor);
  }

  /**
   * Checkout handler callback. The browser's "success" is NOT trusted:
   *  1. verify HMAC signature with key_secret,
   *  2. fetch the payment from the gateway server-to-server,
   *  3. check order id, amount, currency and captured status.
   */
  async verifyCheckout(actor: Actor, input: { paymentId: string; providerOrderId: string; providerPaymentId: string; signature: string }) {
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: input.paymentId } });
    if (payment.customerId !== actor.id) throw Errors.forbidden();
    if (!payment.provider) throw Errors.invalid("Not a gateway payment");
    const knownOrder =
      payment.providerOrderId === input.providerOrderId ||
      !!(await prisma.paymentAttempt.findFirst({ where: { paymentId: payment.id, providerOrderId: input.providerOrderId } }));
    if (!knownOrder) throw Errors.invalid("Gateway order does not belong to this payment");

    const gateway = getGateway(payment.provider);
    if (!gateway.verifyCheckoutSignature(input.providerOrderId, input.providerPaymentId, input.signature)) {
      await prisma.paymentAttempt.create({
        data: { paymentId: payment.id, provider: payment.provider, providerOrderId: input.providerOrderId, providerPaymentId: input.providerPaymentId, status: "SIGNATURE_INVALID", source: "CHECKOUT_CALLBACK", errorCode: "SIGNATURE_INVALID" },
      });
      await audit(prisma, { actor, action: "UPI_SIGNATURE_INVALID", entityType: "Payment", entityId: payment.id, metadata: { providerOrderId: input.providerOrderId, providerPaymentId: input.providerPaymentId } });
      throw new AppError("SIGNATURE_INVALID", "Payment signature verification failed. If money was debited it will be reconciled automatically.", 400);
    }

    let gp: GatewayPayment;
    try {
      gp = await gateway.fetchPayment(input.providerPaymentId);
    } catch (e) {
      // Network failure after a valid signature: stay PENDING; webhook / reconciler will settle it.
      await audit(prisma, { actor, action: "UPI_VERIFY_FETCH_FAILED", entityType: "Payment", entityId: payment.id, metadata: { error: (e as Error).message } });
      return { status: (await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status, pendingReconciliation: true };
    }
    if (gp.order_id !== input.providerOrderId) throw Errors.invalid("Gateway payment belongs to a different order");
    return this.applyGatewayPayment(payment.id, gp, "CHECKOUT_CALLBACK");
  }

  /**
   * The single, idempotent place where a gateway payment entity changes our state.
   * Used by checkout callback, webhooks and the reconciler — whichever arrives first wins,
   * the others become no-ops thanks to row locks + compare-and-swap transitions.
   */
  async applyGatewayPayment(paymentId: string, gpIn: GatewayPayment, source: Source) {
    let gp = gpIn;
    const pre = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const gateway = getGateway(pre.provider!);

    if (gp.status === "authorized" && AUTO_CAPTURE() && gp.amount === pre.amountPaise && pre.status !== "PAID") {
      try {
        gp = await gateway.capturePayment(gp.id, pre.amountPaise);
      } catch (e) {
        if (!(e instanceof GatewayError)) throw e;
        // capture may have raced with auto-capture — refetch the truth
        gp = await gateway.fetchPayment(gp.id).catch(() => gp);
      }
    }

    const bag = new EventBag();
    let needsLateRefund = false;
    const result = await withTx(async (tx) => {
      const payment = await lockPayment(tx, paymentId);
      const mismatch = gp.amount !== payment.amountPaise || (gp.currency ?? "INR") !== payment.currency;
      await tx.paymentAttempt.create({
        data: {
          paymentId: payment.id,
          provider: payment.provider!,
          providerOrderId: gp.order_id,
          providerPaymentId: gp.id,
          status: mismatch ? "AMOUNT_MISMATCH" : attemptStatusFor(gp),
          amountPaise: gp.amount,
          method: gp.method ?? null,
          errorCode: gp.error_code ?? null,
          errorDescription: gp.error_description ?? null,
          source,
          raw: gp as unknown as Prisma.InputJsonValue,
        },
      });

      if (mismatch) {
        if (["INITIATED", "PENDING", "AUTHORIZED"].includes(payment.status)) {
          await transitionPayment(tx, payment, "FAILED", { source, note: `Amount mismatch: expected ${payment.amountPaise}, gateway reported ${gp.amount}`, data: { failureReason: "AMOUNT_MISMATCH" } });
        }
        await audit(tx, { actor: null, actorRole: source, action: "UPI_AMOUNT_MISMATCH", entityType: "Payment", entityId: payment.id, metadata: { expected: payment.amountPaise, received: gp.amount, providerPaymentId: gp.id, gatewayStatus: gp.status, needsManualReview: gp.status === "captured" } });
        return { status: (await tx.payment.findUniqueOrThrow({ where: { id: payment.id } })).status, mismatch: true };
      }

      if (gp.status === "captured") {
        if (["PAID", "REFUND_PENDING", "REFUNDED"].includes(payment.status)) return { status: payment.status, duplicate: true };
        const order = payment.orderId ? await tx.order.findUniqueOrThrow({ where: { id: payment.orderId } }) : null;
        if (order && order.status === "CANCELLED") {
          // Money arrived for an order the customer/cashier already cancelled → refund it.
          await transitionPayment(tx, payment, "REFUND_PENDING", { source, note: "Captured after order cancellation — auto refund", data: { providerPaymentId: gp.id } });
          await audit(tx, { actor: null, actorRole: source, action: "UPI_LATE_CAPTURE", entityType: "Payment", entityId: payment.id, metadata: { providerPaymentId: gp.id } });
          needsLateRefund = true;
          return { status: "REFUND_PENDING" as const };
        }
        await transitionPayment(tx, payment, "PAID", { source, note: `Captured ${gp.id}`, data: { providerPaymentId: gp.id, paidAt: new Date(), failureReason: null } });
        if (payment.purpose === "ORDER") {
          await confirmOrderAndCreateKot(tx, bag, payment.orderId!);
        } else {
          await creditWalletTopup(tx, bag, payment);
        }
        await audit(tx, { actor: null, actorRole: source, action: payment.purpose === "ORDER" ? "UPI_PAYMENT_CAPTURED" : "WALLET_TOPUP_CAPTURED", entityType: "Payment", entityId: payment.id, metadata: { provider: payment.provider, providerPaymentId: gp.id, amountPaise: gp.amount, demo: payment.isDemo } });
        return { status: "PAID" as const };
      }

      if (gp.status === "authorized") {
        if (payment.status === "PENDING" || payment.status === "INITIATED") {
          await transitionPayment(tx, payment, "AUTHORIZED", { source, note: `Authorized ${gp.id}, awaiting capture` });
        }
        return { status: "AUTHORIZED" as const };
      }

      if (gp.status === "failed") {
        if (["INITIATED", "PENDING", "AUTHORIZED"].includes(payment.status)) {
          const reason = gp.error_description || gp.error_code || "Payment failed at gateway";
          await transitionPayment(tx, payment, "FAILED", { source, note: reason, data: { failureReason: reason } });
          await notify(tx, bag, payment.customerId, {
            type: "PAYMENT_FAILED",
            title: payment.purpose === "ORDER" ? "UPI payment failed" : "Wallet top-up failed",
            body: `${reason}. You can retry ${payment.purpose === "ORDER" ? "or choose another payment method" : "the top-up"}.`,
            orderId: payment.orderId,
          });
          if (payment.orderId) {
            const order = await tx.order.findUniqueOrThrow({ where: { id: payment.orderId } });
            bag.orderChanged(order, { paymentStatus: "FAILED" });
          }
          return { status: "FAILED" as const };
        }
        return { status: payment.status, ignored: true };
      }
      return { status: payment.status, ignored: true };
    });
    bag.flush();
    if (needsLateRefund) await this.processGatewayRefund(paymentId, null, "Payment captured after order was cancelled").catch((e) => console.error("[upi] late refund failed", e));
    return result;
  }

  /**
   * Webhook entry point. Signature is checked against the RAW body. Each event id is
   * stored once (unique constraint) so retries / duplicates are no-ops; an event whose
   * processing crashed is re-processed on the provider's next retry.
   */
  async handleWebhook(provider: GatewayProvider, rawBody: string, signature: string | null, eventIdHeader: string | null) {
    const gateway = getGateway(provider);
    if (!gateway.verifyWebhookSignature(rawBody, signature)) {
      await audit(prisma, { actor: null, actorRole: "WEBHOOK", action: "WEBHOOK_SIGNATURE_INVALID", entityType: "Webhook", entityId: eventIdHeader ?? "unknown", metadata: { provider } });
      throw new AppError("SIGNATURE_INVALID", "Invalid webhook signature", 400);
    }
    const evt = JSON.parse(rawBody) as { event: string; payload: { payment?: { entity: GatewayPayment }; refund?: { entity: { id: string; payment_id: string; status: string } } } };
    const { createHash } = await import("node:crypto");
    const eventId = eventIdHeader || createHash("sha256").update(rawBody).digest("hex").slice(0, 40);

    let record;
    try {
      record = await prisma.webhookEvent.create({ data: { provider, eventId, eventType: evt.event, payload: evt as unknown as Prisma.InputJsonValue, signatureOk: true } });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      record = await prisma.webhookEvent.findUniqueOrThrow({ where: { provider_eventId: { provider, eventId } } });
      if (record.processedAt) return { duplicate: true, eventId };
    }

    try {
      let outcome: unknown = { ignored: true };
      if (evt.event.startsWith("payment.") || evt.event === "order.paid") {
        const gp = evt.payload.payment?.entity;
        if (gp) {
          const payment = await findPaymentByProviderOrder(gp.order_id);
          if (payment) outcome = await this.applyGatewayPayment(payment.id, gp, "WEBHOOK");
          else outcome = { unknownOrder: gp.order_id };
        }
      } else if (evt.event === "refund.processed" || evt.event === "refund.failed") {
        const rf = evt.payload.refund?.entity;
        if (rf) outcome = await this.applyGatewayRefund(rf.id, evt.event === "refund.processed" ? "processed" : "failed");
      }
      await prisma.webhookEvent.update({ where: { id: record.id }, data: { processedAt: new Date(), error: null } });
      return { duplicate: false, eventId, outcome };
    } catch (e) {
      await prisma.webhookEvent.update({ where: { id: record.id }, data: { error: String((e as Error).message).slice(0, 500) } });
      throw e;
    }
  }

  /**
   * Server-side reconciliation: asks the gateway for every payment on every gateway order
   * this payment ever had. Handles closed browsers, lost callbacks and missed webhooks.
   */
  async reconcile(paymentId: string, source: Source = "RECONCILE") {
    const payment = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { attempts: { select: { providerOrderId: true } } } });
    if (!payment.provider || !["INITIATED", "PENDING", "AUTHORIZED", "FAILED"].includes(payment.status)) return { status: payment.status, changed: false };
    const gateway = getGateway(payment.provider);
    const orderIds = [...new Set([payment.providerOrderId, ...payment.attempts.map((a) => a.providerOrderId)].filter(Boolean) as string[])];
    const all: GatewayPayment[] = [];
    for (const oid of orderIds) all.push(...(await gateway.fetchOrderPayments(oid)));
    const pick = all.find((p) => p.status === "captured") ?? all.find((p) => p.status === "authorized") ?? null;
    if (pick) {
      const r = await this.applyGatewayPayment(payment.id, pick, source);
      return { ...r, changed: r.status !== payment.status };
    }
    const failed = all.filter((p) => p.status === "failed").at(-1);
    if (failed && payment.status !== "FAILED") {
      const r = await this.applyGatewayPayment(payment.id, failed, source);
      return { ...r, changed: true };
    }
    // Nothing captured and the checkout window has expired → fail and release the order.
    const ageMin = (Date.now() - payment.updatedAt.getTime()) / 60000;
    if (payment.status === "PENDING" && all.length === 0 && ageMin > UPI_EXPIRY_MINUTES) {
      const bag = new EventBag();
      await withTx(async (tx) => {
        const p = await lockPayment(tx, payment.id);
        if (p.status !== "PENDING") return;
        await transitionPayment(tx, p, "FAILED", { source, note: "Checkout expired without payment", data: { failureReason: "EXPIRED" } });
        if (p.orderId) {
          const o = await tx.order.update({ where: { id: p.orderId }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: "UPI payment not completed in time" } });
          bag.orderChanged(o, { status: "CANCELLED" });
        }
      });
      bag.flush();
      return { status: "FAILED", changed: true, expired: true };
    }
    return { status: payment.status, changed: false };
  }

  /** Background sweep (server.ts runs it every minute). */
  async reconcileStale(olderThanSeconds = 45) {
    const cutoff = new Date(Date.now() - olderThanSeconds * 1000);
    const stale = await prisma.payment.findMany({
      where: { method: "UPI", status: { in: ["PENDING", "AUTHORIZED"] }, updatedAt: { lt: cutoff }, providerOrderId: { not: null }, ...(mockGatewayAllowed() ? {} : { provider: "RAZORPAY" as const }) },
      take: 25,
      orderBy: { updatedAt: "asc" },
    });
    const results = [];
    for (const p of stale) {
      try {
        results.push({ id: p.id, ...(await this.reconcile(p.id, "RECONCILE")) });
      } catch (e) {
        results.push({ id: p.id, error: (e as Error).message });
      }
    }
    return results;
  }

  async refund(paymentId: string, actor: Actor, input: RefundInput): Promise<RefundResult> {
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (p.method !== "UPI") throw Errors.invalid("Not a UPI payment");
    if (p.purpose === "WALLET_TOPUP") throw Errors.conflict("NOT_REFUNDABLE", "Wallet top-ups are refunded by debiting the wallet; not supported from here");
    return this.processGatewayRefund(paymentId, actor, input.reason);
  }

  /** PAID (or late-captured REFUND_PENDING) → refund at gateway → REFUNDED. */
  async processGatewayRefund(paymentId: string, actor: Actor | null, reason: string): Promise<RefundResult> {
    const bag = new EventBag();
    const prep = await withTx(async (tx) => {
      const payment = await lockPayment(tx, paymentId);
      const existing = await tx.refund.findUnique({ where: { idempotencyKey: `refund:${payment.id}` } });
      if (existing && existing.status !== "FAILED") return { existing, payment };
      if (payment.status === "PAID") {
        await transitionPayment(tx, payment, "REFUND_PENDING", { actorId: actor?.id, source: actor ? "OWNER" : "SYSTEM", note: reason });
      } else if (payment.status !== "REFUND_PENDING") {
        throw new AppError("NOT_REFUNDABLE", `Only PAID payments can be refunded (current: ${payment.status})`, 409);
      }
      const refund = existing
        ? await tx.refund.update({ where: { id: existing.id }, data: { status: "PENDING", reason } })
        : await tx.refund.create({
            data: { refundRef: ref.refund(), paymentId: payment.id, amountPaise: payment.amountPaise, status: "PENDING", reason, initiatedById: actor?.id ?? null, idempotencyKey: `refund:${payment.id}` },
          });
      await audit(tx, { actor, actorRole: actor ? undefined : "SYSTEM", action: "UPI_REFUND_INITIATED", entityType: "Payment", entityId: payment.id, metadata: { amountPaise: payment.amountPaise, reason } });
      return { refund, payment: await tx.payment.findUniqueOrThrow({ where: { id: payment.id } }) };
    });
    if ("existing" in prep && prep.existing) return { refundId: prep.existing.id, status: prep.existing.status, paymentStatus: prep.payment.status };
    const { refund, payment } = prep as { refund: { id: string }; payment: Payment };

    try {
      const gr = await getGateway(payment.provider!).refundPayment(payment.providerPaymentId!, payment.amountPaise, { reason: reason.slice(0, 200), refundRef: refund.id });
      await prisma.refund.update({ where: { id: refund.id }, data: { providerRefundId: gr.id } });
      if (gr.status === "processed") await this.applyGatewayRefund(gr.id, "processed");
      const fresh = await prisma.refund.findUniqueOrThrow({ where: { id: refund.id }, include: { payment: true } });
      bag.flush();
      return { refundId: fresh.id, status: fresh.status, paymentStatus: fresh.payment.status };
    } catch (e) {
      await withTx(async (tx) => {
        const p = await lockPayment(tx, payment.id);
        await tx.refund.update({ where: { id: refund.id }, data: { status: "FAILED" } });
        const order = p.orderId ? await tx.order.findUnique({ where: { id: p.orderId } }) : null;
        // A failed refund on a live order returns to PAID; for a cancelled order it stays REFUND_PENDING for manual follow-up.
        if (p.status === "REFUND_PENDING" && order?.status !== "CANCELLED") await transitionPayment(tx, p, "PAID", { source: "SYSTEM", note: `Refund failed: ${(e as Error).message}` });
        await audit(tx, { actor, actorRole: "SYSTEM", action: "UPI_REFUND_FAILED", entityType: "Payment", entityId: p.id, metadata: { error: (e as Error).message } });
      });
      throw new AppError("REFUND_FAILED", `Gateway refund failed: ${(e as Error).message}`, 502);
    }
  }

  async applyGatewayRefund(providerRefundId: string, status: "processed" | "failed") {
    const bag = new EventBag();
    const r = await withTx(async (tx) => {
      const refund = await tx.refund.findUnique({ where: { providerRefundId } });
      if (!refund) return { unknownRefund: providerRefundId };
      if (refund.status === "PROCESSED") return { duplicate: true };
      const payment = await lockPayment(tx, refund.paymentId);
      if (status === "processed") {
        await tx.refund.update({ where: { id: refund.id }, data: { status: "PROCESSED", processedAt: new Date() } });
        if (payment.status === "REFUND_PENDING") await transitionPayment(tx, payment, "REFUNDED", { source: "WEBHOOK", note: `Refund ${providerRefundId} processed` });
        await cancelOrderAfterRefund(tx, bag, payment.orderId, refund.reason);
        await notify(tx, bag, payment.customerId, { type: "REFUND", title: payment.isDemo ? "DEMO refund processed" : "Refund processed", body: `${formatINR(refund.amountPaise)} is on its way back to your UPI account.`, orderId: payment.orderId });
        await audit(tx, { actor: null, actorRole: "SYSTEM", action: "UPI_REFUND_PROCESSED", entityType: "Payment", entityId: payment.id, metadata: { providerRefundId } });
      } else {
        await tx.refund.update({ where: { id: refund.id }, data: { status: "FAILED" } });
        await audit(tx, { actor: null, actorRole: "SYSTEM", action: "UPI_REFUND_FAILED", entityType: "Payment", entityId: payment.id, metadata: { providerRefundId } });
      }
      return { ok: true };
    });
    bag.flush();
    return r;
  }

  // ───────── Wallet top-ups (Razorpay-powered) ─────────

  async createTopup(actor: Actor, input: { amountPaise: number; idempotencyKey: string }): Promise<{ paymentId: string; status: string; checkout?: CheckoutPayload }> {
    if (actor.role !== "CUSTOMER") throw Errors.forbidden("Only customers have wallets");
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise < 1000 || input.amountPaise > 1_000_000) throw Errors.invalid("Top-up must be between ₹10 and ₹10,000");
    const key = `topup:${actor.id}:${input.idempotencyKey}`;
    const existing = await prisma.payment.findUnique({ where: { idempotencyKey: key } });
    if (existing) {
      if (existing.status === "PENDING" && existing.providerOrderId) return { paymentId: existing.id, status: existing.status, checkout: await this.checkoutPayload(existing.id) };
      return { paymentId: existing.id, status: existing.status };
    }
    const provider = activeProvider();
    if (!provider) throw new AppError("ONLINE_UPI_OFF", "Online wallet top-up is not available. Ask the cashier to add money to your wallet.", 400);
    const wallet = await getOrCreateWallet(prisma, actor.id);
    let payment;
    try {
      payment = await prisma.payment.create({
        data: { txnRef: ref.payment(), purpose: "WALLET_TOPUP", walletId: wallet.id, customerId: actor.id, method: "UPI", provider, amountPaise: input.amountPaise, idempotencyKey: key, isDemo: provider === "MOCK" || demoMode() },
      });
      await prisma.paymentStatusHistory.create({ data: { paymentId: payment.id, toStatus: "INITIATED", actorId: actor.id, source: "CUSTOMER", note: "Wallet top-up requested" } });
    } catch (e) {
      if (isUniqueViolation(e)) return this.createTopup(actor, input);
      throw e;
    }
    const r = await this.initiate(payment.id, actor);
    return { paymentId: payment.id, status: r.status, checkout: r.checkout };
  }
}

export const razorpayService = new RazorpayPaymentService();

/** Find an internal payment by gateway order id (used by the demo simulator). */
export { findPaymentByProviderOrder };
export type { Tx };
