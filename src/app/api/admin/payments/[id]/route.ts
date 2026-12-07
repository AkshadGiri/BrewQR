import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { Errors } from "@/lib/errors";

export const GET = route<{ id: string }>(async (_req, { params }) => {
  await requireUser(["OWNER"]);
  const payment = await prisma.payment.findUnique({
    where: { id: params.id },
    include: {
      order: { include: { items: true, table: true, kot: true } },
      history: { orderBy: { createdAt: "asc" }, include: { actor: { select: { name: true, role: true } } } },
      attempts: { orderBy: { createdAt: "asc" } },
      refunds: { include: { initiatedBy: { select: { name: true } } } },
      walletEntries: { orderBy: { createdAt: "asc" } },
      decidedBy: { select: { name: true } },
    },
  });
  if (!payment) throw Errors.notFound("Payment");
  const customer = await prisma.user.findUnique({ where: { id: payment.customerId }, select: { id: true, name: true, phone: true, email: true } });
  const creditEntries = await prisma.creditLedger.findMany({ where: { paymentId: payment.id }, orderBy: { createdAt: "asc" } });
  const audit = await prisma.auditLog.findMany({ where: { entityId: { in: [payment.id, payment.orderId ?? "-"] } }, orderBy: { createdAt: "asc" }, include: { actor: { select: { name: true } } } });
  return { payment, customer, creditEntries, audit };
});
