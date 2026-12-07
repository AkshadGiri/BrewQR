import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { refundPayment } from "@/lib/payments";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["OWNER"]);
  const input = await body(req, z.object({ reason: z.string().trim().min(3, "A reason is required").max(200), idempotencyKey: z.string().min(8).max(64) }));
  return refundPayment(params.id, user, input);
});
