"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Wallet, Smartphone, QrCode, Banknote, NotebookPen, Minus, Plus, Lock, ShieldCheck, ChevronRight, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError, newIdempotencyKey } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { formatINR } from "@/lib/money";
import { useCart } from "@/components/customer/cart";
import { SubHeader } from "@/components/customer/header";
import { startCheckout, type CheckoutPayload } from "@/components/customer/checkout-launcher";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { DemoBadge } from "@/components/ui/badge";
import { FoodImage, Spinner } from "@/components/ui/misc";

type Quote = { lines: { menuItemId: string; name: string; addOns: { name: string }[]; quantity: number; lineTotalPaise: number; instructions?: string }[]; subtotalPaise: number; taxPaise: number; servicePaise: number; totalPaise: number; taxBps: number };
type Method = "WALLET" | "UPI" | "UPI_QR" | "COUNTER" | "UDHAAR";
type PlaceResult = { orderId: string; orderNumber: number; paymentId: string; status: string; next: "DONE" | "PAY_AT_COUNTER" | "GATEWAY_CHECKOUT"; checkout?: CheckoutPayload };

export default function CheckoutPage() {
  const router = useRouter();
  const cart = useCart();
  const [quote, setQuote] = React.useState<Quote | null>(null);
  const [quoteErr, setQuoteErr] = React.useState<string | null>(null);
  const [ctx, setCtx] = React.useState<{ table: { label: string } | null; user: { name: string; role: string } | null } | null>(null);
  const [wallet, setWallet] = React.useState<number | null>(null);
  const [credit, setCredit] = React.useState<{ enabled: boolean; availablePaise: number; limitPaise: number; outstandingPaise: number } | null>(null);
  const [demoUpi, setDemoUpi] = React.useState(false);
  const [pay, setPay] = React.useState<{ onlineUpi: boolean; upiQr: boolean }>({ onlineUpi: false, upiQr: false });
  const [method, setMethod] = React.useState<Method | null>(null);
  const [notes, setNotes] = React.useState("");
  const [placing, setPlacing] = React.useState(false);
  const idemKey = React.useRef<string>(newIdempotencyKey());

  React.useEffect(() => {
    api<{ table: { label: string } | null; user: { name: string; role: string } | null }>("/api/menu").then(setCtx).catch(() => setCtx({ table: null, user: null }));
    api<{ demo: boolean; onlineUpi: boolean; upiQr: boolean }>("/api/payments-config")
      .then((r) => {
        setDemoUpi(r.demo);
        setPay({ onlineUpi: r.onlineUpi, upiQr: r.upiQr });
      })
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    if (!cart.ready) return;
    if (!cart.items.length) {
      setQuote(null);
      return;
    }
    const ac = new AbortController();
    api<Quote>("/api/cart/quote", { body: { items: cart.items.map((i) => ({ menuItemId: i.menuItemId, quantity: i.quantity, addOnIds: i.addOns.map((a) => a.id), instructions: i.instructions })) }, signal: ac.signal })
      .then((q) => {
        setQuote(q);
        setQuoteErr(null);
      })
      .catch((e) => e.name !== "AbortError" && setQuoteErr(e.message));
    return () => ac.abort();
  }, [cart.items, cart.ready]);

  const isCustomer = ctx?.user?.role === "CUSTOMER";
  React.useEffect(() => {
    if (!isCustomer) return;
    api<{ balancePaise: number }>("/api/wallet").then((w) => setWallet(w.balancePaise)).catch(() => {});
    api<{ enabled: boolean; availablePaise: number; limitPaise: number; outstandingPaise: number }>("/api/credit").then(setCredit).catch(() => {});
  }, [isCustomer]);

  const total = quote?.totalPaise ?? 0;
  const walletOk = wallet !== null && wallet >= total;
  const udhaarOk = !!credit?.enabled && credit.availablePaise >= total;

  async function place() {
    if (!method || !quote) return;
    setPlacing(true);
    try {
      const r = await api<PlaceResult>("/api/orders", {
        body: { items: cart.items.map((i) => ({ menuItemId: i.menuItemId, quantity: i.quantity, addOnIds: i.addOns.map((a) => a.id), instructions: i.instructions })), notes: notes || undefined, method, idempotencyKey: idemKey.current },
      });
      cart.clear();
      idemKey.current = newIdempotencyKey();
      const orderUrl = `/orders/${r.orderId}`;
      if (r.next === "GATEWAY_CHECKOUT" && r.checkout) {
        await startCheckout(r.checkout, {
          returnTo: orderUrl,
          onVerified: (status) => {
            if (status === "PAID") toast.success("Payment verified by server. Order sent to kitchen!");
            else toast.message(`Payment status: ${status}`);
            router.push(orderUrl);
          },
          onDismiss: () => {
            toast.message("Payment window closed. You can complete payment from the order page.");
            router.push(orderUrl);
          },
          onError: (m) => {
            toast.error(m);
            router.push(orderUrl);
          },
        });
        return;
      }
      toast.success(method === "UPI_QR" ? `Order #${r.orderNumber} placed. Scan the cafe QR to pay.` : r.next === "PAY_AT_COUNTER" ? `Order #${r.orderNumber} placed. Please pay at the counter.` : `Order #${r.orderNumber} confirmed!`);
      router.push(orderUrl);
    } catch (e) {
      const err = e as ApiError;
      // A definitive server answer means this attempt is finished; a network failure may be retried with the same key.
      if (err instanceof ApiError) idemKey.current = newIdempotencyKey();
      toast.error(err.message);
      if (err.code === "INSUFFICIENT_BALANCE") api<{ balancePaise: number }>("/api/wallet").then((w) => setWallet(w.balancePaise)).catch(() => {});
    } finally {
      setPlacing(false);
    }
  }

  if (!cart.ready || !ctx) return <div className="flex min-h-dvh items-center justify-center"><Spinner /></div>;

  if (!cart.items.length)
    return (
      <>
        <SubHeader title="Checkout" />
        <div className="mx-auto max-w-xl px-6 py-24 text-center">
          <p className="font-display text-2xl font-semibold">Your cart is empty</p>
          <p className="mt-2 text-sm text-ink-400">Add something delicious from the menu.</p>
          <Link href="/menu" className="mt-6 inline-flex"><Button>Browse menu</Button></Link>
        </div>
      </>
    );

  const methods: { id: Method; icon: React.ReactNode; title: React.ReactNode; sub: React.ReactNode; disabled?: boolean; hidden?: boolean; right?: React.ReactNode }[] = [
    {
      id: "WALLET",
      icon: <Wallet className="h-5 w-5" />,
      title: "Wallet",
      sub: wallet === null ? "Sign in to use" : walletOk ? `Balance ${formatINR(wallet)}` : <>Balance {formatINR(wallet)} · <Link href="/profile?tab=wallet" className="font-semibold text-clay underline">Top up</Link></>,
      disabled: !walletOk,
      right: wallet !== null && <span className="text-xs font-bold tabular-nums text-ink-500">{formatINR(wallet)}</span>,
    },
    { id: "UPI_QR", icon: <QrCode className="h-5 w-5" />, title: "UPI · scan cafe QR", sub: "GPay · PhonePe · Paytm · any UPI app. Kitchen starts after the cashier confirms.", hidden: !pay.upiQr },
    { id: "UPI", icon: <Smartphone className="h-5 w-5" />, title: <span className="flex items-center gap-2">UPI online {demoUpi && <DemoBadge />}</span>, sub: demoUpi ? "Simulated payment (development only)" : "Confirmed automatically by the payment gateway", hidden: !pay.onlineUpi },
    { id: "COUNTER", icon: <Banknote className="h-5 w-5" />, title: "Cash / Card at counter", sub: "Kitchen starts after cashier approval" },
    {
      id: "UDHAAR",
      icon: <NotebookPen className="h-5 w-5" />,
      title: "Udhaar (pay later)",
      sub: credit ? (udhaarOk ? `Limit left ${formatINR(credit.availablePaise)}` : `Only ${formatINR(credit.availablePaise)} left of ${formatINR(credit.limitPaise)}`) : "",
      hidden: !credit?.enabled,
      disabled: !udhaarOk,
    },
  ];

  return (
    <div className="pb-36">
      <SubHeader title={<>Checkout{ctx.table && <span className="font-medium text-ink-400"> · Table {ctx.table.label.replace("T", "")}</span>}</>} />
      <div className="mx-auto max-w-xl space-y-4 px-4 pt-4">
        {!ctx.table && (
          <div className="flex items-center gap-2 rounded-2xl bg-saffron-50 px-4 py-3 text-sm text-saffron-700">
            <AlertCircle className="h-4 w-4 shrink-0" /> Table not detected. Scan the QR code on your table before placing the order.
          </div>
        )}

        {/* Items */}
        <section className="rounded-3xl border border-cream-200 bg-surface p-4 shadow-card">
          <h2 className="mb-2 text-xs font-bold uppercase tracking-[0.15em] text-ink-400">Your order</h2>
          <ul className="divide-y divide-cream-200">
            {cart.items.map((i, idx) => {
              const priced = quote?.lines.length === cart.items.length ? quote.lines[idx] : undefined;
              return (
                <li key={i.key} className="flex items-center gap-3 py-3">
                  <FoodImage src={i.imageUrl} alt={i.name} className="h-12 w-12 shrink-0 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold">{i.name}</p>
                    {(i.addOns.length > 0 || i.instructions) && (
                      <p className="truncate text-xs text-ink-400">{[...i.addOns.map((a) => a.name), i.instructions && `“${i.instructions}”`].filter(Boolean).join(" · ")}</p>
                    )}
                    <p className="text-xs font-semibold tabular-nums text-ink-500">{priced ? formatINR(priced.lineTotalPaise) : "…"}</p>
                  </div>
                  <div className="flex items-center rounded-xl border border-cream-300">
                    <button className="p-2" onClick={() => cart.setQty(i.key, i.quantity - 1)} aria-label="Decrease"><Minus className="h-3.5 w-3.5" /></button>
                    <span className="w-5 text-center text-sm font-bold tabular-nums">{i.quantity}</span>
                    <button className="p-2" onClick={() => cart.setQty(i.key, i.quantity + 1)} aria-label="Increase"><Plus className="h-3.5 w-3.5" /></button>
                  </div>
                </li>
              );
            })}
          </ul>
          <label htmlFor="note" className="mt-2 block text-xs font-semibold text-ink-400">Note to kitchen</label>
          <Textarea id="note" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} placeholder="Optional — allergies, serving preference…" className="mt-1 min-h-[56px]" />
        </section>

        {/* Bill */}
        <section className="rounded-3xl border border-cream-200 bg-surface p-4 shadow-card">
          {quoteErr ? (
            <p className="text-sm text-berry">{quoteErr}</p>
          ) : !quote ? (
            <div className="flex justify-center py-4"><Spinner /></div>
          ) : (
            <dl className="space-y-1.5 text-sm">
              <Row k="Subtotal" v={formatINR(quote.subtotalPaise, { decimals: true })} />
              <Row k={`GST (${quote.taxBps / 100}%)`} v={formatINR(quote.taxPaise, { decimals: true })} />
              {quote.servicePaise > 0 && <Row k="Service charge" v={formatINR(quote.servicePaise, { decimals: true })} />}
              <div className="!mt-3 flex items-baseline justify-between border-t border-dashed border-cream-300 pt-3">
                <dt className="font-bold">Payable</dt>
                <dd className="font-display text-2xl font-semibold tabular-nums">{formatINR(quote.totalPaise, { decimals: true })}</dd>
              </div>
              <p className="flex items-center gap-1 pt-1 text-[11px] text-ink-300"><ShieldCheck className="h-3.5 w-3.5" /> Prices are calculated on our server at the time of ordering.</p>
            </dl>
          )}
        </section>

        {/* Payment */}
        <section className="rounded-3xl border border-cream-200 bg-surface p-4 shadow-card">
          <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.15em] text-ink-400">Choose payment method</h2>
          {!isCustomer ? (
            <Link href="/login?next=/checkout" className="flex items-center justify-between rounded-2xl bg-cream-100 px-4 py-4 text-sm font-semibold">
              <span className="flex items-center gap-2"><Lock className="h-4 w-4" /> Sign in or create an account to pay</span>
              <ChevronRight className="h-4 w-4" />
            </Link>
          ) : (
            <div className="space-y-2.5" role="radiogroup" aria-label="Payment method">
              {methods.filter((m) => !m.hidden).map((m) => (
                <button
                  key={m.id}
                  role="radio"
                  aria-checked={method === m.id}
                  disabled={m.disabled}
                  onClick={() => setMethod(m.id)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-2xl border px-4 py-3.5 text-left transition disabled:cursor-not-allowed",
                    method === m.id ? "border-ink bg-cream-100 ring-1 ring-ink" : "border-cream-300 bg-surface hover:border-ink-300",
                    m.disabled && "opacity-55",
                  )}
                >
                  <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", method === m.id ? "bg-ink text-cream-50" : "bg-cream-200 text-ink-500")}>{m.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold">{m.title}</span>
                    <span className="block text-xs text-ink-400">{m.sub}</span>
                  </span>
                  <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2", method === m.id ? "border-ink" : "border-cream-300")}>{method === m.id && <span className="h-2.5 w-2.5 rounded-full bg-ink" />}</span>
                </button>
              ))}
            </div>
          )}
          <div className="mt-4 rounded-2xl bg-cream-100 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">After placing · live status</p>
            <p className="mt-1 flex flex-wrap items-center gap-1 text-xs font-semibold text-ink-500">
              {["Placed", "Accepted", "Preparing", "Ready"].map((s, i) => (
                <React.Fragment key={s}>
                  {i > 0 && <ChevronRight className="h-3 w-3 text-ink-300" />}
                  {s}
                </React.Fragment>
              ))}
            </p>
          </div>
        </section>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-cream-200 bg-cream/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
        <div className="mx-auto max-w-xl">
          <Button size="lg" variant="accent" className="w-full" disabled={!method || !quote || !ctx.table || !isCustomer} loading={placing} onClick={place}>
            {method === "UPI" ? "Pay" : method === "UPI_QR" ? "Place order & show QR" : method === "COUNTER" ? "Place order" : method === "UDHAAR" ? "Place on Udhaar" : method === "WALLET" ? "Pay from wallet" : "Select a payment method"}
            {quote && method && ` · ${formatINR(total, { decimals: true })}`}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between text-ink-500">
      <dt>{k}</dt>
      <dd className="tabular-nums">{v}</dd>
    </div>
  );
}
