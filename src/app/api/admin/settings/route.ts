import { z } from "zod";
import { prisma } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { integrationStatus } from "@/lib/integrations";
import { publicBaseUrl } from "@/lib/qr";
import { UPI_ID_RE } from "@/lib/upi";

const emptyToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);
/** Uploaded QR images are stored as small data URLs (under ~450 KB). */
const QR_IMAGE_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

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
    upiId: z.preprocess(emptyToNull, z.string().trim().regex(UPI_ID_RE, "Enter a valid UPI ID, like cafename@okaxis").max(100).nullable()).optional(),
    upiPayeeName: z.preprocess(emptyToNull, z.string().trim().max(50).nullable()).optional(),
    upiQrImage: z.preprocess(emptyToNull, z.string().max(600_000, "QR image is too large. Use an image under 400 KB.").regex(QR_IMAGE_RE, "QR image must be PNG, JPG or WEBP").nullable()).optional(),
  }));
  const before = await prisma.cafe.findUniqueOrThrow({ where: { id: user.cafeId } });
  const cafe = await prisma.cafe.update({ where: { id: user.cafeId }, data: input });
  await audit(prisma, { actor: user, action: "SETTINGS_UPDATED", entityType: "Cafe", entityId: cafe.id, metadata: {
      before: { taxBps: before.taxBps, serviceBps: before.serviceBps, udhaarGlobal: before.udhaarGlobal, name: before.name, upiId: before.upiId, upiQrImage: before.upiQrImage ? "set" : null },
      after: { ...input, upiQrImage: input.upiQrImage === undefined ? undefined : input.upiQrImage ? "set" : null },
    },
  });
  return { cafe };
});
