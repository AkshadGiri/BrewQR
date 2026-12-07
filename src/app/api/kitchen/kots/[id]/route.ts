import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { advanceKot, markReprint } from "@/lib/kitchen.service";

const map = { accept: "PREPARING", ready: "READY", served: "SERVED" } as const;

export const POST = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["KITCHEN", "OWNER"]);
  const { action } = await body(req, z.object({ action: z.enum(["accept", "ready", "served", "reprint"]) }));
  if (action === "reprint") return { kot: await markReprint(params.id, user) };
  await advanceKot(params.id, map[action], user);
  return { ok: true };
});
