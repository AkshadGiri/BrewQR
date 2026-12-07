import { z } from "zod";
import { prisma, isUniqueViolation } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { Errors } from "@/lib/errors";

export const POST = route(async (req) => {
  const user = await requireUser(["OWNER"]);
  const { name } = await body(req, z.object({ name: z.string().trim().min(2).max(30) }));
  const count = await prisma.category.count({ where: { cafeId: user.cafeId } });
  try {
    const c = await prisma.category.create({ data: { cafeId: user.cafeId, name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), sortOrder: count } });
    await audit(prisma, { actor: user, action: "CATEGORY_CREATED", entityType: "Category", entityId: c.id, metadata: { name } });
    return { category: c };
  } catch (e) {
    if (isUniqueViolation(e)) throw Errors.conflict("DUPLICATE", "A category with this name already exists");
    throw e;
  }
});
