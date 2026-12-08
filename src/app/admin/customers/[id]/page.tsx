"use client";
import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronLeft, ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { api, newIdempotencyKey } from "@/lib/client/api";
import { cn, fmtDateTime } from "@/lib/utils";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Switch, Field } from "@/components/ui/input";
import { Badge, DemoBadge, OrderStatusBadge, PaymentStatusBadge, METHOD_LABEL } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/misc";
import { RepayDialog } from "@/components/staff/repay-dialog";

type Cust = {
  id: string; name: string; phone: string | null; email: string | null; createdAt: string;
  wallet: { balancePaise: number; entries: { id: string; entryRef: string; direction: string; reason: string; amountPaise: number; balanceAfterPaise: number; note: string | null; isDemo: boolean; createdAt: string }[] } | null;
  credit: { isEnabled: boolean; limitPaise: number; outstandingPaise: number; authorizedAt: string | null; revokedAt: string | null; authorizedBy: { name: string } | null; entries: { id: string; entryRef: string; type: string; amountPaise: number; outstandingAfterPaise: number; repaymentMode: string | null; reference: string | null; note: string | null; createdAt: string; order: { orderNumber: number } | null; recordedBy: { name: string } | null }[] } | null;
  orders: { id: string; orderNumber: number; status: string; totalPaise: number; createdAt: string; table: { label: string }; payment: { status: string; method: string; isDemo: boolean } | null }[];
};

export default function CustomerDetail() {
  const { id } = useParams<{ id: string }>();
  const [c, setC] = React.useState<Cust | null>(null);
  const [enabled, setEnabled] = React.useState(false);
  const [limit, setLimit] = React.useState("0");
  const [saving, setSaving] = React.useState(false);
  const [repay, setRepay] = React.useState(false);
  const [adj, setAdj] = React.useState({ direction: "CREDIT", amount: "", reason: "" });
  const [adjBusy, setAdjBusy] = React.useState(false);

  const load = React.useCallback(() => api<{ customer: Cust }>(`/api/admin/customers/${id}`).then((r) => {
    setC(r.customer);
    setEnabled(r.customer.credit?.isEnabled ?? false);
    setLimit(((r.customer.credit?.limitPaise ?? 0) / 100).toFixed(0));
  }), [id]);
  React.useEffect(() => {
    load();
  }, [load]);

  if (!c) return <div className="flex justify-center py-24"><Spinner /></div>;
  const cr = c.credit;
  const pct = cr && cr.limitPaise ? Math.min(100, Math.round((cr.outstandingPaise / cr.limitPaise) * 100)) : 0;

  return (
    <div>
      <Link href="/admin/customers" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-ink-400 hover:text-ink"><ChevronLeft className="h-4 w-4" /> Customers</Link>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-display text-3xl font-semibold">{c.name}</h1><p className="text-sm text-ink-400">{c.phone} · {c.email} · since {new Date(c.createdAt).toLocaleDateString("en-IN")}</p></div>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Udhaar (credit) control</CardTitle>{cr ? <Badge tone={cr.isEnabled ? "sage" : "berry"}>{cr.isEnabled ? "Authorised" : "Not authorised"}</Badge> : <Badge>No account</Badge>}</CardHeader>
          <CardBody className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div><p className="text-xs text-ink-400">Outstanding</p><p className={cn("font-display text-2xl font-semibold tabular-nums", (cr?.outstandingPaise ?? 0) > 0 && "text-saffron-700")}>{formatINR(cr?.outstandingPaise ?? 0)}</p></div>
              <div><p className="text-xs text-ink-400">Limit</p><p className="font-display text-2xl font-semibold tabular-nums">{formatINR(cr?.limitPaise ?? 0)}</p></div>
              <div><p className="text-xs text-ink-400">Available</p><p className="font-display text-2xl font-semibold tabular-nums">{formatINR(cr && cr.isEnabled ? Math.max(0, cr.limitPaise - cr.outstandingPaise) : 0)}</p></div>
            </div>
            {cr && <div className="h-2 overflow-hidden rounded-full bg-cream-200"><div className={cn("h-full", pct > 85 ? "bg-berry" : "bg-clay")} style={{ width: `${pct}%` }} /></div>}
            <div className="flex flex-wrap items-end gap-4 rounded-2xl bg-cream-100 p-4">
              <label className="flex items-center gap-3 text-sm font-semibold"><Switch checked={enabled} onChange={setEnabled} label="Udhaar access" /> Access {enabled ? "on" : "off"}</label>
              <Field label="Credit limit (₹)" htmlFor="lim"><Input id="lim" className="w-36" inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} /></Field>
              <Button loading={saving} onClick={async () => {
                setSaving(true);
                try {
                  await api(`/api/admin/customers/${id}/credit`, { body: { isEnabled: enabled, limitPaise: rupeesToPaise(limit || "0") } });
                  toast.success(enabled ? "Udhaar settings saved" : "Udhaar access revoked — outstanding balance preserved");
                  load();
                } catch (e) {
                  toast.error((e as Error).message);
                } finally {
                  setSaving(false);
                }
              }}>{enabled ? <ShieldCheck className="h-4 w-4" /> : <ShieldOff className="h-4 w-4" />} Save</Button>
              {cr && cr.outstandingPaise > 0 && <Button variant="outline" onClick={() => setRepay(true)}>Record repayment</Button>}
            </div>
            {cr && <p className="text-xs text-ink-400">{cr.authorizedBy ? `Last authorised/modified by ${cr.authorizedBy.name}` : ""}{cr.authorizedAt ? ` · enabled ${fmtDateTime(cr.authorizedAt)}` : ""}{cr.revokedAt ? ` · revoked ${fmtDateTime(cr.revokedAt)}` : ""}. Ledger and debt are kept even if access is revoked.</p>}
            {cr && cr.entries.length > 0 && (
              <div className="max-h-80 overflow-y-auto rounded-2xl ring-1 ring-cream-200">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-cream-100 text-left text-[11px] uppercase tracking-wider text-ink-400"><tr><th className="px-3 py-2">When</th><th className="px-3">Entry</th><th className="px-3 text-right">Amount</th><th className="px-3 text-right">Due after</th></tr></thead>
                  <tbody className="divide-y divide-cream-200">
                    {cr.entries.map((e) => (
                      <tr key={e.id}>
                        <td className="px-3 py-2 text-xs text-ink-400">{fmtDateTime(e.createdAt)}</td>
                        <td className="px-3 text-xs"><Badge tone={e.type === "CHARGE" ? "saffron" : e.type === "REPAYMENT" ? "sage" : "neutral"}>{e.type}</Badge> {e.order ? `#${e.order.orderNumber}` : e.repaymentMode} {e.reference && <span className="text-ink-400">({e.reference})</span>} <span className="text-ink-300">{e.recordedBy?.name}</span></td>
                        <td className={cn("px-3 text-right tabular-nums", e.type === "CHARGE" ? "text-saffron-700" : "text-sage-700")}>{e.type === "CHARGE" ? "+" : "−"}{formatINR(e.amountPaise)}</td>
                        <td className="px-3 text-right tabular-nums">{formatINR(e.outstandingAfterPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader><CardTitle>Wallet</CardTitle><span className="font-display text-2xl font-semibold tabular-nums">{formatINR(c.wallet?.balancePaise ?? 0, { decimals: true })}</span></CardHeader>
          <CardBody className="space-y-4">
            <div className="grid gap-3 rounded-2xl bg-cream-100 p-4 sm:grid-cols-[120px_120px_1fr_auto] sm:items-end">
              <Field label="Type" htmlFor="dir"><Select id="dir" value={adj.direction} onChange={(e) => setAdj({ ...adj, direction: e.target.value })}><option value="CREDIT">Credit</option><option value="DEBIT">Debit</option></Select></Field>
              <Field label="Amount (₹)" htmlFor="aa"><Input id="aa" inputMode="decimal" value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value })} /></Field>
              <Field label="Reason (required)" htmlFor="ar"><Input id="ar" value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} placeholder="e.g. goodwill for delay" /></Field>
              <Button loading={adjBusy} disabled={!adj.amount || adj.reason.trim().length < 3} onClick={async () => {
                setAdjBusy(true);
                try {
                  await api(`/api/admin/customers/${id}/wallet`, { body: { direction: adj.direction, amountPaise: rupeesToPaise(adj.amount), reason: adj.reason, idempotencyKey: newIdempotencyKey() } });
                  toast.success("Wallet adjustment posted to ledger");
                  setAdj({ direction: "CREDIT", amount: "", reason: "" });
                  load();
                } catch (e) {
                  toast.error((e as Error).message);
                } finally {
                  setAdjBusy(false);
                }
              }}>Post</Button>
            </div>
            <div className="max-h-80 overflow-y-auto rounded-2xl ring-1 ring-cream-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-cream-100 text-left text-[11px] uppercase tracking-wider text-ink-400"><tr><th className="px-3 py-2">When</th><th className="px-3">Entry</th><th className="px-3 text-right">Amount</th><th className="px-3 text-right">Balance</th></tr></thead>
                <tbody className="divide-y divide-cream-200">
                  {(c.wallet?.entries ?? []).map((e) => (
                    <tr key={e.id}>
                      <td className="px-3 py-2 text-xs text-ink-400">{fmtDateTime(e.createdAt)}</td>
                      <td className="px-3 text-xs">{e.reason.replace(/_/g, " ").toLowerCase()} {e.isDemo && <DemoBadge />} <span className="font-mono text-[10px] text-ink-300">{e.entryRef}</span>{e.note && <p className="text-ink-400">{e.note}</p>}</td>
                      <td className={cn("px-3 text-right tabular-nums", e.direction === "CREDIT" ? "text-sage-700" : "")}>{e.direction === "CREDIT" ? "+" : "−"}{formatINR(e.amountPaise)}</td>
                      <td className="px-3 text-right tabular-nums">{formatINR(e.balanceAfterPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader><CardTitle>Recent orders</CardTitle></CardHeader>
        <ul className="divide-y divide-cream-200">
          {c.orders.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-2 px-5 py-3 text-sm">
              <span className="w-24 font-bold">#{o.orderNumber} <span className="font-normal text-ink-400">{o.table.label}</span></span>
              <OrderStatusBadge status={o.status} />
              {o.payment && <><Badge>{METHOD_LABEL[o.payment.method]}</Badge><PaymentStatusBadge status={o.payment.status} />{o.payment.isDemo && <DemoBadge />}</>}
              <span className="ml-auto text-xs text-ink-400">{fmtDateTime(o.createdAt)}</span>
              <span className="w-20 text-right font-semibold tabular-nums">{formatINR(o.totalPaise)}</span>
            </li>
          ))}
        </ul>
      </Card>
      <RepayDialog u={repay && cr ? { user: { id: c.id, name: c.name }, outstandingPaise: cr.outstandingPaise } : null} onClose={() => setRepay(false)} onDone={load} />
    </div>
  );
}
