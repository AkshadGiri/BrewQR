"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowDownLeft, ArrowUpRight, LogOut, Wallet, NotebookPen, Receipt, UserRound, ChevronRight, Plus } from "lucide-react";
import { toast } from "sonner";
import { api, newIdempotencyKey } from "@/lib/client/api";
import { useRealtime, resetSocket } from "@/lib/client/socket";
import { cn, fmtDateTime } from "@/lib/utils";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { SubHeader, NotificationsBell } from "@/components/customer/header";
import { startCheckout, type CheckoutPayload } from "@/components/customer/checkout-launcher";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge, DemoBadge, OrderStatusBadge, PaymentStatusBadge, METHOD_LABEL } from "@/components/ui/badge";
import { EmptyState, Spinner } from "@/components/ui/misc";

type Tab = "orders" | "wallet" | "udhaar" | "account";

export default function ProfilePage() {
  return (
    <React.Suspense fallback={<div className="flex min-h-dvh items-center justify-center"><Spinner /></div>}>
      <Profile />
    </React.Suspense>
  );
}

function Profile() {
  const sp = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = React.useState<Tab>((sp.get("tab") as Tab) || "orders");
  const [me, setMe] = React.useState<{ name: string; phone: string | null; email: string | null; role: string } | null | undefined>(undefined);

  React.useEffect(() => {
    api<{ user: typeof me }>("/api/auth/me").then((r) => {
      if (!r.user) router.replace("/login?next=/profile");
      else if (r.user.role !== "CUSTOMER") router.replace("/");
      else setMe(r.user);
    });
  }, [router]);

  if (!me) return <div className="flex min-h-dvh items-center justify-center"><Spinner /></div>;
  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "orders", label: "Orders", icon: <Receipt className="h-4 w-4" /> },
    { id: "wallet", label: "Wallet", icon: <Wallet className="h-4 w-4" /> },
    { id: "udhaar", label: "Udhaar", icon: <NotebookPen className="h-4 w-4" /> },
    { id: "account", label: "Account", icon: <UserRound className="h-4 w-4" /> },
  ];
  return (
    <div className="pb-16">
      <SubHeader title={`Hi, ${me.name.split(" ")[0]}`} right={<NotificationsBell />} />
      <div className="mx-auto max-w-xl px-4 pt-3">
        <div className="grid grid-cols-4 gap-1 rounded-2xl bg-cream-200 p-1">
          {tabs.map((t) => (
            <button key={t.id} onClick={() => { setTab(t.id); router.replace(`/profile?tab=${t.id}`, { scroll: false }); }} className={cn("flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition", tab === t.id ? "bg-surface text-ink shadow-sm" : "text-ink-400")}>
              {t.icon} {t.label}
            </button>
          ))}
        </div>
        <div className="mt-4">
          {tab === "orders" && <Orders />}
          {tab === "wallet" && <WalletTab />}
          {tab === "udhaar" && <UdhaarTab />}
          {tab === "account" && <Account me={me} />}
        </div>
      </div>
    </div>
  );
}

type OrderRow = { id: string; orderNumber: number; status: string; totalPaise: number; createdAt: string; paymentMethod: string; table: { label: string }; items: { nameSnapshot: string; quantity: number }[]; payment: { status: string; isDemo: boolean } | null };

function Orders() {
  const [orders, setOrders] = React.useState<OrderRow[] | null>(null);
  const load = React.useCallback(() => api<{ orders: OrderRow[] }>("/api/orders").then((r) => setOrders(r.orders)), []);
  React.useEffect(() => {
    load();
  }, [load]);
  useRealtime({ "order.updated": () => load() });
  if (!orders) return <div className="flex justify-center py-10"><Spinner /></div>;
  if (!orders.length) return <EmptyState icon={<Receipt className="h-6 w-6" />} title="No orders yet" body="Your order history will appear here." action={<Link href="/menu"><Button>Browse menu</Button></Link>} />;
  return (
    <ul className="space-y-2.5">
      {orders.map((o) => (
        <li key={o.id}>
          <Link href={`/orders/${o.id}`} className="block rounded-2xl border border-cream-200 bg-surface p-4 shadow-card transition hover:border-cream-300">
            <div className="flex items-center justify-between">
              <span className="font-bold">#{o.orderNumber} <span className="font-normal text-ink-400">· {o.table.label}</span></span>
              <span className="font-bold tabular-nums">{formatINR(o.totalPaise)}</span>
            </div>
            <p className="mt-1 truncate text-sm text-ink-500">{o.items.map((i) => `${i.quantity}× ${i.nameSnapshot}`).join(", ")}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <OrderStatusBadge status={o.status} />
              {o.payment && <PaymentStatusBadge status={o.payment.status} />}
              <Badge>{METHOD_LABEL[o.paymentMethod]}</Badge>
              {o.payment?.isDemo && <DemoBadge />}
              <span className="ml-auto text-xs text-ink-300">{fmtDateTime(o.createdAt)}</span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

type Entry = { id: string; entryRef: string; direction: "CREDIT" | "DEBIT"; reason: string; amountPaise: number; balanceAfterPaise: number; note: string | null; isDemo: boolean; createdAt: string };

function WalletTab() {
  const [data, setData] = React.useState<{ balancePaise: number; entries: Entry[] } | null>(null);
  const [amt, setAmt] = React.useState("200");
  const [busy, setBusy] = React.useState(false);
  const [demo, setDemo] = React.useState(false);
  const [online, setOnline] = React.useState<boolean | null>(null);
  const load = React.useCallback(() => api<{ balancePaise: number; entries: Entry[] }>("/api/wallet").then(setData), []);
  React.useEffect(() => {
    load();
    api<{ demo: boolean; onlineUpi: boolean }>("/api/payments-config").then((r) => { setDemo(r.demo); setOnline(r.onlineUpi); }).catch(() => setOnline(false));
  }, [load]);
  useRealtime({ "wallet.updated": () => load() });

  async function topup() {
    let paise: number;
    try {
      paise = rupeesToPaise(amt);
    } catch {
      return toast.error("Enter a valid amount");
    }
    setBusy(true);
    try {
      const r = await api<{ paymentId: string; checkout?: CheckoutPayload }>("/api/wallet/topup", { body: { amountPaise: paise, idempotencyKey: newIdempotencyKey() } });
      if (!r.checkout) throw new Error("Could not start payment");
      await startCheckout(r.checkout, {
        returnTo: "/profile?tab=wallet",
        onVerified: (s) => {
          if (s === "PAID") toast.success("Top-up verified and credited");
          else toast.message(`Top-up status: ${s}`);
          load();
        },
        onDismiss: () => toast.message("Top-up cancelled"),
        onError: (m) => toast.error(m),
      });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div className="flex justify-center py-10"><Spinner /></div>;
  return (
    <div className="space-y-4">
      <section className="relative overflow-hidden rounded-3xl bg-espresso p-5 text-chalk-50 shadow-lift">
        <div className="grain absolute inset-0 opacity-40" />
        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-chalk-300">Wallet balance</p>
          <p className="mt-1 font-display text-4xl font-semibold tabular-nums">{formatINR(data.balancePaise, { decimals: true })}</p>
          <p className="mt-1 text-xs text-chalk-300">{online === false ? "To add money, pay at the counter and the cashier will add it to your wallet." : "Credited only after the payment gateway confirms your top-up."}</p>
        </div>
      </section>
      {online && <section className="rounded-3xl border border-cream-200 bg-surface p-4 shadow-card">
        <p className="mb-2 flex items-center gap-2 text-sm font-bold">Add money {demo && <DemoBadge />}</p>
        <div className="mb-3 flex gap-2">
          {["100", "200", "500", "1000"].map((v) => (
            <button key={v} onClick={() => setAmt(v)} className={cn("flex-1 rounded-xl border py-2 text-sm font-semibold", amt === v ? "border-ink bg-cream-100" : "border-cream-300")}>₹{v}</button>
          ))}
        </div>
        <div className="flex gap-2">
          <Input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="Amount in rupees" />
          <Button variant="accent" loading={busy} onClick={topup}><Plus className="h-4 w-4" /> Top up</Button>
        </div>
        <p className="mt-2 text-xs text-ink-400">Between ₹10 and ₹10,000 via UPI.</p>
      </section>}
      <section className="rounded-3xl border border-cream-200 bg-surface shadow-card">
        <h3 className="border-b border-cream-200 px-4 py-3 text-xs font-bold uppercase tracking-[0.15em] text-ink-400">Transactions</h3>
        {data.entries.length === 0 ? <p className="p-6 text-center text-sm text-ink-400">No wallet activity yet.</p> : (
          <ul className="divide-y divide-cream-200">
            {data.entries.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                <span className={cn("flex h-9 w-9 items-center justify-center rounded-xl", e.direction === "CREDIT" ? "bg-sage-50 text-sage" : "bg-clay-50 text-clay")}>{e.direction === "CREDIT" ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-sm font-semibold">{e.reason.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())} {e.isDemo && <DemoBadge />}</p>
                  <p className="truncate text-xs text-ink-400">{fmtDateTime(e.createdAt)} · <span className="font-mono">{e.entryRef}</span></p>
                </div>
                <div className="text-right">
                  <p className={cn("text-sm font-bold tabular-nums", e.direction === "CREDIT" ? "text-sage-700" : "text-ink")}>{e.direction === "CREDIT" ? "+" : "−"}{formatINR(e.amountPaise)}</p>
                  <p className="text-[11px] tabular-nums text-ink-300">bal {formatINR(e.balanceAfterPaise)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

type CreditData = { enabled: boolean; hasAccount: boolean; revoked: boolean; limitPaise: number; outstandingPaise: number; availablePaise: number; entries: { id: string; entryRef: string; type: string; amountPaise: number; outstandingAfterPaise: number; repaymentMode: string | null; createdAt: string; order: { orderNumber: number } | null }[] };

function UdhaarTab() {
  const [d, setD] = React.useState<CreditData | null>(null);
  const [amt, setAmt] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => api<CreditData>("/api/credit").then(setD), []);
  React.useEffect(() => {
    load();
  }, [load]);
  useRealtime({ "credit.updated": () => load() });
  if (!d) return <div className="flex justify-center py-10"><Spinner /></div>;
  if (!d.hasAccount) return <EmptyState icon={<NotebookPen className="h-6 w-6" />} title="Udhaar not enabled" body="Regular customers can be given a credit limit by the cafe owner. Ask at the counter!" />;
  const pct = d.limitPaise ? Math.min(100, Math.round((d.outstandingPaise / d.limitPaise) * 100)) : 0;
  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-cream-200 bg-surface p-5 shadow-card">
        <div className="flex items-center justify-between">
          <p className="text-xs font-bold uppercase tracking-[0.15em] text-ink-400">Outstanding</p>
          {d.revoked ? <Badge tone="berry">Credit paused</Badge> : <Badge tone="sage">Active</Badge>}
        </div>
        <p className="mt-1 font-display text-4xl font-semibold tabular-nums">{formatINR(d.outstandingPaise, { decimals: true })}</p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-cream-200"><div className={cn("h-full rounded-full", pct > 85 ? "bg-berry" : "bg-clay")} style={{ width: `${pct}%` }} /></div>
        <div className="mt-2 flex justify-between text-xs text-ink-400"><span>Limit {formatINR(d.limitPaise)}</span><span>Available {formatINR(d.availablePaise)}</span></div>
        {d.outstandingPaise > 0 && (
          <div className="mt-4 rounded-2xl bg-cream-100 p-3">
            <p className="mb-2 text-sm font-semibold">Repay from wallet</p>
            <div className="flex gap-2">
              <Input inputMode="decimal" placeholder={`Up to ${formatINR(d.outstandingPaise)}`} value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="Repayment amount" />
              <Button
                loading={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api("/api/credit/repay", { body: { amountPaise: rupeesToPaise(amt || "0"), idempotencyKey: newIdempotencyKey() } });
                    toast.success("Repayment recorded");
                    setAmt("");
                    load();
                  } catch (e) {
                    toast.error((e as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Repay
              </Button>
            </div>
            <button className="mt-2 text-xs font-semibold text-clay underline" onClick={() => setAmt((d.outstandingPaise / 100).toFixed(2))}>Pay full amount</button>
            <p className="mt-1 text-xs text-ink-400">You can also repay with cash, card or UPI at the counter.</p>
          </div>
        )}
      </section>
      <section className="rounded-3xl border border-cream-200 bg-surface shadow-card">
        <h3 className="border-b border-cream-200 px-4 py-3 text-xs font-bold uppercase tracking-[0.15em] text-ink-400">Credit history</h3>
        <ul className="divide-y divide-cream-200">
          {d.entries.map((e) => (
            <li key={e.id} className="flex items-center justify-between px-4 py-3">
              <div>
                <p className="text-sm font-semibold">{e.type === "CHARGE" ? `Order #${e.order?.orderNumber ?? "—"}` : e.type === "REPAYMENT" ? `Repayment · ${e.repaymentMode}` : "Reversal"}</p>
                <p className="text-xs text-ink-400">{fmtDateTime(e.createdAt)} · <span className="font-mono">{e.entryRef}</span></p>
              </div>
              <div className="text-right">
                <p className={cn("text-sm font-bold tabular-nums", e.type === "CHARGE" ? "text-clay" : "text-sage-700")}>{e.type === "CHARGE" ? "+" : "−"}{formatINR(e.amountPaise)}</p>
                <p className="text-[11px] tabular-nums text-ink-300">due {formatINR(e.outstandingAfterPaise)}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Account({ me }: { me: { name: string; phone: string | null; email: string | null } }) {
  const router = useRouter();
  return (
    <div className="space-y-3">
      <div className="rounded-3xl border border-cream-200 bg-surface p-5 shadow-card">
        <p className="font-display text-2xl font-semibold">{me.name}</p>
        <p className="mt-1 text-sm text-ink-500">{me.phone}</p>
        <p className="text-sm text-ink-500">{me.email}</p>
      </div>
      <Link href="/menu" className="flex items-center justify-between rounded-2xl border border-cream-200 bg-surface px-5 py-4 text-sm font-semibold shadow-card">Back to menu <ChevronRight className="h-4 w-4" /></Link>
      <Button
        variant="outline"
        className="w-full"
        onClick={async () => {
          await api("/api/auth/logout", { body: {} });
          resetSocket();
          router.replace("/menu");
          router.refresh();
        }}
      >
        <LogOut className="h-4 w-4" /> Sign out
      </Button>
    </div>
  );
}
