import type { Prisma, PaymentMethod, PaymentStatus, PaymentPurpose } from "@prisma/client";

export function paymentWhere(sp: URLSearchParams): Prisma.PaymentWhereInput {
  const where: Prisma.PaymentWhereInput = {};
  const method = sp.get("method");
  const status = sp.get("status");
  const purpose = sp.get("purpose");
  const q = sp.get("q")?.trim();
  const from = sp.get("from");
  const to = sp.get("to");
  if (method && method !== "ALL") where.method = method as PaymentMethod;
  if (status && status !== "ALL") where.status = status as PaymentStatus;
  if (purpose && purpose !== "ALL") where.purpose = purpose as PaymentPurpose;
  if (from || to) where.createdAt = { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(`${to}T23:59:59.999+05:30`) } : {}) };
  if (q) {
    const num = Number(q.replace(/^#/, ""));
    where.OR = [
      { txnRef: { contains: q, mode: "insensitive" } },
      { providerPaymentId: { contains: q, mode: "insensitive" } },
      { providerOrderId: { contains: q, mode: "insensitive" } },
      ...(Number.isInteger(num) && num > 0 ? [{ order: { orderNumber: num } }] : []),
    ];
  }
  return where;
}
