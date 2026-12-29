"use client";
import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Check, ChefHat, Clock, CreditCard, HandCoins, Receipt, RotateCcw, XCircle, BellRing, Utensils } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { useRealtime } from "@/lib/client/socket";
import { cn, fmtDateTime, fmtTime } from "@/lib/utils";
import { formatINR } from "@/lib/money";
import { SubHeader, NotificationsBell } from "@/components/customer/header";
import { startCheckout, type CheckoutPayload } from "@/components/customer/checkout-launcher";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { DemoBadge, PaymentStatusBadge, METHOD_LABEL } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/misc";

type UpiPay = { upiId: string | null; payeeName: string; link: string | null; qr: string | null; amountIncluded: boolean };
type Order = {
  id: string; orderNumber: number; status: string; paymentMethod: string; paymentStatus: string; subtotalPaise: number; taxPaise: number; servicePaise: number; totalPaise: number; notes: string | null; cancelReason: string | null; createdAt: string; confirmedAt: string | null;
  table: { label: string };
  kot: { kotNumber: number; status: string; acceptedAt: string | null; readyAt: string | null; servedAt: string | null } | null;
  items: { id: string; nameSnapshot: string; quantity: number; lineTotalPaise: number; addOnsSnapshot: { name: string }[]; instructions: string | null; prepStatus: string }[];
  payment: { id: string; txnRef: string; status: string; method: string; isDemo: boolean; counterMode: string | null; rejectionReason: string | null; failureReason: string | null; paidAt: string | null; decidedBy: { name: string } | null; history: { toStatus: string; createdAt: string; note: string | null; source: string }[]; refunds: { amountPaise: number; status: string }[] } | null;
};

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = React.useState<{ order: Order; checkout: CheckoutPayload | null; upiPay?: UpiPay | null } | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const prev = React.useRef<string | null>(null);

  const load = React.useCallback(() => api<{ order: Order; checkout: CheckoutPayload | null; upiPay?: UpiPay | null }>(`/api/orders/${id}`).then((d) => { setData(d); setErr(null); }).catch((e) => setErr(e.message)), [id]);
  React.useEffect(() => {
    load();
    const t = setInterval(load, 6000); // fallback if sockets are blocked on the network
    return () => clearInterval(t);
  }, [load]);
  useRealtime({ "order.updated": (p: { orderId: string }) => p.orderId === id && load() }, { joinOrder: id });

  React.useEffect(() => {
    const k = data?.order.kot?.status;
    if (k === "READY" && prev.current && prev.current !== "READY") toast.success("Your order is ready! 🎉");
    prev.current = k ?? null;
  }, [data?.order.kot?.status]);

  if (err) return <><SubHeader title="Order" back="/profile" /><p className="p-10 text-center text-sm text-berry">{err}</p></>;
  if (!data) return <div className="flex min-h-dvh items-center justify-center"><Spinner /></div>;
  const { order, checkout, upiPay } = data;
  const p = order.payment!;

  const steps = [
    { key: "placed", label: "Placed", done: true, at: order.createdAt },
    { key: "paid", label: order.paymentMethod === "UDHAAR" ? "Credit OK" : "Paid", done: ["PAID", "AUTHORIZED", "REFUNDED"].includes(p.status) || !!order.confirmedAt, at: order.confirmedAt },
    { key: "accepted", label: "Accepted", done: !!order.kot?.acceptedAt, at: order.kot?.acceptedAt },
    { key: "preparing", label: "Preparing", done: order.kot ? ["PREPARING", "READY", "SERVED"].includes(order.kot.status) : false, at: order.kot?.acceptedAt },
    { key: "ready", label: "Ready", done: order.kot ? ["READY", "SERVED"].includes(order.kot.status) : false, at: order.kot?.readyAt },
  ];
  const current = steps.findIndex((s) => !s.done);
  const cancelled = order.status === "CANCELLED";
  const served = order.kot?.status === "SERVED";

  const headline = cancelled
    ? { icon: <XCircle className="h-7 w-7" />, title: "Order cancelled", sub: order.cancelReason ?? "", tone: "bg-berry text-white" }
    : served
      ? { icon: <Utensils className="h-7 w-7" />, title: "Served. Enjoy!", sub: "Thanks for ordering with us.", tone: "bg-sage text-white" }
      : order.kot?.status === "READY"
        ? { icon: <BellRing className="h-7 w-7" />, title: "Ready!", sub: "Your food is on its way to your table.", tone: "bg-sage text-white" }
        : order.kot
          ? { icon: <ChefHat className="h-7 w-7" />, title: order.kot.status === "NEW" ? "Sent to kitchen" : "Being prepared", sub: `KOT #${order.kot.kotNumber}`, tone: "bg-ink text-cream-50" }
          : p.method === "COUNTER" && p.status === "PENDING"
            ? { icon: <HandCoins className="h-7 w-7" />, title: p.counterMode === "UPI" ? "Scan & pay by UPI" : "Pay at the counter", sub: p.counterMode === "UPI" ? `${formatINR(order.totalPaise, { decimals: true })} · the cashier confirms it` : `Show order #${order.orderNumber} · ${formatINR(order.totalPaise, { decimals: true })}`, tone: "bg-saffron text-white" }
            : p.status === "FAILED"
              ? { icon: <XCircle className="h-7 w-7" />, title: "Payment failed", sub: p.failureReason ?? "You can retry", tone: "bg-berry text-white" }
              : { icon: <CreditCard className="h-7 w-7" />, title: "Waiting for payment", sub: "We'll confirm as soon as the bank does.", tone: "bg-clay text-white" };

  async function payNow(c: CheckoutPayload | null | undefined) {
    if (!c) return;
    await startCheckout(c, {
      returnTo: `/orders/${order.id}`,
      onVerified: () => load(),
      onDismiss: () => load(),
      onError: (m) => {
        toast.error(m);
        load();
      },
    });
  }

  async function retry() {
    setBusy(true);
    try {
      const r = await api<{ checkout?: CheckoutPayload }>(`/api/payments/${p.id}/retry`, { body: {} });
      await payNow(r.checkout);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      load();
    }
  }

  return (
    <div className="pb-16">
      <SubHeader title={`Order #${order.orderNumber}`} back="/menu" right={<NotificationsBell />} />
      <div className="mx-auto max-w-xl space-y-4 px-4 pt-4">
        <section className={cn("relative overflow-hidden rounded-3xl p-5 shadow-card", headline.tone)}>
          <div className="flex items-center gap-4">
            <div className={cn("flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15", !cancelled && !served && "animate-pulse2")}>{headline.icon}</div>
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-semibold leading-tight">{headline.title}</h2>
              <p className="truncate text-sm opacity-85">{headline.sub}</p>
            </div>
          </div>
          <p className="mt-3 text-xs opacity-75">Table {order.table.label.replace("T", "")} · placed {fmtTime(order.createdAt)}</p>
        </section>

        {!cancelled && (
          <section className="rounded-3xl border border-cream-200 bg-surface p-5 shadow-card">
            <ol className="relative flex justify-between">
              <div className="absolute left-3 right-3 top-3 h-0.5 bg-cream-200" aria-hidden />
              <div className="absolute left-3 top-3 h-0.5 bg-sage transition-all duration-700" style={{ width: `calc(${(Math.max(0, current === -1 ? steps.length - 1 : current - 1) / (steps.length - 1)) * 100}% - 0.75rem)` }} aria-hidden />
              {steps.map((s, i) => (
                <li key={s.key} className="relative z-10 flex w-14 flex-col items-center text-center">
                  <span className={cn("flex h-6 w-6 items-center justify-center rounded-full border-2 bg-surface", s.done ? "border-sage bg-sage text-white" : i === current ? "border-clay" : "border-cream-300")}>
                    {s.done ? <Check className="h-3.5 w-3.5" /> : i === current ? <span className="h-2 w-2 animate-pulse rounded-full bg-clay" /> : null}
                  </span>
                  <span className={cn("mt-1.5 text-[11px] font-semibold", s.done ? "text-ink" : "text-ink-300")}>{s.label}</span>
                  {s.done && s.at && <span className="text-[10px] text-ink-300">{fmtTime(s.at)}</span>}
                </li>
              ))}
            </ol>
          </section>
        )}

        {/* Payment card */}
        <section className="rounded-3xl border border-cream-200 bg-surface p-5 shadow-card">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-[0.15em] text-ink-400">Payment</h3>
            <div className="flex items-center gap-1.5">{p.isDemo && <DemoBadge />}<PaymentStatusBadge status={p.status} /></div>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-sm text-ink-500">{METHOD_LABEL[p.method]}{p.counterMode ? ` · ${p.counterMode}` : ""}</span>
            <span className="font-display text-2xl font-semibold tabular-nums">{formatINR(order.totalPaise, { decimals: true })}</span>
          </div>
          <p className="mt-1 font-mono text-[11px] text-ink-300">{p.txnRef}</p>
          {p.decidedBy && p.status === "PAID" && <p className="mt-2 text-xs text-ink-400">Approved by {p.decidedBy.name}</p>}
          {p.status === "REJECTED" && <p className="mt-3 rounded-xl bg-berry-50 px-3 py-2 text-sm text-berry">Rejected: {p.rejectionReason}</p>}
          {p.refunds.length > 0 && <p className="mt-3 rounded-xl bg-cream-100 px-3 py-2 text-sm">Refund {p.refunds[0].status.toLowerCase()}: {formatINR(p.refunds[0].amountPaise)}</p>}

          {order.status === "PENDING_PAYMENT" && (
            <div className="mt-4 space-y-2">
              {p.method === "UPI" && p.status === "PENDING" && checkout && (
                <Button className="w-full" variant="accent" size="lg" onClick={() => payNow(checkout)}>Complete payment · {formatINR(order.totalPaise)}</Button>
              )}
              {p.method === "UPI" && p.status === "AUTHORIZED" && <p className="flex items-center gap-2 text-sm text-ink-500"><Clock className="h-4 w-4" /> Bank authorised the payment — capturing…</p>}
              {p.method === "UPI" && p.status === "FAILED" && (
                <Button className="w-full" variant="accent" size="lg" loading={busy} onClick={retry}><RotateCcw className="h-4 w-4" /> Retry UPI payment</Button>
              )}
              {p.method === "COUNTER" && p.counterMode === "UPI" && upiPay && <UpiQrCard pay={upiPay} order={order} />}
              {p.method === "COUNTER" && !(p.counterMode === "UPI" && upiPay) && (
                <div className="rounded-2xl border-2 border-dashed border-saffron bg-saffron-50 p-4 text-center">
                  <p className="text-xs font-bold uppercase tracking-wide text-saffron-700">Show this at the counter</p>
                  <p className="mt-1 font-display text-4xl font-semibold">#{order.orderNumber}</p>
                  <p className="text-sm text-ink-500">Table {order.table.label.replace("T", "")} · {formatINR(order.totalPaise, { decimals: true })}</p>
                  <p className="mt-2 text-xs text-ink-400">The kitchen starts as soon as the cashier approves.</p>
                </div>
              )}
              <Button variant="ghost" className="w-full text-berry" onClick={() => setCancelOpen(true)}>Cancel order</Button>
            </div>
          )}
        </section>

        {/* Items */}
        <section className="rounded-3xl border border-cream-200 bg-surface p-5 shadow-card">
          <h3 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.15em] text-ink-400"><Receipt className="h-4 w-4" /> Items</h3>
          <ul className="divide-y divide-cream-200">
            {order.items.map((i) => (
              <li key={i.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold"><span className="tabular-nums text-ink-400">{i.quantity}×</span> {i.nameSnapshot}</p>
                  {(i.addOnsSnapshot.length > 0 || i.instructions) && <p className="text-xs text-ink-400">{[...i.addOnsSnapshot.map((a) => a.name), i.instructions && `“${i.instructions}”`].filter(Boolean).join(" · ")}</p>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-sm tabular-nums">{formatINR(i.lineTotalPaise)}</span>
                  {order.kot && !cancelled && <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold uppercase", i.prepStatus === "READY" ? "bg-sage-50 text-sage-700" : i.prepStatus === "PREPARING" ? "bg-saffron-50 text-saffron-700" : "bg-cream-200 text-ink-400")}>{i.prepStatus.toLowerCase()}</span>}
                </div>
              </li>
            ))}
          </ul>
          {order.notes && <p className="mt-2 rounded-xl bg-cream-100 px-3 py-2 text-xs text-ink-500">Note: {order.notes}</p>}
          <dl className="mt-3 space-y-1 border-t border-dashed border-cream-300 pt-3 text-sm text-ink-500">
            <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{formatINR(order.subtotalPaise, { decimals: true })}</dd></div>
            <div className="flex justify-between"><dt>GST</dt><dd className="tabular-nums">{formatINR(order.taxPaise, { decimals: true })}</dd></div>
            <div className="flex justify-between font-bold text-ink"><dt>Total</dt><dd className="tabular-nums">{formatINR(order.totalPaise, { decimals: true })}</dd></div>
          </dl>
        </section>

        <details className="rounded-3xl border border-cream-200 bg-surface p-5 text-sm shadow-card">
          <summary className="cursor-pointer text-xs font-bold uppercase tracking-[0.15em] text-ink-400">Payment timeline</summary>
          <ol className="mt-3 space-y-2">
            {p.history.map((h, i) => (
              <li key={i} className="flex gap-3">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-clay" />
                <div>
                  <p className="font-semibold">{h.toStatus} <span className="font-normal text-ink-300">· {h.source.toLowerCase().replace("_", " ")}</span></p>
                  <p className="text-xs text-ink-400">{fmtDateTime(h.createdAt)}{h.note ? ` — ${h.note}` : ""}</p>
                </div>
              </li>
            ))}
          </ol>
        </details>

        <div className="flex gap-2">
          <Link href="/menu" className="flex-1"><Button variant="outline" className="w-full">Order more</Button></Link>
          <Link href="/profile" className="flex-1"><Button variant="outline" className="w-full">My orders</Button></Link>
        </div>
      </div>
      <CancelDialog open={cancelOpen} onClose={() => setCancelOpen(false)} orderId={order.id} onDone={() => { setCancelOpen(false); load(); router.refresh(); }} />
    </div>
  );
}

function CancelDialog({ open, onClose, orderId, onDone }: { open: boolean; onClose: () => void; orderId: string; onDone: () => void }) {
  const [reason, setReason] = React.useState("Changed my mind");
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open={open} onClose={onClose} title="Cancel this order?">
      <div className="space-y-4 p-5">
        <p className="text-sm text-ink-500">Unpaid orders can be cancelled. If money was already debited by your bank, it will be refunded automatically.</p>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" />
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onClose}>Keep order</Button>
          <Button
            variant="danger"
            className="flex-1"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api(`/api/orders/${orderId}/cancel`, { body: { reason } });
                toast.success("Order cancelled");
                onDone();
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Cancel order
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function UpiQrCard({ pay, order }: { pay: UpiPay; order: Order }) {
  const amount = formatINR(order.totalPaise, { decimals: true });
  return (
    <div className="rounded-2xl border-2 border-clay/40 bg-clay-50 p-4 text-center">
      <p className="text-xs font-bold uppercase tracking-wide text-clay-700">Scan and pay with any UPI app</p>
      <p className="mt-1 font-display text-3xl font-semibold tabular-nums">{amount}</p>
      <p className="text-sm text-ink-500">to {pay.payeeName}</p>
      {pay.qr && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={pay.qr} alt={`UPI QR code for ${pay.payeeName}`} className="mx-auto mt-3 aspect-square w-56 max-w-full rounded-xl bg-white object-contain p-2" />
      )}
      {!pay.amountIncluded && <p className="mt-2 text-xs font-semibold text-saffron-700">Enter the amount {amount} in your UPI app.</p>}
      {pay.upiId && (
        <button
          type="button"
          onClick={() => navigator.clipboard?.writeText(pay.upiId!).then(() => toast.success("UPI ID copied"), () => {})}
          className="mt-2 font-mono text-sm font-semibold text-ink-500 underline decoration-dotted"
          title="Copy UPI ID"
        >
          {pay.upiId}
        </button>
      )}
      {pay.link && (
        <a href={pay.link} className="mt-3 flex h-12 w-full items-center justify-center rounded-xl bg-clay text-[15px] font-bold text-white hover:bg-clay-600">
          Open UPI app
        </a>
      )}
      <p className="mt-3 text-xs text-ink-400">
        Order #{order.orderNumber}. After paying, show the payment screen to the cashier if asked. The kitchen starts as soon as the cashier confirms your payment.
      </p>
    </div>
  );
}
