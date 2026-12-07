import { prisma } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { itemInput } from "@/lib/menu-schemas";
import { EventBag, Rooms } from "@/lib/realtime";

export const POST = route(async (req) => {
  const user = await requireUser(["OWNER"]);
  const input = await body(req, itemInput);
  const item = await prisma.menuItem.create({
    data: { ...input, imageUrl: input.imageUrl || null, addOns: { create: input.addOns.map(({ id: _id, ...a }) => a) } },
  });
  await audit(prisma, { actor: user, action: "MENU_ITEM_CREATED", entityType: "MenuItem", entityId: item.id, metadata: { name: item.name, pricePaise: item.pricePaise } });
  const bag = new EventBag();
  bag.push(Rooms.menu, "menu.updated", { menuItemId: item.id });
  bag.flush();
  return { item };
});
