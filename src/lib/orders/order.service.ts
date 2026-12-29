import type { PaymentMethod } from "@prisma/client";
import { prisma, withTx, isUniqueViolation } from "../db";
import { AppError, Errors } from "../errors";
import { ref } from "../ids";
import { audit, type Actor } from "../audit";
import { EventBag, Rooms } from "../realtime";
import { priceCart, type CartLine } from "./pricing";
import { paymentServices } from "../payments";
import { lockPayment, transitionPayment } from "../payments/core";
import { creditSummary } from "../payments/udhaar.service";
import type { InitiateResult } from "../payments/types";
import { activeProvider } from "../payments/gateway";
import { demoMode } from "../demo";

export type PlaceOrderInput = {
  tableId: string;
  items: CartLine[];
  notes?: string;
  method: PaymentMethod;
  /** COUNTER only: "UPI" means the customer pays to the cafe UPI QR and the cashier confirms it. */
  counterMode?: "UPI";
  idempotencyKey: string;
};

/**
 * Creates the order + its single payment record (INITIATED) atomically, then hands
 * control to the chosen method's service. Re-sending the same idempotencyKey returns
 * the same order and never charges twice.
 */
export async function placeOrder(actor: Actor & { cafeId: string }, input: PlaceOrderInput) {
  if (actor.role !== "CUSTOMER") throw Errors.forbidden("Only customers can place orders");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(input.idempotencyKey)) throw Errors.invalid("Invalid idempotency key");

  const existing = await prisma.order.findUnique({ where: { customerId_idempotencyKey: { customerId: actor.id, idempotencyKey: input.idempotencyKey } }, include: { payment: true } });
  if (existing) return replay(existing.id, actor);

  const table = await prisma.cafeTable.findUnique({ where: { id: input.tableId } });
  if (!table || !table.isActive || table.cafeId !== actor.cafeId) throw Errors.invalid("Invalid table. Please scan the QR code on your table again.");

  const quote = await priceCart(prisma, actor.cafeId, input.items);

  // Fast, friendly pre-checks (authoritative checks happen atomically inside each service).
  if (input.method === "UPI" && !activeProvider()) throw new AppError("ONLINE_UPI_OFF", "Online UPI is not available. Choose \"UPI – scan cafe QR\" instead.", 400);
  if (input.counterMode === "UPI") {
    if (input.method !== "COUNTER") throw Errors.invalid("UPI QR is a counter payment");
    const cafe = await prisma.cafe.findUniqueOrThrow({ where: { id: actor.cafeId }, select: { upiId: true, upiQrImage: true } });
    if (!cafe.upiId && !cafe.upiQrImage) throw new AppError("UPI_QR_NOT_SET", "The cafe has not set up its UPI QR yet. Please pay at the counter.", 400);
  }
  if (input.method === "UDHAAR") {
    const c = await creditSummary(actor.id);
    if (!c.enabled) throw new AppError("UDHAAR_NOT_AUTHORIZED", "Udhaar is not enabled for your account", 403);
    if (c.availablePaise < quote.totalPaise) throw new AppError("CREDIT_LIMIT_EXCEEDED", "This order exceeds your available Udhaar credit", 402);
  }
  if (input.method === "WALLET") {
    const w = await prisma.wallet.findUnique({ where: { userId: actor.id } });
    if ((w?.balancePaise ?? 0) < quote.totalPaise) throw new AppError("INSUFFICIENT_BALANCE", "Insufficient wallet balance. Please top up or choose another method.", 402);
  }

  let created;
  try {
    created = await withTx(async (tx) => {
      const order = await tx.order.create({
        data: {
          cafeId: actor.cafeId,
          tableId: table.id,
          customerId: actor.id,
          paymentMethod: input.method,
          subtotalPaise: quote.subtotalPaise,
          taxPaise: quote.taxPaise,
          servicePaise: quote.servicePaise,
          totalPaise: quote.totalPaise,
          notes: input.notes?.trim().slice(0, 200) || null,
          idempotencyKey: input.idempotencyKey,
          items: {
            create: quote.lines.map((l) => ({
              menuItemId: l.menuItemId,
              nameSnapshot: l.name,
              unitPricePaise: l.unitPricePaise,
              addOnsSnapshot: l.addOns,
              addOnsPaise: l.addOnsPaise,
              quantity: l.quantity,
              lineTotalPaise: l.lineTotalPaise,
              instructions: l.instructions ?? null,
            })),
          },
        },
      });
      const isUpi = input.method === "UPI";
      const provider = isUpi ? activeProvider() : null;
      const payment = await tx.payment.create({
        data: {
          txnRef: ref.payment(),
          purpose: "ORDER",
          orderId: order.id,
          customerId: actor.id,
          method: input.method,
          provider,
          counterMode: input.method === "COUNTER" && input.counterMode === "UPI" ? "UPI" : null,
          amountPaise: quote.totalPaise,
          idempotencyKey: `order:${order.id}`,
          isDemo: provider === "MOCK" || demoMode(),
        },
      });
      await tx.paymentStatusHistory.create({ data: { paymentId: payment.id, toStatus: "INITIATED", actorId: actor.id, source: "CUSTOMER", note: `Order #${order.orderNumber} placed` } });
      await audit(tx, { actor, action: "ORDER_PLACED", entityType: "Order", entityId: order.id, metadata: { orderNumber: order.orderNumber, totalPaise: quote.totalPaise, method: input.method, counterMode: input.counterMode ?? null, table: table.label } });
      return { order, payment };
    });
  } catch (e) {
    if (isUniqueViolation(e)) {
      const o = await prisma.order.findUniqueOrThrow({ where: { customerId_idempotencyKey: { customerId: actor.id, idempotencyKey: input.idempotencyKey } } });
      return replay(o.id, actor);
    }
    throw e;
  }

  const bag = new EventBag();
  bag.push(Rooms.role("OWNER"), "order.updated", { orderId: created.order.id });
  bag.flush();

  const result = await paymentServices[input.method].initiate(created.payment.id, actor);
  return { orderId: created.order.id, orderNumber: created.order.orderNumber, paymentId: created.payment.id, ...result };
}

async function replay(orderId: string, actor: Actor): Promise<InitiateResult & { orderId: string; orderNumber: number; paymentId: string; replayed: true }> {
  const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { payment: true } });
  const p = o.payment!;
  let res: InitiateResult;
  if (p.status === "INITIATED") res = await paymentServices[p.method].initiate(p.id, actor);
  else if (p.method === "UPI" && p.status === "PENDING") res = await paymentServices.UPI.initiate(p.id, actor);
  else res = { status: p.status, next: p.method === "COUNTER" && p.status === "PENDING" ? "PAY_AT_COUNTER" : "DONE" };
  return { orderId: o.id, orderNumber: o.orderNumber, paymentId: p.id, ...res, replayed: true };
}

/** Cancel an order whose payment has not completed. Prevents any later approval. */
export async function cancelOrder(orderId: string, actor: Actor, reason: string) {
  const bag = new EventBag();
  await withTx(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId } });
    if (!order) throw Errors.notFound("Order");
    const isOwnerOfOrder = actor.role === "CUSTOMER" && order.customerId === actor.id;
    const isStaff = actor.role === "OWNER" || actor.role === "CASHIER";
    if (!isOwnerOfOrder && !isStaff) throw Errors.forbidden();
    if (order.status !== "PENDING_PAYMENT") throw Errors.conflict("NOT_CANCELLABLE", order.status === "CONFIRMED" ? "This order is already paid and in the kitchen. Ask the owner for a refund." : `Order is ${order.status}`);

    const payment = await tx.payment.findUniqueOrThrow({ where: { orderId } });
    const locked = await lockPayment(tx, payment.id);
    if (["INITIATED", "PENDING", "AUTHORIZED"].includes(locked.status)) {
      await transitionPayment(tx, locked, "FAILED", { actorId: actor.id, source: isStaff ? (actor.role as "OWNER" | "CASHIER") : "CUSTOMER", note: `Order cancelled: ${reason}`, data: { failureReason: "ORDER_CANCELLED" } });
    } else if (locked.status !== "FAILED") {
      throw Errors.conflict("NOT_CANCELLABLE", `Payment is ${locked.status}`);
    }
    const res = await tx.order.updateMany({ where: { id: orderId, status: "PENDING_PAYMENT" }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason } });
    if (res.count !== 1) throw Errors.conflict("CONCURRENT_UPDATE", "Order changed, please refresh");
    await audit(tx, { actor, action: "ORDER_CANCELLED", entityType: "Order", entityId: orderId, metadata: { reason, paymentStatusBefore: locked.status } });
    bag.orderChanged(order, { status: "CANCELLED" });
    bag.push(Rooms.role("CASHIER"), "payment.updated", { paymentId: payment.id, status: "FAILED" });
  });
  bag.flush();
}

export async function getOrderForViewer(orderId: string, viewer: Actor) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      items: true,
      table: true,
      kot: true,
      customer: { select: { id: true, name: true, phone: true } },
      payment: { include: { history: { orderBy: { createdAt: "asc" } }, refunds: true, decidedBy: { select: { name: true } } } },
    },
  });
  if (!order) throw Errors.notFound("Order");
  if (viewer.role === "CUSTOMER" && order.customerId !== viewer.id) throw Errors.notFound("Order");
  return order;
}
