import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { dashboard, type Range } from "@/lib/analytics";

export const GET = route(async (req) => {
  await requireUser(["OWNER"]);
  const r = (req.nextUrl.searchParams.get("range") ?? "7d") as Range;
  return dashboard(["today", "7d", "30d", "90d"].includes(r) ? r : "7d");
});
