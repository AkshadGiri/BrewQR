import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { cancelOrder } from "@/lib/orders/order.service";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser();
  const { reason } = await body(req, z.object({ reason: z.string().trim().min(3, "Please give a reason").max(200) }));
  await cancelOrder(params.id, user, reason);
  return { ok: true };
});
