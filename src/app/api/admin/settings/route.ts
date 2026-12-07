import { z } from "zod";
import { prisma } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { integrationStatus } from "@/lib/integrations";
import { publicBaseUrl } from "@/lib/qr";

export const GET = route(async (req) => {
  const user = await requireUser(["OWNER"]);
  const cafe = await prisma.cafe.findUniqueOrThrow({ where: { id: user.cafeId } });
  const webhookStats = await prisma.webhookEvent.groupBy({ by: ["provider"], _count: true, _max: { receivedAt: true } });
  const failedHooks = await prisma.webhookEvent.count({ where: { processedAt: null } });
  return { cafe, integrations: integrationStatus(), baseUrl: publicBaseUrl(req), webhookStats, failedHooks };
});

export const PATCH = route(async (req) => {
  const user = await requireUser(["OWNER"]);
  const input = await body(req, z.object({
    name: z.string().trim().min(2).max(60).optional(),
    tagline: z.string().trim().max(80).optional(),
    address: z.string().trim().max(200).optional(),
    phone: z.string().trim().max(20).optional(),
    taxBps: z.number().int().min(0).max(2800).optional(),
    serviceBps: z.number().int().min(0).max(2000).optional(),
    udhaarGlobal: z.boolean().optional(),
  }));
  const before = await prisma.cafe.findUniqueOrThrow({ where: { id: user.cafeId } });
  const cafe = await prisma.cafe.update({ where: { id: user.cafeId }, data: input });
  await audit(prisma, { actor: user, action: "SETTINGS_UPDATED", entityType: "Cafe", entityId: cafe.id, metadata: { before: { taxBps: before.taxBps, serviceBps: before.serviceBps, udhaarGlobal: before.udhaarGlobal, name: before.name }, after: input } });
  return { cafe };
});
