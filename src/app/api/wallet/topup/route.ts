import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { razorpayService } from "@/lib/payments";

export const POST = route(async (req) => {
  const user = await requireUser(["CUSTOMER"]);
  const input = await body(req, z.object({ amountPaise: z.number().int(), idempotencyKey: z.string().min(8).max(64) }));
  return razorpayService.createTopup(user, input);
});
