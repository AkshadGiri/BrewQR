import type { GatewayOrder, GatewayPayment, GatewayRefund, PaymentGateway } from "./types";
import { GatewayError } from "./types";
import { hmacHex, safeEqualHex } from "./hmac";

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Razorpay Standard Checkout + Orders API, called over HTTPS with Basic auth.
 * Works with TEST keys (rzp_test_...) and LIVE keys without code changes.
 * Docs: https://razorpay.com/docs/api/orders/ , /payments/ , /refunds/
 */
export class RazorpayGateway implements PaymentGateway {
  readonly provider = "RAZORPAY" as const;
  private readonly base = "https://api.razorpay.com/v1";

  constructor(
    readonly keyId: string,
    private readonly keySecret: string,
    private readonly webhookSecret: string,
    private readonly fetchImpl: FetchLike = (u, i) => fetch(u, i),
  ) {
    if (!keyId || !keySecret) throw new Error("Razorpay keys are not configured");
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const auth = Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64");
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.base}${path}`, {
        method,
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      });
    } catch (e) {
      throw new GatewayError(`Network error talking to Razorpay: ${(e as Error).message}`);
    }
    const json = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
    if (!res.ok) throw new GatewayError(json?.error?.description ?? `Razorpay HTTP ${res.status}`, res.status, json);
    return json;
  }

  createOrder(i: { amountPaise: number; receipt: string; notes?: Record<string, string> }) {
    return this.call<GatewayOrder>("POST", "/orders", { amount: i.amountPaise, currency: "INR", receipt: i.receipt.slice(0, 40), notes: i.notes });
  }
  fetchPayment(id: string) {
    return this.call<GatewayPayment>("GET", `/payments/${encodeURIComponent(id)}`);
  }
  async fetchOrderPayments(orderId: string) {
    const r = await this.call<{ items: GatewayPayment[] }>("GET", `/orders/${encodeURIComponent(orderId)}/payments`);
    return r.items ?? [];
  }
  capturePayment(id: string, amountPaise: number) {
    return this.call<GatewayPayment>("POST", `/payments/${encodeURIComponent(id)}/capture`, { amount: amountPaise, currency: "INR" });
  }
  refundPayment(id: string, amountPaise: number, notes?: Record<string, string>) {
    return this.call<GatewayRefund>("POST", `/payments/${encodeURIComponent(id)}/refund`, { amount: amountPaise, speed: "normal", notes });
  }
  /** signature = HMAC_SHA256(order_id + "|" + payment_id, key_secret) */
  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string) {
    return safeEqualHex(hmacHex(this.keySecret, `${orderId}|${paymentId}`), signature);
  }
  /** X-Razorpay-Signature = HMAC_SHA256(raw request body, webhook_secret) */
  verifyWebhookSignature(rawBody: string, signature: string | null) {
    if (!this.webhookSecret || !signature) return false;
    return safeEqualHex(hmacHex(this.webhookSecret, rawBody), signature);
  }
}
