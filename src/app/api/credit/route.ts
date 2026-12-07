import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { creditSummary } from "@/lib/payments/udhaar.service";

export const GET = route(async () => {
  const user = await requireUser(["CUSTOMER"]);
  const summary = await creditSummary(user.id);
  const credit = await prisma.customerCredit.findUnique({ where: { userId: user.id } });
  const entries = credit ? await prisma.creditLedger.findMany({ where: { creditId: credit.id }, orderBy: { createdAt: "desc" }, take: 50, include: { order: { select: { orderNumber: true } } } }) : [];
  return { ...summary, hasAccount: !!credit, revoked: !!credit && !credit.isEnabled, entries };
});
