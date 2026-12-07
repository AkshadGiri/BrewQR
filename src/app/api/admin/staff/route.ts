import { z } from "zod";
import { prisma, isUniqueViolation } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser, hashPassword } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { Errors } from "@/lib/errors";

export const GET = route(async () => {
  const user = await requireUser(["OWNER"]);
  const staff = await prisma.user.findMany({ where: { cafeId: user.cafeId, role: { not: "CUSTOMER" } }, orderBy: [{ role: "asc" }, { name: "asc" }], select: { id: true, name: true, email: true, phone: true, role: true, isActive: true, createdAt: true } });
  const actions = await prisma.auditLog.groupBy({ by: ["actorId"], where: { actorId: { in: staff.map((s) => s.id) }, createdAt: { gte: new Date(Date.now() - 7 * 86400_000) } }, _count: true });
  const am = Object.fromEntries(actions.map((a) => [a.actorId, a._count]));
  return { staff: staff.map((s) => ({ ...s, actions7d: am[s.id] ?? 0 })) };
});

export const POST = route(async (req) => {
  const user = await requireUser(["OWNER"]);
  const input = await body(req, z.object({ name: z.string().trim().min(2).max(60), email: z.string().trim().toLowerCase().email(), phone: z.string().trim().regex(/^\d{10}$/, "10-digit phone").optional().or(z.literal("")), role: z.enum(["CASHIER", "KITCHEN", "OWNER"]), password: z.string().min(8, "Password must be at least 8 characters") }));
  try {
    const s = await prisma.user.create({ data: { cafeId: user.cafeId, name: input.name, email: input.email, phone: input.phone || null, role: input.role, passwordHash: await hashPassword(input.password) } });
    await audit(prisma, { actor: user, action: "STAFF_CREATED", entityType: "User", entityId: s.id, metadata: { role: s.role, email: s.email } });
    return { id: s.id };
  } catch (e) {
    if (isUniqueViolation(e)) throw Errors.conflict("DUPLICATE", "Email or phone already in use");
    throw e;
  }
});
