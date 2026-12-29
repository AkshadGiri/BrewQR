import { prisma } from "./db";
import { qrDataUrl } from "./qr";

/** UPI IDs look like name@bank. */
export const UPI_ID_RE = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9.\-]{1,64}$/;

/** Standard UPI deep link (NPCI). Any UPI app opens it with the amount and note filled in. */
export function upiLink(input: { upiId: string; payeeName?: string | null; amountPaise: number; note: string }) {
  const p = new URLSearchParams({ pa: input.upiId, pn: (input.payeeName || "Cafe").slice(0, 50), am: (input.amountPaise / 100).toFixed(2), cu: "INR", tn: input.note.slice(0, 50) });
  return `upi://pay?${p.toString().replace(/\+/g, "%20")}`;
}

/** What the customer needs to pay one order to the cafe's own UPI account. */
export async function upiPayDetails(cafeId: string, order: { orderNumber: number; totalPaise: number }) {
  const cafe = await prisma.cafe.findUnique({ where: { id: cafeId }, select: { name: true, upiId: true, upiPayeeName: true, upiQrImage: true } });
  if (!cafe || (!cafe.upiId && !cafe.upiQrImage)) return null;
  const payee = cafe.upiPayeeName || cafe.name;
  const link = cafe.upiId ? upiLink({ upiId: cafe.upiId, payeeName: payee, amountPaise: order.totalPaise, note: `Order ${order.orderNumber}` }) : null;
  // An uploaded QR is shown as-is (the customer types the amount). A generated QR has the amount built in.
  const qr = cafe.upiQrImage || (link ? await qrDataUrl(link) : null);
  return { upiId: cafe.upiId, payeeName: payee, link, qr, amountIncluded: !cafe.upiQrImage && !!link };
}
