import { Prisma } from "@prisma/client";
import { prisma } from "./db";

export type Range = "today" | "7d" | "30d" | "90d";
const IST_OFFSET_MS = 330 * 60 * 1000;

/** Start of range, aligned to IST midnight. */
export function rangeStart(range: Range): Date {
  const nowIst = new Date(Date.now() + IST_OFFSET_MS);
  const midnightIst = Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()) - IST_OFFSET_MS;
  const days = range === "today" ? 0 : range === "7d" ? 6 : range === "30d" ? 29 : 89;
  return new Date(midnightIst - days * 86400_000);
}

const n = (v: unknown) => Number(v ?? 0);

/**
 * Financial dashboard. Definitions (kept deliberately strict):
 *  - Sales            = value of confirmed/completed orders (any method, incl. Udhaar on credit)
 *  - Order collections = PAID order payments by UPI, Cash, Card or Wallet-redemption
 *  - Cash-in          = money that actually reached the cafe: UPI + Cash + Card + wallet top-ups + Udhaar repayments
 *  - Wallet top-ups are prepaid liability, NEVER sales. Udhaar outstanding is NEVER collected cash.
 */
export async function dashboard(range: Range) {
  const from = rangeStart(range);
  const todayFrom = rangeStart("today");

  const [orderPay, topups, refunds, repayments, creditSales, outstanding, sales, ordersToday, pendingCounter, pendingUpi, failed, activeKitchen, refundPending] = await Promise.all([
    prisma.payment.groupBy({ by: ["method", "counterMode"], where: { purpose: "ORDER", status: "PAID", paidAt: { gte: from } }, _sum: { amountPaise: true }, _count: true }),
    prisma.payment.aggregate({ where: { purpose: "WALLET_TOPUP", status: "PAID", paidAt: { gte: from } }, _sum: { amountPaise: true }, _count: true }),
    prisma.refund.aggregate({ where: { status: "PROCESSED", processedAt: { gte: from } }, _sum: { amountPaise: true }, _count: true }),
    prisma.creditLedger.aggregate({ where: { type: "REPAYMENT", createdAt: { gte: from } }, _sum: { amountPaise: true }, _count: true }),
    prisma.creditLedger.aggregate({ where: { type: "CHARGE", createdAt: { gte: from } }, _sum: { amountPaise: true }, _count: true }),
    prisma.customerCredit.aggregate({ _sum: { outstandingPaise: true }, where: { outstandingPaise: { gt: 0 } }, _count: true }),
    prisma.order.aggregate({ where: { status: { in: ["CONFIRMED", "COMPLETED"] }, createdAt: { gte: from } }, _sum: { totalPaise: true }, _count: true }),
    prisma.order.count({ where: { createdAt: { gte: todayFrom }, status: { not: "CANCELLED" } } }),
    prisma.payment.count({ where: { method: "COUNTER", status: "PENDING", order: { status: "PENDING_PAYMENT" } } }),
    prisma.payment.count({ where: { method: "UPI", status: { in: ["INITIATED", "PENDING", "AUTHORIZED"] } } }),
    prisma.payment.count({ where: { status: { in: ["FAILED", "REJECTED"] }, updatedAt: { gte: from } } }),
    prisma.kot.count({ where: { status: { in: ["NEW", "PREPARING", "READY"] }, order: { status: "CONFIRMED" } } }),
    prisma.payment.count({ where: { status: "REFUND_PENDING" } }),
  ]);

  const by = (m: string, mode?: string) => orderPay.filter((r) => r.method === m && (mode === undefined || r.counterMode === mode)).reduce((s, r) => s + n(r._sum.amountPaise), 0);
  const upi = by("UPI") + by("COUNTER", "UPI"); // gateway UPI + UPI paid to the cafe QR
  const cash = by("COUNTER", "CASH");
  const card = by("COUNTER", "CARD");
  const wallet = by("WALLET");
  const topupSum = n(topups._sum.amountPaise);
  const repaySum = n(repayments._sum.amountPaise);

  const tz = Prisma.sql`'Asia/Kolkata'`;
  const bucket = range === "today" ? Prisma.sql`'hour'` : Prisma.sql`'day'`;
  const series = await prisma.$queryRaw<{ bucket: string; sales: bigint; orders: bigint; upi: bigint; counter: bigint; wallet: bigint; udhaar: bigint }[]>`
    SELECT to_char(date_trunc(${bucket}, ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}), 'YYYY-MM-DD"T"HH24') AS bucket,
           SUM("totalPaise") AS sales, COUNT(*) AS orders,
           SUM(CASE WHEN "paymentMethod"='UPI' THEN "totalPaise" ELSE 0 END) AS upi,
           SUM(CASE WHEN "paymentMethod"='COUNTER' THEN "totalPaise" ELSE 0 END) AS counter,
           SUM(CASE WHEN "paymentMethod"='WALLET' THEN "totalPaise" ELSE 0 END) AS wallet,
           SUM(CASE WHEN "paymentMethod"='UDHAAR' THEN "totalPaise" ELSE 0 END) AS udhaar
    FROM "Order"
    WHERE status IN ('CONFIRMED','COMPLETED') AND "createdAt" >= ${from}
    GROUP BY 1 ORDER BY 1`;

  // Fill gaps so the chart has a point per bucket.
  const points: { label: string; sales: number; orders: number; upi: number; counter: number; wallet: number; udhaar: number }[] = [];
  const map = new Map(series.map((s) => [s.bucket, s]));
  const steps = range === "today" ? 24 : range === "7d" ? 7 : range === "30d" ? 30 : 90;
  const stepMs = range === "today" ? 3600_000 : 86400_000;
  const startLocal = new Date(from.getTime() + IST_OFFSET_MS); // wall-clock IST as UTC fields
  for (let i = 0; i < steps; i++) {
    const t = new Date(startLocal.getTime() + i * stepMs);
    const key = `${t.toISOString().slice(0, 10)}T${range === "today" ? String(t.getUTCHours()).padStart(2, "0") : "00"}`;
    const s = map.get(key);
    points.push({
      label: range === "today" ? `${String(t.getUTCHours()).padStart(2, "0")}:00` : t.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }),
      sales: n(s?.sales),
      orders: n(s?.orders),
      upi: n(s?.upi),
      counter: n(s?.counter),
      wallet: n(s?.wallet),
      udhaar: n(s?.udhaar),
    });
  }

  const topItems = await prisma.$queryRaw<{ name: string; qty: bigint; revenue: bigint }[]>`
    SELECT oi."nameSnapshot" AS name, SUM(oi.quantity) AS qty, SUM(oi."lineTotalPaise") AS revenue
    FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId"
    WHERE o.status IN ('CONFIRMED','COMPLETED') AND o."createdAt" >= ${from}
    GROUP BY 1 ORDER BY 3 DESC LIMIT 6`;

  const nearLimit = await prisma.$queryRaw<{ id: string; name: string; outstanding: number; limit: number; enabled: boolean }[]>`
    SELECT u.id, u.name, c."outstandingPaise" AS outstanding, c."limitPaise" AS limit, c."isEnabled" AS enabled
    FROM "CustomerCredit" c JOIN "User" u ON u.id = c."userId"
    WHERE c."outstandingPaise" > 0 AND (c."limitPaise" = 0 OR c."outstandingPaise" * 100 >= c."limitPaise" * 85 OR c."isEnabled" = false)
    ORDER BY c."outstandingPaise" DESC LIMIT 5`;

  const recentProblems = await prisma.payment.findMany({
    where: { status: { in: ["REJECTED", "FAILED", "REFUNDED", "REFUND_PENDING"] }, updatedAt: { gte: new Date(Date.now() - 48 * 3600_000) } },
    orderBy: { updatedAt: "desc" },
    take: 5,
    select: { id: true, status: true, method: true, amountPaise: true, rejectionReason: true, failureReason: true, updatedAt: true, order: { select: { orderNumber: true } } },
  });

  return {
    range,
    from,
    kpis: {
      salesPaise: n(sales._sum.totalPaise),
      salesOrders: sales._count,
      ordersToday,
      pendingCounter,
      pendingUpi,
      activeKitchen,
      failed,
      refundPending,
    },
    collections: {
      upi,
      cash,
      card,
      walletRedeemed: wallet,
      orderCollections: upi + cash + card + wallet,
      walletTopups: topupSum,
      walletTopupCount: topups._count,
      udhaarRepayments: repaySum,
      udhaarCreditSales: n(creditSales._sum.amountPaise),
      udhaarOutstanding: n(outstanding._sum.outstandingPaise),
      udhaarAccounts: outstanding._count,
      cashIn: upi + cash + card + topupSum + repaySum,
      refunds: n(refunds._sum.amountPaise),
      refundCount: refunds._count,
    },
    series: points,
    topItems: topItems.map((t) => ({ name: t.name, qty: n(t.qty), revenue: n(t.revenue) })),
    alerts: { nearLimit: nearLimit.map((r) => ({ ...r, outstanding: n(r.outstanding), limit: n(r.limit) })), recentProblems },
  };
}
