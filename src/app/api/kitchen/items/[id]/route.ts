import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { setItemStatus } from "@/lib/kitchen.service";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["KITCHEN", "OWNER"]);
  const { status } = await body(req, z.object({ status: z.enum(["PENDING", "PREPARING", "READY"]) }));
  await setItemStatus(params.id, status, user);
  return { ok: true };
});
