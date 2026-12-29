import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { counterService } from "@/lib/payments";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["CASHIER", "OWNER"]);
  const input = await body(req, z.object({ mode: z.enum(["CASH", "CARD", "UPI"]), cardReference: z.string().trim().max(40).optional() }));
  return counterService.approve(params.id, user, input);
});
