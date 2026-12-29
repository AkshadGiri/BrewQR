import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { getOrderForViewer } from "@/lib/orders/order.service";
import { razorpayService } from "@/lib/payments";
import { upiPayDetails } from "@/lib/upi";

const lastReconcile = new Map<string, number>();

export const GET = route<{ id: string }>(async (_req, { params }) => {
  const user = await requireUser();
  let order = await getOrderForViewer(params.id, user);
  // Self-healing: if a UPI payment is still pending, ask the gateway (throttled to once / 8s).
  const p = order.payment;
  if (p && p.method === "UPI" && ["PENDING", "AUTHORIZED"].includes(p.status) && p.providerOrderId) {
    const last = lastReconcile.get(p.id) ?? 0;
    if (Date.now() - last > 8000 && Date.now() - new Date(p.updatedAt).getTime() > 5000) {
      lastReconcile.set(p.id, Date.now());
      try {
        const r = await razorpayService.reconcile(p.id, "RECONCILE");
        if (r.changed) order = await getOrderForViewer(params.id, user);
      } catch (e) {
        console.warn("[orders] reconcile failed", (e as Error).message);
      }
    }
  }
  let checkout = null;
  if (p && p.method === "UPI" && p.status === "PENDING" && user.id === order.customerId) checkout = await razorpayService.checkoutPayload(p.id).catch(() => null);
  let upiPay = null;
  const cp = order.payment;
  if (cp && cp.method === "COUNTER" && cp.counterMode === "UPI" && cp.status === "PENDING" && user.id === order.customerId) upiPay = await upiPayDetails(user.cafeId, order);
  return { order, checkout, upiPay };
});
