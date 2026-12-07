import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { counterService } from "@/lib/payments";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["CASHIER", "OWNER"]);
  const { reason } = await body(req, z.object({ reason: z.string().trim().min(3, "A rejection reason is required").max(200) }));
  await counterService.reject(params.id, user, { reason });
  return { ok: true };
});
