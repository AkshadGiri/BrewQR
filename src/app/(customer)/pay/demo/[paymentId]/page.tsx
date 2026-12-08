"use client";
import * as React from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ShieldAlert, CheckCircle2, XCircle, Hourglass, ChevronDown, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { formatINR } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";

type P = { id: string; txnRef: string; amountPaise: number; status: string; purpose: string; orderId: string | null; orderNumber?: number; providerOrderId: string };
type Scenario = "success" | "failure" | "pending" | "closed_browser" | "delayed_webhook" | "bad_signature" | "amount_mismatch";

const ADVANCED: { id: Scenario; label: string; desc: string }[] = [
  { id: "closed_browser", label: "Pay, then close the browser", desc: "Money is captured but the app never hears back. The signed webhook alone must settle the order." },
  { id: "delayed_webhook", label: "Pay with a delayed webhook", desc: "The callback arrives first; the webhook lands 6 s later and must be a harmless no-op." },
  { id: "bad_signature", label: "Return a tampered signature", desc: "Simulates a forged success redirect. The server must refuse it." },
  { id: "amount_mismatch", label: "Gateway reports a wrong amount", desc: "The server must not mark the order paid when amounts differ." },
];

export default function DemoGatewayPage() {
  return (
    <React.Suspense fallback={<div className="flex min-h-dvh items-center justify-center"><Spinner /></div>}>
      <DemoGateway />
    </React.Suspense>
  );
}

function DemoGateway() {
  const { paymentId } = useParams<{ paymentId: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const [p, setP] = React.useState<P | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<Scenario | null>(null);
  const [app, setApp] = React.useState("Any UPI app");
  const returnTo = sp.get("returnTo") || "/profile";

  React.useEffect(() => {
    api<{ payment: P }>(`/api/demo-gateway/${paymentId}`).then((r) => setP(r.payment)).catch((e) => setErr(e.message));
  }, [paymentId]);

  async function run(s: Scenario) {
    setBusy(s);
    try {
      const r = await api<{ returnToApp: boolean; message?: string; callback?: Record<string, string> }>(`/api/demo-gateway/${paymentId}`, { body: { scenario: s } });
      if (!r.returnToApp) {
        toast.message(r.message ?? "Browser closed");
        setTimeout(() => router.replace(returnTo), 1500);
        return;
      }
      // Exactly what Razorpay's handler would do: send the callback to OUR server for verification.
      try {
        const v = await api<{ status: string }>(`/api/payments/${paymentId}/verify`, { body: r.callback });
        if (v.status === "PAID") toast.success("Server verified the payment ✔");
        else if (v.status === "FAILED") toast.error("Payment failed — server verdict");
        else toast.message(`Server verdict: ${v.status}`);
      } catch (e) {
        toast.error(`Server rejected the callback: ${(e as Error).message}`);
      }
      router.replace(returnTo);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(null);
    }
  }

  if (err) return <div className="p-10 text-center text-sm text-berry">{err}</div>;
  if (!p) return <div className="flex min-h-dvh items-center justify-center"><Spinner /></div>;

  return (
    <div className="min-h-dvh bg-[#1f2430] px-4 py-6 text-white">
      <div className="mx-auto max-w-md">
        <div className="flex items-center gap-2 rounded-2xl border-2 border-dashed border-saffron bg-saffron/15 px-4 py-3 text-sm text-[#ffd98a]">
          <ShieldAlert className="h-5 w-5 shrink-0" />
          <span><b>DEMO PAYMENT GATEWAY.</b> No real money moves. Add Razorpay test keys to use real Razorpay Checkout.</span>
        </div>

        <div className="mt-5 overflow-hidden rounded-3xl bg-surface text-ink shadow-lift">
          <div className="bg-[#2b3245] px-6 py-5 text-white">
            <p className="text-xs uppercase tracking-[0.2em] text-white/60">DEMO merchant checkout</p>
            <p className="mt-1 font-display text-4xl font-semibold tabular-nums">{formatINR(p.amountPaise, { decimals: true })}</p>
            <p className="mt-1 text-xs text-white/60">{p.purpose === "WALLET_TOPUP" ? "Wallet top-up" : `Order #${p.orderNumber}`} · {p.txnRef}</p>
            <p className="font-mono text-[10px] text-white/40">{p.providerOrderId}</p>
          </div>
          {p.status !== "PENDING" ? (
            <div className="p-6 text-center">
              <p className="text-sm">This payment is already <b>{p.status}</b>.</p>
              <Button className="mt-4" onClick={() => router.replace(returnTo)}>Back to app</Button>
            </div>
          ) : (
            <div className="space-y-4 p-5">
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-400">Pay using UPI</p>
                <div className="grid grid-cols-2 gap-2">
                  {["GPay", "PhonePe", "Paytm", "Any UPI app"].map((a) => (
                    <button key={a} onClick={() => setApp(a)} className={cn("flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold", app === a ? "border-ink bg-cream-100" : "border-cream-300")}>
                      <Smartphone className="h-4 w-4" /> {a}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <Button className="w-full" variant="success" size="lg" loading={busy === "success"} disabled={!!busy} onClick={() => run("success")}>
                  <CheckCircle2 className="h-5 w-5" /> Approve in {app}
                </Button>
                <Button className="w-full" variant="danger" size="lg" loading={busy === "failure"} disabled={!!busy} onClick={() => run("failure")}>
                  <XCircle className="h-5 w-5" /> Decline payment
                </Button>
                <Button className="w-full" variant="outline" size="lg" loading={busy === "pending"} disabled={!!busy} onClick={() => run("pending")}>
                  <Hourglass className="h-5 w-5" /> Authorise only (capture pending)
                </Button>
              </div>
              <details className="group rounded-2xl border border-cream-300">
                <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-sm font-semibold">
                  Edge-case scenarios for testing <ChevronDown className="h-4 w-4 transition group-open:rotate-180" />
                </summary>
                <div className="space-y-2 px-3 pb-3">
                  {ADVANCED.map((a) => (
                    <button key={a.id} disabled={!!busy} onClick={() => run(a.id)} className="w-full rounded-xl bg-cream-100 px-3 py-2.5 text-left hover:bg-cream-200 disabled:opacity-50">
                      <p className="text-sm font-semibold">{busy === a.id ? "Running…" : a.label}</p>
                      <p className="text-xs text-ink-400">{a.desc}</p>
                    </button>
                  ))}
                </div>
              </details>
              <button onClick={() => router.replace(returnTo)} className="w-full py-2 text-center text-sm text-ink-400 underline">Cancel and go back</button>
            </div>
          )}
        </div>
        <p className="mt-4 text-center text-xs text-white/40">Every outcome above goes through the same server verification, webhook and reconciliation code as real Razorpay.</p>
      </div>
    </div>
  );
}
