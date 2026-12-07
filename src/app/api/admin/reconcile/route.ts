import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { razorpayService } from "@/lib/payments";
import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";

export const POST = route(async () => {
  const user = await requireUser(["OWNER"]);
  const results = await razorpayService.reconcileStale(0);
  await audit(prisma, { actor: user, action: "MANUAL_RECONCILE", entityType: "System", entityId: "upi", metadata: { checked: results.length } });
  return { checked: results.length, results };
});
