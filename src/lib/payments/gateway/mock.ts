import { prisma } from "../../db";
import { shortCode } from "../../ids";
import type { GatewayOrder, GatewayPayment, GatewayRefund, PaymentGateway, GatewayPaymentStatus } from "./types";
import { GatewayError } from "./types";
import { hmacHex, safeEqualHex } from "./hmac";

/**
 * ███ DEMO GATEWAY ███
 * A local stand-in that mimics Razorpay's API contract so the full UPI pipeline
 * (order → checkout → signature verify → server fetch → webhook → reconcile) can
 * be demonstrated without credentials. Every payment it touches is stored with
 * provider = MOCK and isDemo = true, and ids are prefixed "_DEMO_". It can NEVER
 * produce a Razorpay-provider payment.
 */
export const MOCK_SECRET = () => process.env.MOCK_GATEWAY_SECRET || "brewqr_demo_gateway_secret";
export const MOCK_WEBHOOK_SECRET = () => process.env.MOCK_GATEWAY_WEBHOOK_SECRET || "brewqr_demo_webhook_secret";

export class MockGateway implements PaymentGateway {
  readonly provider = "MOCK" as const;
  readonly keyId = "rzp_demo_mock";

  async createOrder(i: { amountPaise: number; receipt: string }): Promise<GatewayOrder> {
    const o = await prisma.mockGatewayOrder.create({
      data: { id: `order_DEMO_${shortCode(14)}`, amountPaise: i.amountPaise, receipt: i.receipt },
    });
    return { id: o.id, amount: o.amountPaise, currency: o.currency, receipt: o.receipt, status: o.status };
  }

  private toPayment(p: { id: string; orderId: string; amountPaise: number; status: string; method: string; vpa: string | null; errorCode: string | null }): GatewayPayment {
    return {
      id: p.id,
      order_id: p.orderId,
      amount: p.amountPaise,
      currency: "INR",
      status: p.status as GatewayPaymentStatus,
      method: p.method,
      vpa: p.vpa,
      error_code: p.errorCode,
      error_description: p.errorCode ? "DEMO: payment declined by simulator" : null,
      captured: p.status === "captured",
    };
  }

  async fetchPayment(id: string) {
    const p = await prisma.mockGatewayPayment.findUnique({ where: { id } });
    if (!p) throw new GatewayError("DEMO payment not found", 404);
    return this.toPayment(p);
  }
  async fetchOrderPayments(orderId: string) {
    const ps = await prisma.mockGatewayPayment.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });
    return ps.map((p) => this.toPayment(p));
  }
  async capturePayment(id: string, amountPaise: number) {
    const p = await prisma.mockGatewayPayment.findUnique({ where: { id } });
    if (!p) throw new GatewayError("DEMO payment not found", 404);
    if (p.amountPaise !== amountPaise) throw new GatewayError("Capture amount mismatch", 400);
    if (p.status === "authorized") {
      const u = await prisma.mockGatewayPayment.update({ where: { id }, data: { status: "captured" } });
      await prisma.mockGatewayOrder.update({ where: { id: p.orderId }, data: { status: "paid" } });
      return this.toPayment(u);
    }
    return this.toPayment(p);
  }
  async refundPayment(id: string, amountPaise: number): Promise<GatewayRefund> {
    const p = await prisma.mockGatewayPayment.findUnique({ where: { id } });
    if (!p || p.status !== "captured") throw new GatewayError("DEMO payment is not captured", 400);
    await prisma.mockGatewayPayment.update({ where: { id }, data: { status: "refunded" } });
    return { id: `rfnd_DEMO_${shortCode(12)}`, payment_id: id, amount: amountPaise, status: "processed" };
  }
  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string) {
    return safeEqualHex(hmacHex(MOCK_SECRET(), `${orderId}|${paymentId}`), signature);
  }
  verifyWebhookSignature(rawBody: string, signature: string | null) {
    return !!signature && safeEqualHex(hmacHex(MOCK_WEBHOOK_SECRET(), rawBody), signature);
  }

  /** Simulator-only: what a customer's UPI app would do on the gateway's side. */
  async simulateCustomerAction(orderId: string, outcome: "success" | "failure" | "pending", amountOverridePaise?: number) {
    const o = await prisma.mockGatewayOrder.findUnique({ where: { id: orderId } });
    if (!o) throw new GatewayError("DEMO order not found", 404);
    const status = outcome === "success" ? "captured" : outcome === "failure" ? "failed" : "authorized";
    const p = await prisma.mockGatewayPayment.create({
      data: {
        id: `pay_DEMO_${shortCode(14)}`,
        orderId,
        amountPaise: amountOverridePaise ?? o.amountPaise,
        status,
        vpa: "demo@upi",
        errorCode: outcome === "failure" ? "BAD_REQUEST_ERROR" : null,
      },
    });
    await prisma.mockGatewayOrder.update({ where: { id: orderId }, data: { status: status === "captured" ? "paid" : "attempted" } });
    const payment = this.toPayment(p);
    const signature = hmacHex(MOCK_SECRET(), `${orderId}|${p.id}`);
    return { payment, signature };
  }

  /** Simulator-only: build a signed webhook exactly like Razorpay would send. */
  buildWebhook(event: string, payment: GatewayPayment) {
    const body = JSON.stringify({
      entity: "event",
      event,
      contains: ["payment"],
      payload: { payment: { entity: payment } },
      created_at: Math.floor(Date.now() / 1000),
    });
    return { body, signature: hmacHex(MOCK_WEBHOOK_SECRET(), body), eventId: `evt_DEMO_${shortCode(14)}` };
  }
}
