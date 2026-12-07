import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { paymentWhere } from "@/lib/admin-filters";

export const GET = route(async (req) => {
  await requireUser(["OWNER"]);
  const sp = req.nextUrl.searchParams;
  const where = paymentWhere(sp);
  const page = Math.max(1, Number(sp.get("page") ?? 1));
  const [items, total, sums] = await Promise.all([
    prisma.payment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * 30,
      take: 30,
      include: { order: { select: { orderNumber: true, table: { select: { label: true } } } }, decidedBy: { select: { name: true } } },
    }),
    prisma.payment.count({ where }),
    prisma.payment.aggregate({ where, _sum: { amountPaise: true } }),
  ]);
  const customers = await prisma.user.findMany({ where: { id: { in: [...new Set(items.map((i) => i.customerId))] } }, select: { id: true, name: true } });
  const cmap = Object.fromEntries(customers.map((c) => [c.id, c.name]));
  return { items: items.map((i) => ({ ...i, customerName: cmap[i.customerId] ?? "—" })), total, page, pages: Math.max(1, Math.ceil(total / 30)), sumPaise: sums._sum.amountPaise ?? 0 };
});
