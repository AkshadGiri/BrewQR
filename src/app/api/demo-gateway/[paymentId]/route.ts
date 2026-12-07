import { z } from "zod";
import { prisma } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { getMockGateway } from "@/lib/payments/gateway";
import { razorpayService } from "@/lib/payments";
import { audit } from "@/lib/audit";
import { Errors } from "@/lib/errors";

/**
 * ███ DEMO GATEWAY SIMULATOR ███  (only for provider = MOCK payments)
 * Plays the role of the customer's UPI app + the gateway. It never touches Razorpay.
 *  - success:         gateway captures, browser returns with signature, webhook also fires
 *  - failure:         gateway declines
 *  - pending:         authorised only (capture happens server-side when verified)
 *  - closed_browser:  money captured but the browser never returns → webhook alone settles it
 *  - delayed_webhook: browser returns, webhook arrives ~6 s later (no-op, idempotent)
 *  - bad_signature:   browser returns a tampered signature (rejected)
 *  - amount_mismatch: gateway reports a different amount (rejected)
 */
const schema = z.object({ scenario: z.enum(["success", "failure", "pending", "closed_browser", "delayed_webhook", "bad_signature", "amount_mismatch"]) });

export const GET = route<{ paymentId: string }>(async (_req, { params }) => {
  const user = await requireUser();
  const p = await prisma.payment.findUnique({ where: { id: params.paymentId }, include: { order: { select: { orderNumber: true } } } });
  if (!p || (p.customerId !== user.id && user.role !== "OWNER")) throw Errors.notFound("Payment");
  if (p.provider !== "MOCK") throw Errors.invalid("Not a DEMO payment");
  return { payment: { id: p.id, txnRef: p.txnRef, amountPaise: p.amountPaise, status: p.status, purpose: p.purpose, orderId: p.orderId, orderNumber: p.order?.orderNumber, providerOrderId: p.providerOrderId } };
});

export const POST = route<{ paymentId: string }>(async (req, { params }) => {
  const user = await requireUser(["CUSTOMER"]);
  const { scenario } = await body(req, schema);
  const p = await prisma.payment.findUnique({ where: { id: params.paymentId } });
  if (!p || p.customerId !== user.id) throw Errors.notFound("Payment");
  if (p.provider !== "MOCK" || !p.providerOrderId) throw Errors.invalid("This payment is not using the DEMO gateway");
  if (p.status !== "PENDING") throw Errors.conflict("NOT_PENDING", `Payment is already ${p.status}`);

  const gw = getMockGateway();
  const outcome = scenario === "failure" ? "failure" : scenario === "pending" ? "pending" : "success";
  const { payment: gp, signature } = await gw.simulateCustomerAction(p.providerOrderId, outcome, scenario === "amount_mismatch" ? Math.max(100, p.amountPaise - 5000) : undefined);
  await audit(prisma, { actor: user, action: "DEMO_GATEWAY_SIMULATION", entityType: "Payment", entityId: p.id, metadata: { scenario, mockPaymentId: gp.id } });

  const fireWebhook = async () => {
    const evName = gp.status === "captured" ? "payment.captured" : gp.status === "failed" ? "payment.failed" : "payment.authorized";
    const hook = gw.buildWebhook(evName, gp);
    try {
      await razorpayService.handleWebhook("MOCK", hook.body, hook.signature, hook.eventId);
    } catch (e) {
      console.error("[demo-gateway] webhook processing failed", e);
    }
  };

  if (scenario === "closed_browser") {
    setTimeout(fireWebhook, 2500);
    return { returnToApp: false, message: "DEMO: Payment captured at gateway, but the browser was closed. The webhook will settle the order in ~3 s." };
  }
  if (scenario === "delayed_webhook") setTimeout(fireWebhook, 6000);
  else if (scenario !== "bad_signature") setTimeout(fireWebhook, 800);

  return {
    returnToApp: true,
    callback: {
      razorpay_order_id: p.providerOrderId,
      razorpay_payment_id: gp.id,
      razorpay_signature: scenario === "bad_signature" ? "0".repeat(64) : signature,
    },
  };
});
