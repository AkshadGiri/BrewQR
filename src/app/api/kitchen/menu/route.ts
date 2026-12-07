import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";

export const GET = route(async () => {
  await requireUser(["KITCHEN", "OWNER"]);
  const items = await prisma.menuItem.findMany({ orderBy: [{ category: { sortOrder: "asc" } }, { sortOrder: "asc" }], select: { id: true, name: true, isAvailable: true, category: { select: { name: true } } } });
  return { items };
});
