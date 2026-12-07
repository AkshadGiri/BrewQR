import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { prisma, withTx } from "@/lib/db";
import { placeOrder, cancelOrder } from "@/lib/orders/order.service";
import { razorpayService, counterService, udhaarService, refundPayment } from "@/lib/payments";
import { getOrCreateWallet, postWalletEntry } from "@/lib/payments/wallet.service";
import { canTransition } from "@/lib/payments/state";
import { installFakeRazorpay, makeWorld, key, walletBalance, ledgerSum, type FakeRazorpayServer, type World } from "./helpers";

let rzp: FakeRazorpayServer;
let w: World;

async function fundWallet(userId: string, amountPaise: number) {
  await withTx(async (tx) => {
    const wallet = await getOrCreateWallet(tx, userId);
    await postWalletEntry(tx, { walletId: wallet.id, direction: "CREDIT", reason: "ADJUSTMENT", amountPaise, idempotencyKey: `fund:${key()}`, note: "test funding" });
  });
}

async function enableCredit(customerId: string, limitPaise: number) {
  await udhaarService.updateSettings(customerId, w.owner, { isEnabled: true, limitPaise });
}

async function upiOrder(actor = w.alice, qty = 1) {
  const r = await placeOrder(actor, { tableId: w.table.id, items: w.cart(qty), method: "UPI", idempotencyKey: key() });
  expect(r.next).toBe("GATEWAY_CHECKOUT");
  expect(r.checkout?.provider).toBe("RAZORPAY");
  return r as typeof r & { checkout: NonNullable<typeof r.checkout> };
}

const kotCount = (orderId: string) => prisma.kot.count({ where: { orderId } });
const payment = (id: string) => prisma.payment.findUniqueOrThrow({ where: { id } });
const order = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });

beforeAll(() => {
  rzp = installFakeRazorpay();
});
beforeEach(async () => {
  w = await makeWorld();
  rzp.down = false;
});

describe("State machine", () => {
  it("rejects invalid transitions", () => {
    expect(canTransition("PENDING", "PAID")).toBe(true);
    expect(canTransition("REJECTED", "PAID")).toBe(false);
    expect(canTransition("REFUNDED", "PAID")).toBe(false);
    expect(canTransition("PAID", "PENDING")).toBe(false);
    expect(canTransition("INITIATED", "REFUNDED")).toBe(false);
  });
});

describe("A. UPI via Razorpay", () => {
  it("1. successful UPI payment → PAID, exactly one KOT", async () => {
    const r = await upiOrder();
    expect(r.checkout.amountPaise).toBe(10500);
    const { payment: gp, signature } = rzp.customerPays(r.checkout.providerOrderId, "captured");
    const res = await razorpayService.verifyCheckout(w.alice, { paymentId: r.paymentId, providerOrderId: gp.order_id, providerPaymentId: gp.id, signature });
    expect(res.status).toBe("PAID");
    expect((await payment(r.paymentId)).providerPaymentId).toBe(gp.id);
    expect((await order(r.orderId)).status).toBe("CONFIRMED");
    expect(await kotCount(r.orderId)).toBe(1);
  });

  it("2. failed UPI payment → FAILED, no KOT, retry allowed", async () => {
    const r = await upiOrder();
    const { payment: gp, signature } = rzp.customerPays(r.checkout.providerOrderId, "failed");
    const res = await razorpayService.verifyCheckout(w.alice, { paymentId: r.paymentId, providerOrderId: gp.order_id, providerPaymentId: gp.id, signature });
    expect(res.status).toBe("FAILED");
    expect(await kotCount(r.orderId)).toBe(0);
    expect((await order(r.orderId)).status).toBe("PENDING_PAYMENT");
    const retry = await razorpayService.retry(r.paymentId, w.alice);
    expect(retry.status).toBe("PENDING");
    expect(retry.checkout!.providerOrderId).not.toBe(r.checkout.providerOrderId);
  });

  it("3. pending UPI payment (authorized, capture pending) is captured server-side", async () => {
    const r = await upiOrder();
    const { payment: gp, signature } = rzp.customerPays(r.checkout.providerOrderId, "authorized");
    expect((await payment(r.paymentId)).status).toBe("PENDING");
    const res = await razorpayService.verifyCheckout(w.alice, { paymentId: r.paymentId, providerOrderId: gp.order_id, providerPaymentId: gp.id, signature });
    expect(res.status).toBe("PAID"); // auto-capture via Payments API
    expect(rzp.payments.get(gp.id)!.status).toBe("captured");
    expect(await kotCount(r.orderId)).toBe(1);
  });

  it("3b. pending with no gateway attempt stays PENDING on reconcile", async () => {
    const r = await upiOrder();
    const res = await razorpayService.reconcile(r.paymentId);
    expect(res.status).toBe("PENDING");
    expect(await kotCount(r.orderId)).toBe(0);
  });

  it("4. duplicate Razorpay webhook is processed exactly once", async () => {
    const r = await upiOrder();
    const { payment: gp } = rzp.customerPays(r.checkout.providerOrderId, "captured");
    const hook = rzp.webhook("payment.captured", gp, "evt_dup_1");
    const first = await razorpayService.handleWebhook("RAZORPAY", hook.body, hook.signature, hook.eventId);
    const second = await razorpayService.handleWebhook("RAZORPAY", hook.body, hook.signature, hook.eventId);
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    // Same payment, different event id (Razorpay sends both payment.captured and order.paid)
    const third = rzp.webhook("order.paid", gp);
    await razorpayService.handleWebhook("RAZORPAY", third.body, third.signature, third.eventId);
    expect(await kotCount(r.orderId)).toBe(1);
    expect(await prisma.paymentStatusHistory.count({ where: { paymentId: r.paymentId, toStatus: "PAID" } })).toBe(1);
  });

  it("5. delayed webhook after checkout callback is a harmless no-op", async () => {
    const r = await upiOrder();
    const { payment: gp, signature } = rzp.customerPays(r.checkout.providerOrderId, "captured");
    await razorpayService.verifyCheckout(w.alice, { paymentId: r.paymentId, providerOrderId: gp.order_id, providerPaymentId: gp.id, signature });
    const hook = rzp.webhook("payment.captured", gp);
    const res = await razorpayService.handleWebhook("RAZORPAY", hook.body, hook.signature, hook.eventId);
    expect(res.outcome).toMatchObject({ duplicate: true });
    expect(await kotCount(r.orderId)).toBe(1);
  });

  it("6. browser closed after payment → webhook alone settles it; reconciler also works", async () => {
    // via webhook
    const r1 = await upiOrder();
    const p1 = rzp.customerPays(r1.checkout.providerOrderId, "captured");
    const hook = rzp.webhook("payment.captured", p1.payment);
    await razorpayService.handleWebhook("RAZORPAY", hook.body, hook.signature, hook.eventId);
    expect((await payment(r1.paymentId)).status).toBe("PAID");
    expect(await kotCount(r1.orderId)).toBe(1);
    // via reconciler (no webhook at all)
    const r2 = await upiOrder();
    rzp.customerPays(r2.checkout.providerOrderId, "captured");
    const rec = await razorpayService.reconcile(r2.paymentId);
    expect(rec.status).toBe("PAID");
    expect(await kotCount(r2.orderId)).toBe(1);
  });

  it("7. incorrect payment signature is rejected and nothing is marked paid", async () => {
    const r = await upiOrder();
    const { payment: gp } = rzp.customerPays(r.checkout.providerOrderId, "captured");
    await expect(
      razorpayService.verifyCheckout(w.alice, { paymentId: r.paymentId, providerOrderId: gp.order_id, providerPaymentId: gp.id, signature: "deadbeef".repeat(8) }),
    ).rejects.toMatchObject({ code: "SIGNATURE_INVALID" });
    expect((await payment(r.paymentId)).status).toBe("PENDING");
    expect(await kotCount(r.orderId)).toBe(0);
    // forged webhook also rejected
    const hook = rzp.webhook("payment.captured", gp);
    await expect(razorpayService.handleWebhook("RAZORPAY", hook.body, "0".repeat(64), hook.eventId)).rejects.toMatchObject({ code: "SIGNATURE_INVALID" });
    expect((await payment(r.paymentId)).status).toBe("PENDING");
  });

  it("8. amount mismatch → FAILED, flagged in audit, no KOT", async () => {
    const r = await upiOrder();
    const { payment: gp, signature } = rzp.customerPays(r.checkout.providerOrderId, "captured", 100); // ₹1 instead of ₹105
    const res = await razorpayService.verifyCheckout(w.alice, { paymentId: r.paymentId, providerOrderId: gp.order_id, providerPaymentId: gp.id, signature });
    expect(res.status).toBe("FAILED");
    expect(await kotCount(r.orderId)).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: r.paymentId, action: "UPI_AMOUNT_MISMATCH" } })).toBe(1);
  });
});

describe("B. Wallet", () => {
  it("9. successful wallet top-up credits only after verified capture", async () => {
    const t = await razorpayService.createTopup(w.alice, { amountPaise: 50000, idempotencyKey: key() });
    expect(await walletBalance(w.alice.id)).toBe(0);
    const { payment: gp, signature } = rzp.customerPays(t.checkout!.providerOrderId, "captured");
    await razorpayService.verifyCheckout(w.alice, { paymentId: t.paymentId, providerOrderId: gp.order_id, providerPaymentId: gp.id, signature });
    // duplicate webhook must not double-credit
    const hook = rzp.webhook("payment.captured", gp);
    await razorpayService.handleWebhook("RAZORPAY", hook.body, hook.signature, hook.eventId);
    expect(await walletBalance(w.alice.id)).toBe(50000);
    expect(await ledgerSum(w.alice.id)).toBe(50000);
  });

  it("10. failed wallet top-up credits nothing", async () => {
    const t = await razorpayService.createTopup(w.alice, { amountPaise: 50000, idempotencyKey: key() });
    const { payment: gp, signature } = rzp.customerPays(t.checkout!.providerOrderId, "failed");
    const r = await razorpayService.verifyCheckout(w.alice, { paymentId: t.paymentId, providerOrderId: gp.order_id, providerPaymentId: gp.id, signature });
    expect(r.status).toBe("FAILED");
    expect(await walletBalance(w.alice.id)).toBe(0);
    expect(await prisma.walletLedger.count({ where: { paymentId: t.paymentId } })).toBe(0);
  });

  it("11. successful wallet deduction is atomic with the order", async () => {
    await fundWallet(w.alice.id, 30000);
    const r = await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(2), method: "WALLET", idempotencyKey: key() });
    expect(r.status).toBe("PAID");
    expect(await walletBalance(w.alice.id)).toBe(30000 - 21000);
    expect(await ledgerSum(w.alice.id)).toBe(9000);
    expect(await kotCount(r.orderId)).toBe(1);
  });

  it("12. insufficient wallet balance → rejected, no debit, no order KOT", async () => {
    await fundWallet(w.alice.id, 5000);
    await expect(placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "WALLET", idempotencyKey: key() })).rejects.toMatchObject({ code: "INSUFFICIENT_BALANCE" });
    expect(await walletBalance(w.alice.id)).toBe(5000);
    expect(await prisma.kot.count({ where: { order: { customerId: w.alice.id } } })).toBe(0);
  });

  it("13. two concurrent wallet payments cannot overspend", async () => {
    await fundWallet(w.alice.id, 15000); // enough for ONE ₹105 order
    const results = await Promise.allSettled([1, 2, 3].map(() => placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "WALLET", idempotencyKey: key() })));
    const ok = results.filter((r) => r.status === "fulfilled");
    expect(ok).toHaveLength(1);
    expect(await walletBalance(w.alice.id)).toBe(4500);
    expect(await ledgerSum(w.alice.id)).toBe(4500);
    expect(await prisma.kot.count({ where: { order: { customerId: w.alice.id } } })).toBe(1);
  });

  it("14. duplicate wallet request (same idempotency key) charges once", async () => {
    await fundWallet(w.alice.id, 50000);
    const k = key();
    const [a, b] = await Promise.all([
      placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "WALLET", idempotencyKey: k }),
      placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "WALLET", idempotencyKey: k }),
    ]);
    const c = await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "WALLET", idempotencyKey: k });
    expect(new Set([a.orderId, b.orderId, c.orderId]).size).toBe(1);
    expect(await walletBalance(w.alice.id)).toBe(50000 - 10500);
    expect(await prisma.walletLedger.count({ where: { wallet: { userId: w.alice.id }, direction: "DEBIT" } })).toBe(1);
  });

  it("15. wallet refund creates a reversal ledger entry", async () => {
    await fundWallet(w.alice.id, 20000);
    const r = await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "WALLET", idempotencyKey: key() });
    const rf = await refundPayment(r.paymentId, w.owner, { reason: "Wrong item", idempotencyKey: key() });
    expect(rf.paymentStatus).toBe("REFUNDED");
    expect(await walletBalance(w.alice.id)).toBe(20000);
    const entries = await prisma.walletLedger.findMany({ where: { paymentId: r.paymentId }, orderBy: { createdAt: "asc" } });
    expect(entries.map((e) => `${e.direction}:${e.reason}`)).toEqual(["DEBIT:ORDER_PAYMENT", "CREDIT:REFUND"]);
    // refunding twice does nothing
    await refundPayment(r.paymentId, w.owner, { reason: "Wrong item", idempotencyKey: key() });
    expect(await walletBalance(w.alice.id)).toBe(20000);
  });
});

describe("C. Cash/Card at counter", () => {
  async function counterOrder() {
    const r = await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "COUNTER", idempotencyKey: key() });
    expect(r.next).toBe("PAY_AT_COUNTER");
    expect(await kotCount(r.orderId)).toBe(0); // no KOT before approval
    return r;
  }

  it("16. cashier approval records cashier + mode, then sends KOT", async () => {
    const r = await counterOrder();
    await counterService.approve(r.paymentId, w.cashier, { mode: "CARD", cardReference: "XX4242" });
    const p = await payment(r.paymentId);
    expect(p.status).toBe("PAID");
    expect(p.counterMode).toBe("CARD");
    expect(p.cardReference).toBe("XX4242");
    expect(p.decidedById).toBe(w.cashier.id);
    expect(p.decidedAt).not.toBeNull();
    expect(await kotCount(r.orderId)).toBe(1);
    expect(await prisma.auditLog.count({ where: { entityId: r.paymentId, action: "COUNTER_PAYMENT_APPROVED", actorId: w.cashier.id } })).toBe(1);
  });

  it("17. cashier rejection requires a reason, cancels order, notifies customer", async () => {
    const r = await counterOrder();
    await expect(counterService.reject(r.paymentId, w.cashier, { reason: "" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await counterService.reject(r.paymentId, w.cashier, { reason: "Customer left" });
    expect((await payment(r.paymentId)).status).toBe("REJECTED");
    expect((await payment(r.paymentId)).rejectionReason).toBe("Customer left");
    expect((await order(r.orderId)).status).toBe("CANCELLED");
    expect(await kotCount(r.orderId)).toBe(0);
    expect(await prisma.notification.count({ where: { userId: w.alice.id, type: "PAYMENT_REJECTED" } })).toBe(1);
  });

  it("18. unauthorized roles cannot approve (customer, kitchen)", async () => {
    const r = await counterOrder();
    await expect(counterService.approve(r.paymentId, w.alice, { mode: "CASH" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(counterService.approve(r.paymentId, w.kitchen, { mode: "CASH" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await payment(r.paymentId)).status).toBe("PENDING");
  });

  it("19. duplicate / concurrent cashier approval succeeds once", async () => {
    const r = await counterOrder();
    const res = await Promise.allSettled([
      counterService.approve(r.paymentId, w.cashier, { mode: "CASH" }),
      counterService.approve(r.paymentId, w.owner, { mode: "CASH" }),
      counterService.approve(r.paymentId, w.cashier, { mode: "CASH" }),
    ]);
    expect(res.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await kotCount(r.orderId)).toBe(1);
    expect(await prisma.paymentStatusHistory.count({ where: { paymentId: r.paymentId, toStatus: "PAID" } })).toBe(1);
  });
});

describe("D. Udhaar", () => {
  it("20. authorized Udhaar purchase creates CHARGE and KOT", async () => {
    await enableCredit(w.alice.id, 50000);
    const r = await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(2), method: "UDHAAR", idempotencyKey: key() });
    expect(r.status).toBe("AUTHORIZED");
    const c = await prisma.customerCredit.findUniqueOrThrow({ where: { userId: w.alice.id }, include: { entries: true } });
    expect(c.outstandingPaise).toBe(21000);
    expect(c.entries.map((e) => e.type)).toEqual(["CHARGE"]);
    expect(await kotCount(r.orderId)).toBe(1);
  });

  it("21. unauthorized Udhaar attempt is refused; customers cannot self-authorize", async () => {
    await expect(placeOrder(w.bob, { tableId: w.table.id, items: w.cart(1), method: "UDHAAR", idempotencyKey: key() })).rejects.toMatchObject({ code: "UDHAAR_NOT_AUTHORIZED" });
    await expect(udhaarService.updateSettings(w.bob.id, w.bob, { isEnabled: true, limitPaise: 100000 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(udhaarService.updateSettings(w.bob.id, w.cashier, { isEnabled: true, limitPaise: 100000 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Even bypassing the pre-check, the service itself refuses:
    const o = await prisma.order.create({ data: { cafeId: w.cafe.id, tableId: w.table.id, customerId: w.bob.id, paymentMethod: "UDHAAR", subtotalPaise: 10000, taxPaise: 500, totalPaise: 10500, idempotencyKey: key() } });
    const p = await prisma.payment.create({ data: { txnRef: `T-${key()}`, purpose: "ORDER", orderId: o.id, customerId: w.bob.id, method: "UDHAAR", amountPaise: 10500, idempotencyKey: key() } });
    await expect(udhaarService.initiate(p.id, w.bob)).rejects.toMatchObject({ code: "UDHAAR_NOT_AUTHORIZED" });
    expect(await kotCount(o.id)).toBe(0);
  });

  it("22. credit limit exceeded is refused", async () => {
    await enableCredit(w.alice.id, 15000);
    await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "UDHAAR", idempotencyKey: key() });
    await expect(placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "UDHAAR", idempotencyKey: key() })).rejects.toMatchObject({ code: "CREDIT_LIMIT_EXCEEDED" });
    expect((await prisma.customerCredit.findUniqueOrThrow({ where: { userId: w.alice.id } })).outstandingPaise).toBe(10500);
  });

  it("23. concurrent Udhaar transactions never exceed the limit", async () => {
    await enableCredit(w.alice.id, 25000); // room for two ₹105 orders, not three
    const res = await Promise.allSettled([1, 2, 3, 4].map(() => placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "UDHAAR", idempotencyKey: key() })));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    const c = await prisma.customerCredit.findUniqueOrThrow({ where: { userId: w.alice.id }, include: { entries: true } });
    expect(c.outstandingPaise).toBe(21000);
    expect(c.outstandingPaise).toBeLessThanOrEqual(c.limitPaise);
    expect(c.entries.reduce((s, e) => s + e.amountPaise, 0)).toBe(21000);
  });

  it("24. partial repayment reduces outstanding", async () => {
    await enableCredit(w.alice.id, 50000);
    await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(2), method: "UDHAAR", idempotencyKey: key() });
    const k = key();
    await udhaarService.recordRepayment(w.alice.id, w.cashier, { amountPaise: 6000, mode: "CASH", idempotencyKey: k });
    await udhaarService.recordRepayment(w.alice.id, w.cashier, { amountPaise: 6000, mode: "CASH", idempotencyKey: k }); // duplicate submit
    expect((await prisma.customerCredit.findUniqueOrThrow({ where: { userId: w.alice.id } })).outstandingPaise).toBe(15000);
    await expect(udhaarService.recordRepayment(w.alice.id, w.cashier, { amountPaise: 99999, mode: "CASH", idempotencyKey: key() })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("25. full repayment settles to zero (wallet mode debits wallet atomically)", async () => {
    await enableCredit(w.alice.id, 50000);
    await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "UDHAAR", idempotencyKey: key() });
    await fundWallet(w.alice.id, 20000);
    await udhaarService.recordRepayment(w.alice.id, w.alice, { amountPaise: 10500, mode: "WALLET", idempotencyKey: key() });
    expect((await prisma.customerCredit.findUniqueOrThrow({ where: { userId: w.alice.id } })).outstandingPaise).toBe(0);
    expect(await walletBalance(w.alice.id)).toBe(9500);
    // a customer cannot record a cash repayment for themselves
    await expect(udhaarService.recordRepayment(w.alice.id, w.alice, { amountPaise: 100, mode: "CASH", idempotencyKey: key() })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("26. revoking permission keeps the outstanding debt and history", async () => {
    await enableCredit(w.alice.id, 50000);
    await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "UDHAAR", idempotencyKey: key() });
    await udhaarService.updateSettings(w.alice.id, w.owner, { isEnabled: false, limitPaise: 50000 });
    const c = await prisma.customerCredit.findUniqueOrThrow({ where: { userId: w.alice.id }, include: { entries: true } });
    expect(c.isEnabled).toBe(false);
    expect(c.outstandingPaise).toBe(10500);
    expect(c.entries).toHaveLength(1);
    expect(c.authorizedById).toBe(w.owner.id);
    await expect(placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "UDHAAR", idempotencyKey: key() })).rejects.toMatchObject({ code: "UDHAAR_NOT_AUTHORIZED" });
    // repayments still allowed after revocation
    await udhaarService.recordRepayment(w.alice.id, w.owner, { amountPaise: 10500, mode: "UPI", reference: "UTR123", idempotencyKey: key() });
    expect((await prisma.customerCredit.findUniqueOrThrow({ where: { userId: w.alice.id } })).outstandingPaise).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: c.id, action: "UDHAAR_REVOKED" } })).toBe(1);
  });
});

describe("E. Cancellation, refunds and reconciliation", () => {
  it("27. cancelled order with payment pending can never be approved or KOT'd", async () => {
    const r = await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "COUNTER", idempotencyKey: key() });
    await cancelOrder(r.orderId, w.alice, "Changed my mind");
    expect((await order(r.orderId)).status).toBe("CANCELLED");
    expect((await payment(r.paymentId)).status).toBe("FAILED");
    await expect(counterService.approve(r.paymentId, w.cashier, { mode: "CASH" })).rejects.toMatchObject({ code: "NOT_PENDING" });
    expect(await kotCount(r.orderId)).toBe(0);

    // UPI: customer cancels, but money is captured later → automatic refund, still no KOT
    const u = await upiOrder();
    await cancelOrder(u.orderId, w.alice, "Too slow");
    const { payment: gp } = rzp.customerPays(u.checkout.providerOrderId, "captured");
    const hook = rzp.webhook("payment.captured", gp);
    await razorpayService.handleWebhook("RAZORPAY", hook.body, hook.signature, hook.eventId);
    expect((await payment(u.paymentId)).status).toBe("REFUNDED");
    expect(rzp.payments.get(gp.id)!.status).toBe("refunded");
    expect(await kotCount(u.orderId)).toBe(0);
  });

  it("28. refund + ledger reconciliation across all methods", async () => {
    await fundWallet(w.alice.id, 100000);
    await enableCredit(w.alice.id, 100000);
    // UPI
    const u = await upiOrder();
    const cap = rzp.customerPays(u.checkout.providerOrderId, "captured");
    await razorpayService.verifyCheckout(w.alice, { paymentId: u.paymentId, providerOrderId: cap.payment.order_id, providerPaymentId: cap.payment.id, signature: cap.signature });
    const ru = await refundPayment(u.paymentId, w.owner, { reason: "Kitchen out of milk", idempotencyKey: key() });
    expect(ru.paymentStatus).toBe("REFUNDED");
    // Counter
    const c = await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "COUNTER", idempotencyKey: key() });
    await counterService.approve(c.paymentId, w.cashier, { mode: "CASH" });
    await refundPayment(c.paymentId, w.owner, { reason: "Overcharged", idempotencyKey: key() });
    // Udhaar (partially repaid first → excess goes to wallet)
    const d = await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(2), method: "UDHAAR", idempotencyKey: key() });
    await udhaarService.recordRepayment(w.alice.id, w.cashier, { amountPaise: 15000, mode: "CASH", idempotencyKey: key() });
    const before = await walletBalance(w.alice.id);
    await refundPayment(d.paymentId, w.owner, { reason: "Order never served", idempotencyKey: key() });
    const credit = await prisma.customerCredit.findUniqueOrThrow({ where: { userId: w.alice.id }, include: { entries: true } });
    expect(credit.outstandingPaise).toBe(0);
    expect(await walletBalance(w.alice.id)).toBe(before + 15000);
    // Non-owner cannot refund
    const x = await placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "WALLET", idempotencyKey: key() });
    await expect(refundPayment(x.paymentId, w.cashier, { reason: "nope", idempotencyKey: key() })).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Reconciliation invariants
    expect(await walletBalance(w.alice.id)).toBe(await ledgerSum(w.alice.id));
    const net = credit.entries.reduce((s, e) => s + (e.type === "CHARGE" ? e.amountPaise : -e.amountPaise), 0);
    expect(net).toBe(credit.outstandingPaise);
    const refunds = await prisma.refund.findMany({ where: { payment: { customerId: w.alice.id } } });
    expect(refunds.every((r) => r.status === "PROCESSED")).toBe(true);
    expect(refunds).toHaveLength(3);
    // Ledgers are immutable at the DB level
    await expect(prisma.$executeRawUnsafe(`UPDATE "WalletLedger" SET "amountPaise" = 1`)).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "CreditLedger"`)).rejects.toThrow(/append-only/);
    // Negative balances impossible even with raw SQL
    await expect(prisma.$executeRawUnsafe(`UPDATE "Wallet" SET "balancePaise" = -1`)).rejects.toThrow(/wallet_balance_nonneg/);
  });

  it("network failure while creating a gateway order leaves the order unpaid and retryable", async () => {
    rzp.down = true;
    await expect(placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "UPI", idempotencyKey: key() })).rejects.toMatchObject({ code: "GATEWAY_UNAVAILABLE" });
    const o = await prisma.order.findFirstOrThrow({ where: { customerId: w.alice.id }, include: { payment: true } });
    expect(o.payment!.status).toBe("INITIATED");
    expect(await kotCount(o.id)).toBe(0);
  });
});
