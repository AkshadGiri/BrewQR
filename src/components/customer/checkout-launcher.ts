"use client";
import { api } from "@/lib/client/api";

export type CheckoutPayload = {
  provider: "RAZORPAY" | "MOCK";
  isDemo: boolean;
  keyId: string;
  providerOrderId: string;
  amountPaise: number;
  currency: string;
  paymentId: string;
  txnRef: string;
  name: string;
  description: string;
  prefill: { name?: string; email?: string; contact?: string };
};

type RzpResponse = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (ev: string, cb: (r: unknown) => void) => void };
  }
}

function loadScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load Razorpay Checkout. Check your internet connection."));
    document.body.appendChild(s);
  });
}

/**
 * Opens the payment UI. Razorpay → official Standard Checkout (test or live keys).
 * MOCK → our clearly-labelled DEMO gateway page. Either way the outcome is decided by
 * the server's verification endpoint, never by this function.
 */
export async function startCheckout(c: CheckoutPayload, opts: { returnTo: string; onVerified: (status: string) => void; onDismiss: () => void; onError: (msg: string) => void }) {
  if (c.provider === "MOCK") {
    window.location.href = `/pay/demo/${c.paymentId}?returnTo=${encodeURIComponent(opts.returnTo)}`;
    return;
  }
  await loadScript();
  const rzp = new window.Razorpay!({
    key: c.keyId,
    amount: c.amountPaise,
    currency: c.currency,
    name: c.name,
    description: c.description,
    order_id: c.providerOrderId,
    prefill: c.prefill,
    notes: { txnRef: c.txnRef },
    theme: { color: "#B5542D" },
    config: { display: { preferences: { show_default_blocks: true } } },
    handler: async (resp: RzpResponse) => {
      try {
        const r = await api<{ status: string }>(`/api/payments/${c.paymentId}/verify`, { body: resp });
        opts.onVerified(r.status);
      } catch (e) {
        opts.onError((e as Error).message);
      }
    },
    modal: { ondismiss: () => opts.onDismiss(), confirm_close: true },
  });
  rzp.on("payment.failed", () => {
    /* Razorpay shows its own retry UI; the server learns the failure via webhook/reconcile. */
  });
  rzp.open();
}
