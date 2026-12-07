import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { setMenuItemAvailability } from "@/lib/kitchen.service";

export const POST = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["KITCHEN", "OWNER"]);
  const { isAvailable } = await body(req, z.object({ isAvailable: z.boolean() }));
  return { item: await setMenuItemAvailability(params.id, isAvailable, user) };
});
