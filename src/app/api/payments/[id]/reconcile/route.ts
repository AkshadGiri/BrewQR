import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { razorpayService } from "@/lib/payments";
import { Errors } from "@/lib/errors";

export const POST = route<{ id: string }>(async (_req, { params }) => {
  const user = await requireUser();
  const p = await prisma.payment.findUnique({ where: { id: params.id } });
  if (!p) throw Errors.notFound("Payment");
  if (user.role !== "OWNER" && p.customerId !== user.id) throw Errors.forbidden();
  return razorpayService.reconcile(p.id, "RECONCILE");
});
