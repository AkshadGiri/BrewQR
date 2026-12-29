import { z } from "zod";
import { prisma } from "@/lib/db";
import { route, body, clientIp } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { cleanupWhere, clearAuditLog, rangeSchema } from "@/lib/audit-cleanup";

/** How many entries each range would delete right now. */
export const GET = route(async () => {
  await requireUser(["OWNER"]);
  const now = new Date();
  const [day, week, month, all] = await Promise.all((["day", "week", "month", "all"] as const).map((r) => prisma.auditLog.count({ where: cleanupWhere(r, now) })));
  return { counts: { day, week, month, all } };
});

export const POST = route(async (req) => {
  const user = await requireUser(["OWNER"]);
  const input = await body(req, z.object({ range: rangeSchema, until: z.string().datetime(), expectedCount: z.number().int().min(0), confirm: z.literal("DELETE") }));
  return clearAuditLog(user, { range: input.range, until: new Date(input.until), expectedCount: input.expectedCount }, clientIp(req));
});
