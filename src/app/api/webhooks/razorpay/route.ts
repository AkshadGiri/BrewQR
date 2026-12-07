import { NextResponse, type NextRequest } from "next/server";
import { razorpayService } from "@/lib/payments";
import { errorResponse } from "@/lib/api";

/**
 * Razorpay webhook. Configure in Dashboard → Settings → Webhooks:
 *   URL:   https://<your-domain>/api/webhooks/razorpay
 *   Secret: RAZORPAY_WEBHOOK_SECRET
 *   Events: payment.authorized, payment.captured, payment.failed, order.paid, refund.processed, refund.failed
 * The RAW body is used for HMAC verification — never re-serialised JSON.
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  try {
    const r = await razorpayService.handleWebhook("RAZORPAY", raw, req.headers.get("x-razorpay-signature"), req.headers.get("x-razorpay-event-id"));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return errorResponse(e);
  }
}
