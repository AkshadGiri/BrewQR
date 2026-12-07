import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";

export const GET = route(async () => {
  const user = await requireUser(["OWNER"]);
  const categories = await prisma.category.findMany({
    where: { cafeId: user.cafeId },
    orderBy: { sortOrder: "asc" },
    include: { items: { orderBy: { sortOrder: "asc" }, include: { addOns: { orderBy: [{ groupName: "asc" }, { pricePaise: "asc" }] }, _count: { select: { orderItems: true } } } } },
  });
  return { categories };
});
