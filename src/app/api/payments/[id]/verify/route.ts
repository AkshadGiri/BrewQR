import { z } from "zod";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { razorpayService } from "@/lib/payments";

/** Razorpay Checkout `handler` posts here. The response is the SERVER's verdict, never the browser's. */
const schema = z.object({ razorpay_order_id: z.string().min(5), razorpay_payment_id: z.string().min(5), razorpay_signature: z.string().min(10).max(128) });

export const POST = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["CUSTOMER"]);
  const b = await body(req, schema);
  return razorpayService.verifyCheckout(user, { paymentId: params.id, providerOrderId: b.razorpay_order_id, providerPaymentId: b.razorpay_payment_id, signature: b.razorpay_signature });
});
