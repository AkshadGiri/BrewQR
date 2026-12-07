import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import type { Actor } from "@/lib/audit";
import { RazorpayGateway } from "@/lib/payments/gateway/razorpay";
import { hmacHex } from "@/lib/payments/gateway/hmac";
import { setGatewayOverrides } from "@/lib/payments/gateway";
import type { GatewayPayment } from "@/lib/payments/gateway/types";
import { randomUUID } from "node:crypto";

export const KEY_ID = "rzp_test_brewqr";
export const KEY_SECRET = "test_key_secret_123";
export const WEBHOOK_SECRET = "test_webhook_secret_456";

/** In-memory stand-in for api.razorpay.com so tests exercise the REAL RazorpayGateway client code. */
export class FakeRazorpayServer {
  orders = new Map<string, { id: string; amount: number; currency: string; receipt: string; status: string }>();
  payments = new Map<string, GatewayPayment>();
  down = false;
  private n = 0;

  fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    if (this.down) throw new Error("ECONNRESET");
    const u = new URL(url);
    const p = u.pathname.replace("/v1", "");
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const auth = (init?.headers as Record<string, string>)?.Authorization;
    if (auth !== `Basic ${Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString("base64")}`) return json(401, { error: { description: "Authentication failed" } });
    let m: RegExpMatchArray | null;
    if (init?.method === "POST" && p === "/orders") {
      const o = { id: `order_T${++this.n}${Date.now()}`, amount: body.amount, currency: body.currency, receipt: body.receipt, status: "created" };
      this.orders.set(o.id, o);
      return json(200, o);
    }
    if ((m = p.match(/^\/orders\/([^/]+)\/payments$/))) return json(200, { items: [...this.payments.values()].filter((x) => x.order_id === m![1]) });
    if ((m = p.match(/^\/payments\/([^/]+)\/capture$/))) {
      const pay = this.payments.get(m[1]);
      if (!pay) return json(404, { error: { description: "not found" } });
      if (pay.status === "authorized") pay.status = "captured";
      return json(200, pay);
    }
    if ((m = p.match(/^\/payments\/([^/]+)\/refund$/))) {
      const pay = this.payments.get(m[1]);
      if (!pay || pay.status !== "captured") return json(400, { error: { description: "not refundable" } });
      pay.status = "refunded";
      return json(200, { id: `rfnd_T${++this.n}`, payment_id: pay.id, amount: body.amount, status: "processed" });
    }
    if ((m = p.match(/^\/payments\/([^/]+)$/))) {
      const pay = this.payments.get(m[1]);
      return pay ? json(200, pay) : json(404, { error: { description: "not found" } });
    }
    return json(404, { error: { description: `no route ${p}` } });
  };

  /** What happens inside the customer's UPI app. */
  customerPays(orderId: string, status: "captured" | "failed" | "authorized", amountOverride?: number) {
    const o = this.orders.get(orderId)!;
    const pay: GatewayPayment = {
      id: `pay_T${++this.n}${Date.now()}`,
      order_id: orderId,
      amount: amountOverride ?? o.amount,
      currency: "INR",
      status,
      method: "upi",
      error_code: status === "failed" ? "BAD_REQUEST_ERROR" : null,
      error_description: status === "failed" ? "Payment was declined by the bank" : null,
    };
    this.payments.set(pay.id, pay);
    return { payment: pay, signature: hmacHex(KEY_SECRET, `${orderId}|${pay.id}`) };
  }

  webhook(event: string, payment: GatewayPayment, eventId = `evt_${randomUUID()}`) {
    const body = JSON.stringify({ entity: "event", event, payload: { payment: { entity: payment } }, created_at: 1 });
    return { body, signature: hmacHex(WEBHOOK_SECRET, body), eventId };
  }
}

function json(status: number, data: unknown) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

export function installFakeRazorpay() {
  const server = new FakeRazorpayServer();
  setGatewayOverrides({ razorpay: new RazorpayGateway(KEY_ID, KEY_SECRET, WEBHOOK_SECRET, server.fetch) });
  return server;
}

export type World = Awaited<ReturnType<typeof makeWorld>>;

/** Fresh cafe, staff, customers, table and a ₹100 item (+5% tax = ₹105 per unit). */
export async function makeWorld() {
  const tag = randomUUID().slice(0, 8);
  const cafe = await prisma.cafe.create({ data: { name: `Test Cafe ${tag}`, slug: `test-${tag}`, taxBps: 500 } });
  const pw = await hashPassword("x");
  const mk = (role: "OWNER" | "CASHIER" | "KITCHEN" | "CUSTOMER", name: string) =>
    prisma.user.create({ data: { cafeId: cafe.id, name, email: `${name}-${tag}@t.dev`, passwordHash: pw, role } });
  const [owner, cashier, kitchen, alice, bob] = await Promise.all([mk("OWNER", "owner"), mk("CASHIER", "cashier"), mk("KITCHEN", "kitchen"), mk("CUSTOMER", "alice"), mk("CUSTOMER", "bob")]);
  const table = await prisma.cafeTable.create({ data: { cafeId: cafe.id, number: 1, label: "T1" } });
  const cat = await prisma.category.create({ data: { cafeId: cafe.id, name: "Coffee", slug: "coffee" } });
  const item = await prisma.menuItem.create({ data: { categoryId: cat.id, name: "Latte", description: "x", pricePaise: 10000 } });
  const actor = (u: { id: string; role: Actor["role"]; name: string }) => ({ id: u.id, role: u.role, name: u.name, cafeId: cafe.id });
  return {
    cafe, table, item,
    owner: actor(owner), cashier: actor(cashier), kitchen: actor(kitchen), alice: actor(alice), bob: actor(bob),
    cart: (qty = 1) => [{ menuItemId: item.id, quantity: qty, addOnIds: [] as string[] }],
  };
}

export const key = () => randomUUID().replace(/-/g, "");

export async function walletBalance(userId: string) {
  return (await prisma.wallet.findUnique({ where: { userId } }))?.balancePaise ?? 0;
}

export async function ledgerSum(userId: string) {
  const w = await prisma.wallet.findUnique({ where: { userId }, include: { entries: true } });
  return (w?.entries ?? []).reduce((s, e) => s + (e.direction === "CREDIT" ? e.amountPaise : -e.amountPaise), 0);
}
