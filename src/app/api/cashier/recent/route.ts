import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";

export const GET = route(async () => {
  await requireUser(["CASHIER", "OWNER"]);
  const since = new Date(Date.now() - 24 * 3600_000);
  const items = await prisma.payment.findMany({
    where: { method: "COUNTER", status: { in: ["PAID", "REJECTED", "REFUNDED"] }, decidedAt: { gte: since } },
    orderBy: { decidedAt: "desc" },
    take: 25,
    include: { decidedBy: { select: { name: true } }, order: { select: { orderNumber: true, table: { select: { label: true } }, customer: { select: { name: true } } } } },
  });
  const pendingUdhaar = await prisma.customerCredit.findMany({ where: { outstandingPaise: { gt: 0 } }, include: { user: { select: { id: true, name: true, phone: true } } }, orderBy: { outstandingPaise: "desc" }, take: 20 });
  return { items, udhaar: pendingUdhaar };
});
