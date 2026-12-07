import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { listBoard } from "@/lib/kitchen.service";

export const GET = route(async () => {
  await requireUser(["KITCHEN", "OWNER"]);
  return { kots: await listBoard() };
});
