import type { Payment, PaymentStatus, Prisma } from "@prisma/client";
import type { Tx } from "../db";
import { AppError, Errors } from "../errors";
import { EventBag, Rooms } from "../realtime";
import { assertTransition } from "./state";

export type Source = "CUSTOMER" | "CASHIER" | "OWNER" | "WEBHOOK" | "CHECKOUT_CALLBACK" | "RECONCILE" | "SYSTEM" | "SIMULATOR";

/**
 * Compare-and-swap payment status change. Succeeds only if the row is still in
 * `expectedFrom` — so two cashiers approving, or a webhook racing a callback, can
 * never both win. Writes an immutable history row and mirrors status on the order.
 */
export async function transitionPayment(
  tx: Tx,
  payment: Pick<Payment, "id" | "status" | "orderId">,
  to: PaymentStatus,
  opts: { actorId?: string | null; source: Source; note?: string; data?: Prisma.PaymentUncheckedUpdateManyInput; expectedFrom?: PaymentStatus },
) {
  const from = opts.expectedFrom ?? payment.status;
  assertTransition(from, to);
  const res = await tx.payment.updateMany({
    where: { id: payment.id, status: from },
    data: { ...(opts.data ?? {}), status: to, version: { increment: 1 } },
  });
  if (res.count !== 1) {
    throw new AppError("CONCURRENT_UPDATE", "This payment was already processed by someone else. Refresh to see its latest state.", 409);
  }
  await tx.paymentStatusHistory.create({
    data: { paymentId: payment.id, fromStatus: from, toStatus: to, actorId: opts.actorId ?? null, source: opts.source, note: opts.note },
  });
  if (payment.orderId) await tx.order.update({ where: { id: payment.orderId }, data: { paymentStatus: to } });
  return { from, to };
}

/** Lock a payment row for the rest of the transaction and return its fresh state. */
export async function lockPayment(tx: Tx, paymentId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Payment" WHERE id = ${paymentId} FOR UPDATE`;
  if (!rows.length) throw Errors.notFound("Payment");
  return tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
}

export async function notify(
  tx: Tx,
  bag: EventBag,
  userId: string,
  n: { type: string; title: string; body: string; orderId?: string | null },
) {
  const row = await tx.notification.create({ data: { userId, type: n.type, title: n.title, body: n.body, orderId: n.orderId ?? null } });
  bag.push(Rooms.user(userId), "notification", row);
}

/**
 * Moves an order to CONFIRMED and generates its KOT. Called ONLY after the payment
 * (or credit) has been authorized inside the same transaction. The unique
 * constraint on Kot.orderId makes duplicate KOTs impossible even under races.
 */
export async function confirmOrderAndCreateKot(tx: Tx, bag: EventBag, orderId: string) {
  const res = await tx.order.updateMany({
    where: { id: orderId, status: "PENDING_PAYMENT" },
    data: { status: "CONFIRMED", confirmedAt: new Date() },
  });
  if (res.count !== 1) {
    const o = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
    if (o?.status === "CONFIRMED" || o?.status === "COMPLETED") return null; // idempotent
    throw new AppError("ORDER_NOT_PAYABLE", `Order is ${o?.status ?? "missing"} and cannot be confirmed`, 409);
  }
  const kot = await tx.kot.create({ data: { orderId } });
  const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { table: true } });
  bag.push(Rooms.role("KITCHEN"), "kot.new", { kotId: kot.id, kotNumber: kot.kotNumber, orderId, table: order.table.label });
  bag.push(Rooms.role("OWNER"), "kot.new", { kotId: kot.id, orderId });
  bag.orderChanged(order, { status: "CONFIRMED" });
  await notify(tx, bag, order.customerId, {
    type: "ORDER_CONFIRMED",
    title: `Order #${order.orderNumber} confirmed`,
    body: `Your order has been sent to the kitchen (KOT #${kot.kotNumber}).`,
    orderId,
  });
  return kot;
}
