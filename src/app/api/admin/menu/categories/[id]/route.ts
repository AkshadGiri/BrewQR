import { z } from "zod";
import { prisma } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";

export const PATCH = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["OWNER"]);
  const input = await body(req, z.object({ name: z.string().trim().min(2).max(30).optional(), isActive: z.boolean().optional(), sortOrder: z.number().int().min(0).max(100).optional() }));
  const c = await prisma.category.update({ where: { id: params.id }, data: input });
  await audit(prisma, { actor: user, action: "CATEGORY_UPDATED", entityType: "Category", entityId: c.id, metadata: input });
  return { category: c };
});
