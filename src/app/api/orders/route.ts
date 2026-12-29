import { z } from "zod";
import { prisma } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { cartSchema } from "@/lib/orders/pricing";
import { placeOrder } from "@/lib/orders/order.service";
import { currentTable } from "@/lib/table";
import { Errors } from "@/lib/errors";

const schema = z.object({
  items: cartSchema,
  notes: z.string().max(200).optional(),
  // UPI_QR = pay to the cafe own UPI QR; stored as a COUNTER payment that the cashier confirms.
  method: z.enum(["UPI", "UPI_QR", "WALLET", "COUNTER", "UDHAAR"]),
  idempotencyKey: z.string().min(8).max(64),
});

export const POST = route(async (req) => {
  const user = await requireUser(["CUSTOMER"]);
  const input = await body(req, schema);
  const table = await currentTable();
  if (!table) throw Errors.invalid("Table not detected. Please scan the QR code on your table.");
  const { method, ...rest } = input;
  return placeOrder(user, { ...rest, tableId: table.id, ...(method === "UPI_QR" ? { method: "COUNTER", counterMode: "UPI" } : { method }) });
});

export const GET = route(async () => {
  const user = await requireUser(["CUSTOMER"]);
  const orders = await prisma.order.findMany({
    where: { customerId: user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { items: true, table: true, kot: { select: { status: true, kotNumber: true } }, payment: { select: { status: true, method: true, isDemo: true, txnRef: true } } },
  });
  return { orders };
});
