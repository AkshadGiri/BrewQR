import { prisma, withTx } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { itemInput } from "@/lib/menu-schemas";
import { Errors } from "@/lib/errors";
import { EventBag, Rooms } from "@/lib/realtime";

export const PATCH = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["OWNER"]);
  const input = await body(req, itemInput.partial());
  const before = await prisma.menuItem.findUnique({ where: { id: params.id } });
  if (!before) throw Errors.notFound("Menu item");
  const item = await withTx(async (tx) => {
    const { addOns, ...fields } = input;
    const updated = await tx.menuItem.update({ where: { id: params.id }, data: { ...fields, imageUrl: fields.imageUrl === "" ? null : fields.imageUrl } });
    if (addOns) {
      const keep = addOns.filter((a) => a.id).map((a) => a.id!);
      // Add-ons referenced by past orders are snapshotted in OrderItem, so they can be deactivated safely.
      await tx.addOn.updateMany({ where: { menuItemId: params.id, id: { notIn: keep } }, data: { isActive: false } });
      for (const a of addOns) {
        if (a.id) await tx.addOn.update({ where: { id: a.id }, data: { groupName: a.groupName, name: a.name, pricePaise: a.pricePaise, isActive: a.isActive } });
        else await tx.addOn.create({ data: { menuItemId: params.id, groupName: a.groupName, name: a.name, pricePaise: a.pricePaise } });
      }
    }
    return updated;
  });
  await audit(prisma, { actor: user, action: "MENU_ITEM_UPDATED", entityType: "MenuItem", entityId: item.id, metadata: { before: { pricePaise: before.pricePaise, isAvailable: before.isAvailable, name: before.name }, after: { pricePaise: item.pricePaise, isAvailable: item.isAvailable, name: item.name } } });
  const bag = new EventBag();
  bag.push(Rooms.menu, "menu.updated", { menuItemId: item.id, isAvailable: item.isAvailable });
  bag.push(Rooms.role("KITCHEN"), "menu.updated", { menuItemId: item.id });
  bag.flush();
  return { item };
});

export const DELETE = route<{ id: string }>(async (_req, { params }) => {
  const user = await requireUser(["OWNER"]);
  const used = await prisma.orderItem.count({ where: { menuItemId: params.id } });
  if (used > 0) throw Errors.conflict("ITEM_IN_USE", "This item appears in past orders. Mark it unavailable instead of deleting.");
  const item = await prisma.menuItem.delete({ where: { id: params.id } });
  await audit(prisma, { actor: user, action: "MENU_ITEM_DELETED", entityType: "MenuItem", entityId: item.id, metadata: { name: item.name } });
  return { ok: true };
});
