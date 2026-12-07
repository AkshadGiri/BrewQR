import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { udhaarService } from "@/lib/payments";

/** Customer repays Udhaar from their own wallet balance. */
export const POST = route(async (req) => {
  const user = await requireUser(["CUSTOMER"]);
  const input = await body(req, z.object({ amountPaise: z.number().int().positive(), idempotencyKey: z.string().min(8).max(64) }));
  const r = await udhaarService.recordRepayment(user.id, user, { amountPaise: input.amountPaise, mode: "WALLET", idempotencyKey: input.idempotencyKey });
  return { ok: true, outstandingAfterPaise: r.entry.outstandingAfterPaise };
});
