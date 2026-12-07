import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { udhaarService } from "@/lib/payments";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["OWNER"]);
  const input = await body(req, z.object({ isEnabled: z.boolean(), limitPaise: z.number().int().min(0).max(10_000_000) }));
  return { credit: await udhaarService.updateSettings(params.id, user, input) };
});
