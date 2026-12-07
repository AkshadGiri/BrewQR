import type { Prisma, OrderStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";

export const GET = route(async (req) => {
  await requireUser(["OWNER", "CASHIER"]);
  const sp = req.nextUrl.searchParams;
  const where: Prisma.OrderWhereInput = {};
  const status = sp.get("status");
  if (status && status !== "ALL") where.status = status as OrderStatus;
  const q = sp.get("q")?.trim();
  if (q) {
    const num = Number(q.replace(/^#/, ""));
    where.OR = [{ customer: { name: { contains: q, mode: "insensitive" } } }, { table: { label: { equals: q.toUpperCase() } } }, ...(Number.isInteger(num) && num > 0 ? [{ orderNumber: num }] : [])];
  }
  const page = Math.max(1, Number(sp.get("page") ?? 1));
  const [items, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * 25,
      take: 25,
      include: { table: { select: { label: true } }, customer: { select: { name: true, phone: true } }, kot: { select: { kotNumber: true, status: true } }, payment: { select: { id: true, status: true, method: true, isDemo: true, txnRef: true } }, items: { select: { nameSnapshot: true, quantity: true } } },
    }),
    prisma.order.count({ where }),
  ]);
  return { items, total, page, pages: Math.max(1, Math.ceil(total / 25)) };
});
