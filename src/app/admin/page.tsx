"use client";
import * as React from "react";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";
import { AlertTriangle, ArrowUpRight, Download, RefreshCw, TrendingUp, Receipt, HandCoins, ChefHat, Info } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { useRealtime } from "@/lib/client/socket";
import { cn, timeAgo } from "@/lib/utils";
import { formatINR } from "@/lib/money";
import { PageHeader } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, PaymentStatusBadge, METHOD_LABEL } from "@/components/ui/badge";
import { Spinner, Stat } from "@/components/ui/misc";

type D = {
  kpis: { salesPaise: number; salesOrders: number; ordersToday: number; pendingCounter: number; pendingUpi: number; activeKitchen: number; failed: number; refundPending: number };
  collections: { upi: number; cash: number; card: number; walletRedeemed: number; orderCollections: number; walletTopups: number; walletTopupCount: number; udhaarRepayments: number; udhaarCreditSales: number; udhaarOutstanding: number; udhaarAccounts: number; cashIn: number; refunds: number; refundCount: number };
  series: { label: string; sales: number; orders: number; upi: number; counter: number; wallet: number; udhaar: number }[];
  topItems: { name: string; qty: number; revenue: number }[];
  alerts: { nearLimit: { id: string; name: string; outstanding: number; limit: number; enabled: boolean }[]; recentProblems: { id: string; status: string; method: string; amountPaise: number; rejectionReason: string | null; failureReason: string | null; updatedAt: string; order: { orderNumber: number } | null }[] };
};

const RANGES = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
] as const;

const C = { upi: "#3B82F6", counter: "#0D9488", wallet: "#16A34A", udhaar: "#CA8A04", line: "#64748B" };
// Chart colours are mid-tones that read on both light and dark backgrounds.
const TOOLTIP = { borderRadius: 12, border: "1px solid rgb(var(--c-cream-200))", background: "rgb(var(--c-surface))", color: "rgb(var(--c-ink))", fontSize: 12 };

export default function Dashboard() {
  const [range, setRange] = React.useState<(typeof RANGES)[number]["id"]>("7d");
  const [d, setD] = React.useState<D | null>(null);
  const [reconciling, setReconciling] = React.useState(false);
  const load = React.useCallback(() => api<D>(`/api/admin/dashboard?range=${range}`).then(setD).catch((e) => toast.error(e.message)), [range]);
  React.useEffect(() => {
    load();
  }, [load]);
  useRealtime({ "order.updated": () => load(), "kot.new": () => load(), "payment.pending": () => load() });

  const fromParam = React.useMemo(() => {
    const days = range === "today" ? 0 : range === "7d" ? 6 : range === "30d" ? 29 : 89;
    const dt = new Date(Date.now() - days * 86400_000);
    return dt.toISOString().slice(0, 10);
  }, [range]);

  return (
    <div>
      <PageHeader
        title="Dashboard"
        sub="Revenue, collections and live operations"
        actions={
          <>
            <div className="flex rounded-xl bg-cream-200 p-1">
              {RANGES.map((r) => (
                <button key={r.id} onClick={() => setRange(r.id)} className={cn("rounded-lg px-3 py-1.5 text-xs font-bold transition", range === r.id ? "bg-surface shadow-sm" : "text-ink-400")}>{r.label}</button>
              ))}
            </div>
            <a href={`/api/admin/payments/export?from=${fromParam}`}><Button variant="outline" size="sm"><Download className="h-4 w-4" /> Export CSV</Button></a>
          </>
        }
      />
      {!d ? (
        <div className="flex justify-center py-24"><Spinner /></div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Stat tone="dark" label={range === "today" ? "Today's sales" : "Sales"} value={formatINR(d.kpis.salesPaise)} sub={`${d.kpis.salesOrders} confirmed orders · incl. Udhaar`} icon={<TrendingUp className="h-4 w-4" />} />
            <Stat label="Orders today" value={d.kpis.ordersToday} sub="excluding cancelled" icon={<Receipt className="h-4 w-4" />} />
            <Link href="/cashier"><Stat label="Pending payments" value={d.kpis.pendingCounter + d.kpis.pendingUpi} sub={`${d.kpis.pendingCounter} at counter · ${d.kpis.pendingUpi} UPI in progress`} icon={<HandCoins className="h-4 w-4" />} /></Link>
            <Link href="/kitchen"><Stat label="Active in kitchen" value={d.kpis.activeKitchen} sub="KOTs new / preparing / ready" icon={<ChefHat className="h-4 w-4" />} /></Link>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Collections &amp; balances</CardTitle>
              <span className="flex items-center gap-1 text-xs text-ink-400"><Info className="h-3.5 w-3.5" /> Top-ups are prepaid balance, not sales. Outstanding Udhaar is not cash.</span>
            </CardHeader>
            <CardBody className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4 xl:grid-cols-8">
              <Mini label="UPI" v={d.collections.upi} dot={C.upi} />
              <Mini label="Cash" v={d.collections.cash} dot={C.counter} />
              <Mini label="Card" v={d.collections.card} dot="#8B5CF6" />
              <Mini label="Wallet used" v={d.collections.walletRedeemed} dot={C.wallet} />
              <Mini label="Wallet top-ups" v={d.collections.walletTopups} sub={`${d.collections.walletTopupCount} top-ups · liability`} />
              <Mini label="Udhaar outstanding" v={d.collections.udhaarOutstanding} sub={`${d.collections.udhaarAccounts} customers`} warn />
              <Mini label="Udhaar repaid" v={d.collections.udhaarRepayments} />
              <Mini label="Refunds" v={d.collections.refunds} sub={`${d.collections.refundCount} processed`} />
            </CardBody>
            <div className="grid grid-cols-1 gap-px border-t border-cream-200 bg-cream-200 sm:grid-cols-3">
              <Total label="Order collections" v={d.collections.orderCollections} hint="UPI + Cash + Card + Wallet used" />
              <Total label="Cash-in (money received)" v={d.collections.cashIn} hint="UPI + Cash + Card + Top-ups + Udhaar repaid" />
              <Total label="Sold on credit (Udhaar)" v={d.collections.udhaarCreditSales} hint="Not yet collected" />
            </div>
          </Card>

          <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
            <Card>
              <CardHeader>
                <CardTitle>Sales by payment method</CardTitle>
                <span className="text-xs text-ink-400">{range === "today" ? "hourly" : "daily"} · bars = ₹ · line = orders</span>
              </CardHeader>
              <CardBody className="h-[320px] pl-1">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={d.series.map((s) => ({ ...s, upi: s.upi / 100, counter: s.counter / 100, wallet: s.wallet / 100, udhaar: s.udhaar / 100 }))} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} stroke="#94A3B8" strokeOpacity={0.25} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#8B9AB0" }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={16} />
                    <YAxis yAxisId="r" tick={{ fontSize: 11, fill: "#8B9AB0" }} tickLine={false} axisLine={false} tickFormatter={(v: number) => `₹${v >= 1000 ? `${Number((v / 1000).toFixed(1))}k` : v}`} width={48} />
                    <YAxis yAxisId="o" orientation="right" tick={{ fontSize: 11, fill: "#8B9AB0" }} tickLine={false} axisLine={false} width={28} allowDecimals={false} />
                    <Tooltip
                      cursor={{ fill: "rgba(34,29,25,0.04)" }}
                      contentStyle={TOOLTIP}
                      formatter={(v: number, n: string) => (n === "Orders" ? v : formatINR(Math.round(v * 100)))}
                    />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                    <Bar isAnimationActive={false} yAxisId="r" dataKey="upi" name="UPI" stackId="a" fill={C.upi} />
                    <Bar isAnimationActive={false} yAxisId="r" dataKey="counter" name="Cash/Card" stackId="a" fill={C.counter} />
                    <Bar isAnimationActive={false} yAxisId="r" dataKey="wallet" name="Wallet" stackId="a" fill={C.wallet} />
                    <Bar isAnimationActive={false} yAxisId="r" dataKey="udhaar" name="Udhaar" stackId="a" fill={C.udhaar} radius={[6, 6, 0, 0]} />
                    <Line isAnimationActive={false} yAxisId="o" dataKey="orders" name="Orders" type="monotone" stroke={C.line} strokeWidth={2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardBody>
            </Card>

            <Card>
              <CardHeader><CardTitle>Alerts</CardTitle><AlertTriangle className="h-4 w-4 text-saffron" /></CardHeader>
              <ul className="divide-y divide-cream-200 text-sm">
                {d.kpis.pendingCounter > 0 && <AlertRow href="/cashier" tone="saffron" title={`${d.kpis.pendingCounter} cash/card approval${d.kpis.pendingCounter > 1 ? "s" : ""} waiting`} sub="Open the cashier view" />}
                {d.kpis.refundPending > 0 && <AlertRow href="/admin/payments?status=REFUND_PENDING" tone="berry" title={`${d.kpis.refundPending} refund(s) pending at gateway`} sub="Check payment details" />}
                {d.alerts.nearLimit.map((c) => (
                  <AlertRow key={c.id} href={`/admin/customers/${c.id}`} tone={c.enabled ? "saffron" : "berry"} title={`${c.name}: ${c.enabled ? "Udhaar near limit" : "revoked, debt outstanding"}`} sub={`${formatINR(c.outstanding)} of ${formatINR(c.limit)}`} />
                ))}
                {d.alerts.recentProblems.map((p) => (
                  <AlertRow key={p.id} href={`/admin/payments?q=${p.order?.orderNumber ?? ""}`} tone="neutral" title={<span className="flex items-center gap-1.5">#{p.order?.orderNumber ?? "top-up"} · {METHOD_LABEL[p.method]} <PaymentStatusBadge status={p.status} /></span>} sub={`${formatINR(p.amountPaise)} · ${p.rejectionReason ?? p.failureReason ?? ""} · ${timeAgo(p.updatedAt)}`} />
                ))}
                {d.kpis.pendingCounter === 0 && d.alerts.nearLimit.length === 0 && d.alerts.recentProblems.length === 0 && <li className="px-5 py-8 text-center text-ink-400">No alerts — all calm ☕</li>}
              </ul>
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Top items</CardTitle><span className="text-xs text-ink-400">by revenue</span></CardHeader>
              <CardBody className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d.topItems.map((t) => ({ ...t, revenue: t.revenue / 100 }))} layout="vertical" margin={{ left: 10, right: 16 }}>
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 12, fill: "#64748B" }} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={TOOLTIP} formatter={(v: number, n: string) => (n === "revenue" ? formatINR(Math.round(v * 100)) : v)} />
                    <Bar isAnimationActive={false} dataKey="revenue" fill={C.counter} radius={[0, 6, 6, 0]} barSize={18} />
                  </BarChart>
                </ResponsiveContainer>
              </CardBody>
            </Card>
            <Card>
              <CardHeader><CardTitle>Udhaar control</CardTitle><Link href="/admin/customers" className="flex items-center gap-1 text-xs font-semibold text-clay">Manage <ArrowUpRight className="h-3.5 w-3.5" /></Link></CardHeader>
              <CardBody className="space-y-4">
                <div className="flex items-end justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Total outstanding</p>
                    <p className="font-display text-3xl font-semibold tabular-nums">{formatINR(d.collections.udhaarOutstanding)}</p>
                  </div>
                  <Badge tone="saffron">{d.collections.udhaarAccounts} open accounts</Badge>
                </div>
                <p className="text-sm text-ink-500">Enable or revoke credit per customer, set limits and record repayments from the Customers page. Ledgers and outstanding balances are preserved even after access is revoked.</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    loading={reconciling}
                    onClick={async () => {
                      setReconciling(true);
                      try {
                        const r = await api<{ checked: number }>("/api/admin/reconcile", { body: {} });
                        toast.success(`Reconciled ${r.checked} pending UPI payment(s) with the gateway`);
                        load();
                      } catch (e) {
                        toast.error((e as Error).message);
                      } finally {
                        setReconciling(false);
                      }
                    }}
                  >
                    <RefreshCw className="h-4 w-4" /> Reconcile pending UPI
                  </Button>
                  <Link href="/admin/payments"><Button variant="outline" size="sm">All transactions</Button></Link>
                </div>
              </CardBody>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function Mini({ label, v, sub, dot, warn }: { label: string; v: number; sub?: string; dot?: string; warn?: boolean }) {
  return (
    <div>
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-400">{dot && <span className="h-2 w-2 rounded-full" style={{ background: dot }} />}{label}</p>
      <p className={cn("mt-1 text-lg font-bold tabular-nums", warn && v > 0 && "text-saffron-700")}>{formatINR(v)}</p>
      {sub && <p className="text-[11px] text-ink-300">{sub}</p>}
    </div>
  );
}

function Total({ label, v, hint }: { label: string; v: number; hint: string }) {
  return (
    <div className="bg-cream-50 px-5 py-3">
      <p className="text-xs font-semibold text-ink-400">{label}</p>
      <p className="font-display text-xl font-semibold tabular-nums">{formatINR(v)}</p>
      <p className="text-[11px] text-ink-300">{hint}</p>
    </div>
  );
}

function AlertRow({ href, title, sub, tone }: { href: string; title: React.ReactNode; sub: string; tone: "saffron" | "berry" | "neutral" }) {
  return (
    <li>
      <Link href={href} className="flex items-start gap-3 px-5 py-3 hover:bg-cream-100">
        <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", tone === "saffron" ? "bg-saffron" : tone === "berry" ? "bg-berry" : "bg-ink-300")} />
        <span className="min-w-0">
          <span className="block font-semibold">{title}</span>
          <span className="block truncate text-xs text-ink-400">{sub}</span>
        </span>
      </Link>
    </li>
  );
}
