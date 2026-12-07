import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";

export const GET = route(async (req) => {
  const user = await requireUser(["OWNER", "CASHIER"]);
  const q = req.nextUrl.searchParams.get("q")?.trim();
  const customers = await prisma.user.findMany({
    where: { cafeId: user.cafeId, role: "CUSTOMER", ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { email: { contains: q, mode: "insensitive" } }] } : {}) },
    orderBy: { createdAt: "desc" },
    include: { wallet: { select: { balancePaise: true } }, credit: true, _count: { select: { orders: true } } },
  });
  const spent = await prisma.order.groupBy({ by: ["customerId"], where: { status: { in: ["CONFIRMED", "COMPLETED"] } }, _sum: { totalPaise: true } });
  const sm = Object.fromEntries(spent.map((s) => [s.customerId, s._sum.totalPaise ?? 0]));
  return {
    customers: customers.map((c) => ({
      id: c.id, name: c.name, phone: c.phone, email: c.email, isActive: c.isActive, createdAt: c.createdAt,
      walletPaise: c.wallet?.balancePaise ?? 0, orders: c._count.orders, spentPaise: sm[c.id] ?? 0,
      credit: c.credit ? { isEnabled: c.credit.isEnabled, limitPaise: c.credit.limitPaise, outstandingPaise: c.credit.outstandingPaise } : null,
    })),
  };
});
