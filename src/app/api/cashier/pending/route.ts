import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { counterService } from "@/lib/payments";

export const GET = route(async () => {
  await requireUser(["CASHIER", "OWNER"]);
  return { items: await counterService.listPending() };
});
