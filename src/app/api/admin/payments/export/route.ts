import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { paymentWhere } from "@/lib/admin-filters";

const esc = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const GET = route(async (req) => {
  await requireUser(["OWNER"]);
  const rows = await prisma.payment.findMany({
    where: paymentWhere(req.nextUrl.searchParams),
    orderBy: { createdAt: "desc" },
    take: 20000,
    include: { order: { select: { orderNumber: true, table: { select: { label: true } } } }, decidedBy: { select: { name: true } } },
  });
  const users = await prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.customerId))] } }, select: { id: true, name: true, phone: true } });
  const u = Object.fromEntries(users.map((x) => [x.id, x]));
  const header = ["Txn Ref", "Created (IST)", "Purpose", "Order #", "Table", "Customer", "Phone", "Method", "Counter Mode", "Provider", "Demo", "Status", "Amount (INR)", "Amount (paise)", "Provider Order ID", "Provider Payment ID", "Decided By", "Rejection Reason", "Failure Reason", "Paid At (IST)"];
  const ist = (d: Date | null) => (d ? new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) : "");
  const lines = rows.map((r) =>
    [r.txnRef, ist(r.createdAt), r.purpose, r.order?.orderNumber, r.order?.table.label, u[r.customerId]?.name, u[r.customerId]?.phone, r.method, r.counterMode, r.provider, r.isDemo ? "DEMO" : "", r.status, (r.amountPaise / 100).toFixed(2), r.amountPaise, r.providerOrderId, r.providerPaymentId, r.decidedBy?.name, r.rejectionReason, r.failureReason, ist(r.paidAt)]
      .map(esc)
      .join(","),
  );
  const csv = "﻿" + [header.join(","), ...lines].join("\r\n");
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="brewqr-payments-${new Date().toISOString().slice(0, 10)}.csv"` } });
});
