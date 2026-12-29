import type { CounterMode } from "@prisma/client";
import { prisma, withTx } from "../db";
import { AppError, Errors } from "../errors";
import { ref } from "../ids";
import { audit, type Actor } from "../audit";
import { EventBag, Rooms } from "../realtime";
import { formatINR } from "../money";
import { confirmOrderAndCreateKot, lockPayment, notify, transitionPayment } from "./core";
import { cancelOrderAfterRefund } from "./wallet.service";
import type { InitiateResult, PaymentMethodService, RefundInput, RefundResult } from "./types";

const APPROVER_ROLES = ["CASHIER", "OWNER"] as const;

function assertApprover(actor: Actor) {
  if (!(APPROVER_ROLES as readonly string[]).includes(actor.role)) {
    throw Errors.forbidden("Only a cashier or the owner can approve or reject counter payments");
  }
}

export class CounterPaymentService implements PaymentMethodService {
  readonly method = "COUNTER" as const;

  /** Customer chose Cash/Card at counter → payment waits for a cashier. No KOT yet. */
  async initiate(paymentId: string, actor: Actor): Promise<InitiateResult> {
    const bag = new EventBag();
    const status = await withTx(async (tx) => {
      const payment = await lockPayment(tx, paymentId);
      if (payment.method !== "COUNTER") throw Errors.invalid("Not a counter payment");
      if (payment.customerId !== actor.id) throw Errors.forbidden();
      if (payment.status === "PENDING") return payment.status;
      const viaQr = payment.counterMode === "UPI";
      await transitionPayment(tx, payment, "PENDING", { actorId: actor.id, source: "CUSTOMER", note: viaQr ? "Customer paying to cafe UPI QR, awaiting cashier confirmation" : "Awaiting cashier at counter" });
      const order = await tx.order.findUniqueOrThrow({ where: { id: payment.orderId! }, include: { table: true, customer: true } });
      bag.push(Rooms.role("CASHIER"), "payment.pending", {
        paymentId: payment.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        table: order.table.label,
        customer: order.customer.name,
        amountPaise: payment.amountPaise,
        counterMode: payment.counterMode,
      });
      bag.push(Rooms.role("OWNER"), "payment.pending", { paymentId: payment.id });
      await audit(tx, { actor, action: "COUNTER_PAYMENT_REQUESTED", entityType: "Payment", entityId: payment.id, metadata: { amountPaise: payment.amountPaise } });
      return "PENDING" as const;
    });
    bag.flush();
    return { status, next: "PAY_AT_COUNTER" };
  }

  async approve(paymentId: string, actor: Actor, input: { mode: CounterMode; cardReference?: string }) {
    assertApprover(actor);
    if (input.cardReference && input.cardReference.length > 40) throw Errors.invalid("Reference too long");
    const bag = new EventBag();
    const result = await withTx(async (tx) => {
      const payment = await lockPayment(tx, paymentId);
      if (payment.method !== "COUNTER") throw Errors.invalid("Not a counter payment");
      if (payment.status === "PAID") throw Errors.conflict("ALREADY_APPROVED", "This payment was already approved");
      if (payment.status !== "PENDING") throw Errors.conflict("NOT_PENDING", `Cannot approve a payment that is ${payment.status}`);
      const order = await tx.order.findUniqueOrThrow({ where: { id: payment.orderId! } });
      if (order.status === "CANCELLED") throw Errors.conflict("ORDER_CANCELLED", "The order was cancelled; payment cannot be approved");

      const now = new Date();
      await transitionPayment(tx, payment, "PAID", {
        actorId: actor.id,
        source: actor.role === "OWNER" ? "OWNER" : "CASHIER",
        note: input.mode === "UPI" ? "UPI payment to cafe QR confirmed" : `${input.mode} received at counter`,
        data: { counterMode: input.mode, cardReference: input.mode !== "CASH" ? input.cardReference || null : null, decidedById: actor.id, decidedAt: now, paidAt: now },
      });
      const kot = await confirmOrderAndCreateKot(tx, bag, order.id);
      await audit(tx, {
        actor,
        action: "COUNTER_PAYMENT_APPROVED",
        entityType: "Payment",
        entityId: payment.id,
        metadata: { mode: input.mode, cardReference: input.cardReference ?? null, amountPaise: payment.amountPaise, orderNumber: order.orderNumber },
      });
      bag.push(Rooms.role("CASHIER"), "payment.updated", { paymentId: payment.id, status: "PAID" });
      return { kotNumber: kot?.kotNumber ?? null, orderNumber: order.orderNumber };
    });
    bag.flush();
    return result;
  }

  async reject(paymentId: string, actor: Actor, input: { reason: string }) {
    assertApprover(actor);
    const reason = input.reason?.trim();
    if (!reason || reason.length < 3) throw Errors.invalid("A rejection reason is required");
    const bag = new EventBag();
    await withTx(async (tx) => {
      const payment = await lockPayment(tx, paymentId);
      if (payment.method !== "COUNTER") throw Errors.invalid("Not a counter payment");
      if (payment.status !== "PENDING") throw Errors.conflict("NOT_PENDING", `Cannot reject a payment that is ${payment.status}`);
      await transitionPayment(tx, payment, "REJECTED", {
        actorId: actor.id,
        source: actor.role === "OWNER" ? "OWNER" : "CASHIER",
        note: reason,
        data: { rejectionReason: reason, decidedById: actor.id, decidedAt: new Date() },
      });
      const order = await tx.order.update({
        where: { id: payment.orderId! },
        data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: `Payment rejected: ${reason}` },
      });
      await notify(tx, bag, payment.customerId, { type: "PAYMENT_REJECTED", title: `Payment for order #${order.orderNumber} was rejected`, body: reason, orderId: order.id });
      await audit(tx, { actor, action: "COUNTER_PAYMENT_REJECTED", entityType: "Payment", entityId: payment.id, metadata: { reason, orderNumber: order.orderNumber } });
      bag.orderChanged(order, { status: "CANCELLED" });
      bag.push(Rooms.role("CASHIER"), "payment.updated", { paymentId: payment.id, status: "REJECTED" });
    });
    bag.flush();
  }

  /** Cash/card returned at the counter by owner. */
  async refund(paymentId: string, actor: Actor, input: RefundInput): Promise<RefundResult> {
    const bag = new EventBag();
    const r = await withTx(async (tx) => {
      const payment = await lockPayment(tx, paymentId);
      if (payment.method !== "COUNTER") throw Errors.invalid("Not a counter payment");
      const existing = await tx.refund.findUnique({ where: { idempotencyKey: `refund:${payment.id}` } });
      if (existing) return { refund: existing, status: payment.status };
      if (payment.status !== "PAID") throw new AppError("NOT_REFUNDABLE", `Only PAID payments can be refunded (current: ${payment.status})`, 409);
      const refund = await tx.refund.create({
        data: { refundRef: ref.refund(), paymentId: payment.id, amountPaise: payment.amountPaise, status: "PROCESSED", reason: input.reason, initiatedById: actor.id, idempotencyKey: `refund:${payment.id}`, processedAt: new Date() },
      });
      await transitionPayment(tx, payment, "REFUNDED", { actorId: actor.id, source: "OWNER", note: `${payment.counterMode ?? "Cash"} returned at counter: ${input.reason}` });
      await cancelOrderAfterRefund(tx, bag, payment.orderId, input.reason);
      await notify(tx, bag, payment.customerId, { type: "REFUND", title: "Refund issued at counter", body: `${formatINR(payment.amountPaise)} returned (${payment.counterMode ?? "CASH"}).`, orderId: payment.orderId });
      await audit(tx, { actor, action: "COUNTER_REFUND", entityType: "Payment", entityId: payment.id, metadata: { amountPaise: payment.amountPaise, reason: input.reason } });
      return { refund, status: "REFUNDED" as const };
    });
    bag.flush();
    return { refundId: r.refund.id, status: r.refund.status, paymentStatus: r.status };
  }

  listPending() {
    return prisma.payment.findMany({
      where: { method: "COUNTER", status: "PENDING", order: { status: "PENDING_PAYMENT" } },
      orderBy: { createdAt: "asc" },
      include: { order: { include: { table: true, customer: { select: { id: true, name: true, phone: true } }, items: true } } },
    });
  }
}

export const counterService = new CounterPaymentService();
