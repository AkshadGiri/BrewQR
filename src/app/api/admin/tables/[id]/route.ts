import { z } from "zod";
import { prisma } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";

export const PATCH = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["OWNER"]);
  const input = await body(req, z.object({ seats: z.number().int().min(1).max(20).optional(), zone: z.string().trim().max(30).optional(), isActive: z.boolean().optional() }));
  const t = await prisma.cafeTable.update({ where: { id: params.id }, data: input });
  await audit(prisma, { actor: user, action: "TABLE_UPDATED", entityType: "CafeTable", entityId: t.id, metadata: input });
  return { table: t };
});
