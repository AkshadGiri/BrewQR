import { z } from "zod";
import { prisma } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser, hashPassword } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { Errors } from "@/lib/errors";

export const PATCH = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["OWNER"]);
  const input = await body(req, z.object({ isActive: z.boolean().optional(), role: z.enum(["CASHIER", "KITCHEN", "OWNER"]).optional(), password: z.string().min(8).optional() }));
  if (params.id === user.id && (input.isActive === false || (input.role && input.role !== "OWNER"))) throw Errors.forbidden("You cannot disable or demote your own account");
  const target = await prisma.user.findUnique({ where: { id: params.id } });
  if (!target || target.role === "CUSTOMER") throw Errors.notFound("Staff member");
  await prisma.user.update({ where: { id: params.id }, data: { isActive: input.isActive, role: input.role, passwordHash: input.password ? await hashPassword(input.password) : undefined } });
  if (input.isActive === false || input.password) await prisma.session.deleteMany({ where: { userId: params.id } });
  await audit(prisma, { actor: user, action: "STAFF_UPDATED", entityType: "User", entityId: params.id, metadata: { isActive: input.isActive, role: input.role, passwordReset: !!input.password } });
  return { ok: true };
});
