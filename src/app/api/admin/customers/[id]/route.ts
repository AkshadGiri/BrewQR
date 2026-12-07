import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { Errors } from "@/lib/errors";

export const GET = route<{ id: string }>(async (_req, { params }) => {
  await requireUser(["OWNER", "CASHIER"]);
  const c = await prisma.user.findUnique({
    where: { id: params.id },
    include: {
      wallet: { include: { entries: { orderBy: { createdAt: "desc" }, take: 100 } } },
      credit: { include: { entries: { orderBy: { createdAt: "desc" }, take: 100, include: { order: { select: { orderNumber: true } }, recordedBy: { select: { name: true } } } }, authorizedBy: { select: { name: true } } } },
      orders: { orderBy: { createdAt: "desc" }, take: 20, include: { table: { select: { label: true } }, payment: { select: { status: true, method: true, isDemo: true } } } },
    },
  });
  if (!c || c.role !== "CUSTOMER") throw Errors.notFound("Customer");
  const { passwordHash: _ph, ...safe } = c;
  return { customer: safe };
});
