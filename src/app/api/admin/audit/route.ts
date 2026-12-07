import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";

export const GET = route(async (req) => {
  await requireUser(["OWNER"]);
  const sp = req.nextUrl.searchParams;
  const where: Prisma.AuditLogWhereInput = {};
  const q = sp.get("q")?.trim();
  const role = sp.get("role");
  if (q) where.OR = [{ action: { contains: q.toUpperCase() } }, { entityId: { contains: q } }, { entityType: { contains: q, mode: "insensitive" } }];
  if (role && role !== "ALL") where.actorRole = role;
  const page = Math.max(1, Number(sp.get("page") ?? 1));
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 40, take: 40, include: { actor: { select: { name: true } } } }),
    prisma.auditLog.count({ where }),
  ]);
  return { items, total, page, pages: Math.max(1, Math.ceil(total / 40)) };
});
