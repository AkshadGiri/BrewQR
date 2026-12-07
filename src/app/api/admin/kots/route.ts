import type { KotStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";

export const GET = route(async (req) => {
  await requireUser(["OWNER"]);
  const status = req.nextUrl.searchParams.get("status");
  const items = await prisma.kot.findMany({
    where: status && status !== "ALL" ? { status: status as KotStatus } : {},
    orderBy: { createdAt: "desc" },
    take: 60,
    include: { order: { select: { id: true, orderNumber: true, status: true, paymentMethod: true, notes: true, table: { select: { label: true } }, items: true, customer: { select: { name: true } } } } },
  });
  return { items };
});
