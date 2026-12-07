import { z } from "zod";
import type { Db } from "../db";
import { Errors } from "../errors";
import { percentOf } from "../money";

export const cartLineSchema = z.object({
  menuItemId: z.string().min(1),
  quantity: z.number().int().min(1, "Quantity must be at least 1").max(20, "Max 20 per item"),
  addOnIds: z.array(z.string()).max(10).default([]),
  instructions: z.string().trim().max(140).optional(),
});
export const cartSchema = z.array(cartLineSchema).min(1, "Your cart is empty").max(30);
export type CartLine = z.infer<typeof cartLineSchema>;

export type PricedLine = {
  menuItemId: string;
  name: string;
  imageUrl: string | null;
  unitPricePaise: number;
  addOns: { id: string; name: string; groupName: string; pricePaise: number }[];
  addOnsPaise: number;
  quantity: number;
  lineTotalPaise: number;
  instructions?: string;
};

export type Quote = { lines: PricedLine[]; subtotalPaise: number; taxPaise: number; servicePaise: number; totalPaise: number; taxBps: number; serviceBps: number };

/** Server-side price calculation. Client-sent prices are never read. */
export async function priceCart(db: Db, cafeId: string, cart: CartLine[]): Promise<Quote> {
  const cafe = await db.cafe.findUniqueOrThrow({ where: { id: cafeId } });
  const ids = [...new Set(cart.map((l) => l.menuItemId))];
  const items = await db.menuItem.findMany({
    where: { id: { in: ids }, category: { cafeId } },
    include: { addOns: true, category: true },
  });
  const byId = new Map(items.map((i) => [i.id, i]));
  const lines: PricedLine[] = cart.map((l) => {
    const item = byId.get(l.menuItemId);
    if (!item) throw Errors.invalid("An item in your cart no longer exists. Please refresh the menu.");
    if (!item.isAvailable || !item.category.isActive) throw Errors.conflict("ITEM_UNAVAILABLE", `${item.name} is currently unavailable`);
    const uniqueAddOns = [...new Set(l.addOnIds)];
    const addOns = uniqueAddOns.map((aid) => {
      const a = item.addOns.find((x) => x.id === aid && x.isActive);
      if (!a) throw Errors.invalid(`An add-on for ${item.name} is no longer available`);
      return { id: a.id, name: a.name, groupName: a.groupName, pricePaise: a.pricePaise };
    });
    // only one option per "single-choice" group (Size, Milk)
    const groups = addOns.map((a) => a.groupName).filter((g) => g === "Size" || g === "Milk");
    if (new Set(groups).size !== groups.length) throw Errors.invalid(`Choose only one ${groups[0]} for ${item.name}`);
    const addOnsPaise = addOns.reduce((s, a) => s + a.pricePaise, 0);
    return {
      menuItemId: item.id,
      name: item.name,
      imageUrl: item.imageUrl,
      unitPricePaise: item.pricePaise,
      addOns,
      addOnsPaise,
      quantity: l.quantity,
      lineTotalPaise: (item.pricePaise + addOnsPaise) * l.quantity,
      instructions: l.instructions || undefined,
    };
  });
  const subtotalPaise = lines.reduce((s, l) => s + l.lineTotalPaise, 0);
  const taxPaise = percentOf(subtotalPaise, cafe.taxBps);
  const servicePaise = percentOf(subtotalPaise, cafe.serviceBps);
  return { lines, subtotalPaise, taxPaise, servicePaise, totalPaise: subtotalPaise + taxPaise + servicePaise, taxBps: cafe.taxBps, serviceBps: cafe.serviceBps };
}
