import type { KotStatus } from "@prisma/client";
import { prisma, withTx } from "./db";
import { AppError, Errors } from "./errors";
import { audit, type Actor } from "./audit";
import { EventBag, Rooms } from "./realtime";
import { assertKotTransition } from "./payments/state";
import { notify } from "./payments/core";

const KITCHEN_ROLES = ["KITCHEN", "OWNER"];
function assertKitchen(actor: Actor) {
  if (!KITCHEN_ROLES.includes(actor.role)) throw Errors.forbidden("Kitchen access only");
}

/** Only KOTs of confirmed (paid / approved / Udhaar-authorized) orders ever exist. */
export async function listBoard() {
  const since = new Date(Date.now() - 45 * 60 * 1000);
  return prisma.kot.findMany({
    where: {
      order: { status: { in: ["CONFIRMED", "COMPLETED"] } },
      OR: [{ status: { in: ["NEW", "PREPARING", "READY"] } }, { status: "SERVED", servedAt: { gte: since } }],
    },
    orderBy: { createdAt: "asc" },
    include: { order: { include: { items: true, table: true, customer: { select: { name: true } } } } },
  });
}

export async function advanceKot(kotId: string, to: KotStatus, actor: Actor) {
  assertKitchen(actor);
  const bag = new EventBag();
  const kot = await withTx(async (tx) => {
    const k = await tx.kot.findUnique({ where: { id: kotId }, include: { order: true } });
    if (!k) throw Errors.notFound("KOT");
    if (k.order.status === "CANCELLED") throw Errors.conflict("ORDER_CANCELLED", "This order was cancelled");
    assertKotTransition(k.status, to);
    const now = new Date();
    const res = await tx.kot.updateMany({
      where: { id: kotId, status: k.status },
      data: { status: to, acceptedAt: to === "PREPARING" ? now : undefined, readyAt: to === "READY" ? now : undefined, servedAt: to === "SERVED" ? now : undefined },
    });
    if (res.count !== 1) throw Errors.conflict("CONCURRENT_UPDATE", "Another station already updated this KOT");
    if (to === "PREPARING") await tx.orderItem.updateMany({ where: { orderId: k.orderId, prepStatus: "PENDING" }, data: { prepStatus: "PREPARING" } });
    if (to === "READY") {
      await tx.orderItem.updateMany({ where: { orderId: k.orderId }, data: { prepStatus: "READY" } });
      await notify(tx, bag, k.order.customerId, { type: "ORDER_READY", title: `Order #${k.order.orderNumber} is ready!`, body: "Your food is ready and will be served shortly.", orderId: k.orderId });
    }
    if (to === "SERVED") await tx.order.update({ where: { id: k.orderId }, data: { status: "COMPLETED", completedAt: now } });
    await audit(tx, { actor, action: `KOT_${to}`, entityType: "Kot", entityId: kotId, metadata: { kotNumber: k.kotNumber, orderNumber: k.order.orderNumber } });
    bag.orderChanged(k.order, { kotStatus: to });
    return k;
  });
  bag.push(Rooms.role("KITCHEN"), "kot.updated", { kotId, status: to });
  bag.push(Rooms.role("OWNER"), "kot.updated", { kotId, status: to });
  bag.flush();
  return kot;
}

export async function setItemStatus(orderItemId: string, status: "PENDING" | "PREPARING" | "READY", actor: Actor) {
  assertKitchen(actor);
  const item = await prisma.orderItem.findUnique({ where: { id: orderItemId }, include: { order: { include: { kot: true } } } });
  if (!item || !item.order.kot) throw Errors.notFound("Item");
  if (item.order.kot.status === "SERVED" || item.order.status === "CANCELLED") throw new AppError("LOCKED", "KOT is closed", 409);
  await prisma.orderItem.update({ where: { id: orderItemId }, data: { prepStatus: status } });
  const bag = new EventBag();
  bag.push(Rooms.role("KITCHEN"), "kot.updated", { kotId: item.order.kot.id });
  bag.orderChanged(item.order, { itemStatus: status });
  bag.flush();
}

export async function markReprint(kotId: string, actor: Actor) {
  assertKitchen(actor);
  const k = await prisma.kot.update({ where: { id: kotId }, data: { printCount: { increment: 1 } } });
  await audit(prisma, { actor, action: "KOT_REPRINT", entityType: "Kot", entityId: kotId, metadata: { kotNumber: k.kotNumber, printCount: k.printCount } });
  return k;
}

export async function setMenuItemAvailability(menuItemId: string, isAvailable: boolean, actor: Actor) {
  if (!["KITCHEN", "OWNER"].includes(actor.role)) throw Errors.forbidden();
  const item = await prisma.menuItem.update({ where: { id: menuItemId }, data: { isAvailable } });
  await audit(prisma, { actor, action: isAvailable ? "MENU_ITEM_AVAILABLE" : "MENU_ITEM_SOLD_OUT", entityType: "MenuItem", entityId: menuItemId, metadata: { name: item.name } });
  const bag = new EventBag();
  bag.push(Rooms.menu, "menu.updated", { menuItemId, isAvailable });
  bag.push(Rooms.role("KITCHEN"), "menu.updated", { menuItemId, isAvailable });
  bag.flush();
  return item;
}
