import { NextResponse } from "next/server";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { exportAuditCsv, rangeSchema } from "@/lib/audit-cleanup";

/** Backup download. The headers tell the delete step exactly what was saved. */
export const GET = route(async (req) => {
  await requireUser(["OWNER"]);
  const range = rangeSchema.parse(req.nextUrl.searchParams.get("range") ?? "all");
  const { csv, count, until } = await exportAuditCsv(range);
  const stamp = until.toISOString().slice(0, 16).replace(/[:T]/g, "-");
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="brewqr-audit-${range}-${stamp}.csv"`,
      "Cache-Control": "no-store",
      "X-Audit-Count": String(count),
      "X-Audit-Until": until.toISOString(),
    },
  });
});
