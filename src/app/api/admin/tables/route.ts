import { z } from "zod";
import { randomBytes } from "node:crypto";
import { prisma, isUniqueViolation } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { publicBaseUrl, qrDataUrl } from "@/lib/qr";
import { Errors } from "@/lib/errors";

export const GET = route(async (req) => {
  const user = await requireUser(["OWNER"]);
  const base = publicBaseUrl(req);
  const tables = await prisma.cafeTable.findMany({ where: { cafeId: user.cafeId }, orderBy: { number: "asc" }, include: { qrTokens: { where: { isActive: true }, take: 1, orderBy: { createdAt: "desc" } }, _count: { select: { orders: true } } } });
  const active = await prisma.order.groupBy({ by: ["tableId"], where: { status: { in: ["PENDING_PAYMENT", "CONFIRMED"] } }, _count: true });
  const activeMap = Object.fromEntries(active.map((a) => [a.tableId, a._count]));
  return {
    baseUrl: base,
    tables: await Promise.all(
      tables.map(async (t) => {
        const tok = t.qrTokens[0];
        const url = tok ? `${base}/t/${tok.token}` : null;
        return { id: t.id, number: t.number, label: t.label, seats: t.seats, zone: t.zone, isActive: t.isActive, orders: t._count.orders, activeOrders: activeMap[t.id] ?? 0, token: tok?.token ?? null, scans: tok?.scanCount ?? 0, url, qr: url ? await qrDataUrl(url) : null };
      }),
    ),
  };
});

export const POST = route(async (req) => {
  const user = await requireUser(["OWNER"]);
  const input = await body(req, z.object({ number: z.number().int().min(1).max(999), seats: z.number().int().min(1).max(20).default(4), zone: z.string().trim().max(30).optional() }));
  try {
    const t = await prisma.cafeTable.create({ data: { cafeId: user.cafeId, number: input.number, label: `T${input.number}`, seats: input.seats, zone: input.zone, qrTokens: { create: { token: randomBytes(12).toString("base64url") } } } });
    await audit(prisma, { actor: user, action: "TABLE_CREATED", entityType: "CafeTable", entityId: t.id, metadata: input });
    return { table: t };
  } catch (e) {
    if (isUniqueViolation(e)) throw Errors.conflict("DUPLICATE", `Table ${input.number} already exists`);
    throw e;
  }
});
