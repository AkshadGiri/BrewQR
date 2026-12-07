import { NextResponse, type NextRequest } from "next/server";
import { razorpayService } from "@/lib/payments";
import { errorResponse } from "@/lib/api";

/** DEMO gateway webhook — same pipeline as Razorpay, different secret, provider = MOCK. */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  try {
    const r = await razorpayService.handleWebhook("MOCK", raw, req.headers.get("x-razorpay-signature"), req.headers.get("x-razorpay-event-id"));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return errorResponse(e);
  }
}
