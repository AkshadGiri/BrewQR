import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { currentTable } from "@/lib/table";
import { currentUser } from "@/lib/auth";

export const GET = route(async () => {
  const cafe = await prisma.cafe.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
  const [categories, table, user] = await Promise.all([
    prisma.category.findMany({
      where: { cafeId: cafe.id, isActive: true },
      orderBy: { sortOrder: "asc" },
      include: { items: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { addOns: { where: { isActive: true }, orderBy: { pricePaise: "asc" } } } } },
    }),
    currentTable(),
    currentUser(),
  ]);
  return {
    cafe: { name: cafe.name, tagline: cafe.tagline, taxBps: cafe.taxBps },
    table: table ? { id: table.id, label: table.label, number: table.number } : null,
    user: user ? { name: user.name, role: user.role } : null,
    categories,
  };
});
