import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { udhaarService } from "@/lib/payments";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["OWNER", "CASHIER"]);
  const input = await body(req, z.object({ amountPaise: z.number().int().positive(), mode: z.enum(["CASH", "CARD", "UPI"]), reference: z.string().trim().max(60).optional(), idempotencyKey: z.string().min(8).max(64) }));
  const r = await udhaarService.recordRepayment(params.id, user, input);
  return { ok: true, outstandingAfterPaise: r.entry.outstandingAfterPaise, duplicate: r.duplicate };
});
