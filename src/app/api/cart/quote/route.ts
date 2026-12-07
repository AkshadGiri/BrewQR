import { z } from "zod";
import { prisma } from "@/lib/db";
import { route, body } from "@/lib/api";
import { cartSchema, priceCart } from "@/lib/orders/pricing";

export const POST = route(async (req) => {
  const { items } = await body(req, z.object({ items: cartSchema }));
  const cafe = await prisma.cafe.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
  return priceCart(prisma, cafe.id, items);
});
