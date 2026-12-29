"use client";
import * as React from "react";
import { useSearchParams } from "next/navigation";
import { Download, Search, RotateCcw, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { api, newIdempotencyKey } from "@/lib/client/api";
import { cn, fmtDateTime } from "@/lib/utils";
import { formatINR } from "@/lib/money";
import { PageHeader } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Textarea, Field } from "@/components/ui/input";
import { Badge, DemoBadge, PaymentStatusBadge, METHOD_LABEL } from "@/components/ui/badge";
import { EmptyState, Spinner } from "@/components/ui/misc";

type Row = { id: string; txnRef: string; purpose: string; method: string; provider: string | null; status: string; amountPaise: number; isDemo: boolean; counterMode: string | null; createdAt: string; customerName: string; order: { orderNumber: number; table: { label: string } } | null; decidedBy: { name: string } | null };

export default function PaymentsPage() {
  return (
    <React.Suspense fallback={<Spinner />}>
      <Payments />
    </React.Suspense>
  );
}

function Payments() {
  const sp = useSearchParams();
  const [f, setF] = React.useState({ q: sp.get("q") ?? "", method: "ALL", status: sp.get("status") ?? "ALL", purpose: "ALL", from: "", to: "" });
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<{ items: Row[]; total: number; pages: number; sumPaise: number } | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  const qs = React.useMemo(() => new URLSearchParams({ ...f, page: String(page) }).toString(), [f, page]);

  const load = React.useCallback(() => api<typeof data>(`/api/admin/payments?${qs}`).then(setData).catch((e) => toast.error(e.message)), [qs]);
  React.useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setPage(1);
    setF({ ...f, [k]: e.target.value });
  };

  return (
    <div>
      <PageHeader title="Payments & transactions" sub="Every order payment and wallet top-up, with full audit trail" actions={<a href={`/api/admin/payments/export?${qs}`}><Button variant="outline" size="sm"><Download className="h-4 w-4" /> Export CSV</Button></a>} />
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6">
        <label className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <Input className="pl-9" placeholder="Txn ref, gateway id, order #" value={f.q} onChange={set("q")} aria-label="Search" />
        </label>
        <Select value={f.method} onChange={set("method")} aria-label="Method"><option value="ALL">All methods</option><option value="UPI">UPI</option><option value="WALLET">Wallet</option><option value="COUNTER">Counter (cash · card · UPI QR)</option><option value="UDHAAR">Udhaar</option></Select>
        <Select value={f.status} onChange={set("status")} aria-label="Status"><option value="ALL">All statuses</option>{["INITIATED", "PENDING", "AUTHORIZED", "PAID", "FAILED", "REJECTED", "REFUND_PENDING", "REFUNDED"].map((s) => <option key={s}>{s}</option>)}</Select>
        <Select value={f.purpose} onChange={set("purpose")} aria-label="Purpose"><option value="ALL">Orders + top-ups</option><option value="ORDER">Orders</option><option value="WALLET_TOPUP">Wallet top-ups</option></Select>
        <div className="flex gap-2"><Input type="date" value={f.from} onChange={set("from")} aria-label="From" /><Input type="date" value={f.to} onChange={set("to")} aria-label="To" /></div>
      </Card>

      <Card className="overflow-hidden">
        {!data ? <div className="flex justify-center py-16"><Spinner /></div> : data.items.length === 0 ? <EmptyState title="No transactions match" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-cream-100 text-left text-[11px] font-bold uppercase tracking-wider text-ink-400">
                <tr><th className="px-4 py-2.5">Txn</th><th className="px-4">When</th><th className="px-4">Order</th><th className="px-4">Customer</th><th className="px-4">Method</th><th className="px-4">Status</th><th className="px-4 text-right">Amount</th></tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {data.items.map((r) => (
                  <tr key={r.id} onClick={() => setOpen(r.id)} className="cursor-pointer hover:bg-cream-50">
                    <td className="px-4 py-3"><span className="font-mono text-xs">{r.txnRef}</span> {r.isDemo && <DemoBadge className="ml-1" />}</td>
                    <td className="px-4 text-xs text-ink-500">{fmtDateTime(r.createdAt)}</td>
                    <td className="px-4">{r.order ? <>#{r.order.orderNumber} <span className="text-ink-400">· {r.order.table.label}</span></> : <Badge tone="sky">Wallet top-up</Badge>}</td>
                    <td className="px-4">{r.customerName}</td>
                    <td className="px-4">{METHOD_LABEL[r.method]}{r.counterMode ? ` · ${r.counterMode}` : ""}{r.provider && <span className="ml-1 text-[10px] font-bold text-ink-300">{r.provider}</span>}</td>
                    <td className="px-4"><PaymentStatusBadge status={r.status} /></td>
                    <td className="px-4 text-right font-semibold tabular-nums">{formatINR(r.amountPaise, { decimals: true })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <div className="flex items-center justify-between border-t border-cream-200 px-4 py-3 text-sm">
            <span className="text-ink-400">{data.total} transactions · {formatINR(data.sumPaise)} total (all statuses)</span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
              <span className="tabular-nums">{page} / {data.pages}</span>
              <Button size="sm" variant="outline" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        )}
      </Card>
      <PaymentDrawer id={open} onClose={() => setOpen(null)} onChanged={load} />
    </div>
  );
}

type Detail = {
  payment: Row & { providerOrderId: string | null; providerPaymentId: string | null; cardReference: string | null; rejectionReason: string | null; failureReason: string | null; paidAt: string | null; decidedAt: string | null; history: { id: string; fromStatus: string | null; toStatus: string; source: string; note: string | null; createdAt: string; actor: { name: string; role: string } | null }[]; attempts: { id: string; status: string; providerOrderId: string; providerPaymentId: string | null; amountPaise: number | null; source: string; errorDescription: string | null; createdAt: string }[]; refunds: { id: string; refundRef: string; status: string; amountPaise: number; reason: string; initiatedBy: { name: string } | null; createdAt: string }[]; walletEntries: { id: string; entryRef: string; direction: string; reason: string; amountPaise: number; balanceAfterPaise: number; createdAt: string }[]; order: { id: string; status: string; orderNumber: number; items: { nameSnapshot: string; quantity: number; lineTotalPaise: number }[]; kot: { kotNumber: number; status: string } | null } | null };
  customer: { name: string; phone: string | null } | null;
  creditEntries: { id: string; entryRef: string; type: string; amountPaise: number; outstandingAfterPaise: number; createdAt: string }[];
  audit: { id: string; action: string; actorRole: string; createdAt: string; actor: { name: string } | null }[];
};

function PaymentDrawer({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = React.useState<Detail | null>(null);
  const [refundOpen, setRefundOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => id && api<Detail>(`/api/admin/payments/${id}`).then(setD).catch((e) => toast.error(e.message)), [id]);
  React.useEffect(() => {
    setD(null);
    setRefundOpen(false);
    setReason("");
    load();
  }, [load]);
  if (!id) return null;
  const p = d?.payment;
  const refundable = p && p.purpose === "ORDER" && ((p.status === "PAID" && p.method !== "UDHAAR") || (p.status === "AUTHORIZED" && p.method === "UDHAAR"));
  const reconcilable = p && p.method === "UPI" && ["PENDING", "AUTHORIZED", "FAILED", "INITIATED"].includes(p.status);

  return (
    <Dialog open onClose={onClose} wide title={p ? <span className="flex items-center gap-2"><span className="font-mono text-sm">{p.txnRef}</span> {p.isDemo && <DemoBadge />}<PaymentStatusBadge status={p.status} /></span> : "Loading…"}>
      {!d || !p ? <div className="flex justify-center p-10"><Spinner /></div> : (
        <div className="grid gap-5 p-5 md:grid-cols-2">
          <div className="space-y-4">
            <section className="rounded-2xl bg-surface p-4 ring-1 ring-cream-200">
              <p className="font-display text-3xl font-semibold tabular-nums">{formatINR(p.amountPaise, { decimals: true })}</p>
              <dl className="mt-3 grid grid-cols-[110px_1fr] gap-y-1.5 text-sm">
                <dt className="text-ink-400">Purpose</dt><dd>{p.purpose === "ORDER" ? `Order #${p.order?.orderNumber}` : "Wallet top-up"}</dd>
                <dt className="text-ink-400">Customer</dt><dd>{d.customer?.name} <span className="text-ink-400">{d.customer?.phone}</span></dd>
                <dt className="text-ink-400">Method</dt><dd>{METHOD_LABEL[p.method]} {p.counterMode && `· ${p.counterMode}`} {p.cardReference && `(${p.cardReference})`}</dd>
                {p.provider && <><dt className="text-ink-400">Gateway</dt><dd>{p.provider}{p.isDemo && " (simulated)"}</dd></>}
                {p.providerOrderId && <><dt className="text-ink-400">Gateway order</dt><dd className="break-all font-mono text-xs">{p.providerOrderId}</dd></>}
                {p.providerPaymentId && <><dt className="text-ink-400">Gateway pay id</dt><dd className="break-all font-mono text-xs">{p.providerPaymentId}</dd></>}
                {p.decidedBy && <><dt className="text-ink-400">Decided by</dt><dd>{p.decidedBy.name} · {p.decidedAt && fmtDateTime(p.decidedAt)}</dd></>}
                {p.rejectionReason && <><dt className="text-ink-400">Rejection</dt><dd className="text-berry">{p.rejectionReason}</dd></>}
                {p.failureReason && <><dt className="text-ink-400">Failure</dt><dd className="text-berry">{p.failureReason}</dd></>}
                {p.paidAt && <><dt className="text-ink-400">Paid at</dt><dd>{fmtDateTime(p.paidAt)}</dd></>}
                {p.order && <><dt className="text-ink-400">Order / KOT</dt><dd>{p.order.status} {p.order.kot && `· KOT #${p.order.kot.kotNumber} ${p.order.kot.status}`}</dd></>}
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                {refundable && <Button size="sm" variant="danger" onClick={() => setRefundOpen(true)}><RotateCcw className="h-4 w-4" /> {p.method === "UDHAAR" ? "Reverse Udhaar" : "Refund"}</Button>}
                {reconcilable && (
                  <Button size="sm" variant="outline" onClick={async () => {
                    try {
                      const r = await api<{ status: string }>(`/api/payments/${p.id}/reconcile`, { body: {} });
                      toast.success(`Gateway says: ${r.status}`);
                      load();
                      onChanged();
                    } catch (e) {
                      toast.error((e as Error).message);
                    }
                  }}><RefreshCw className="h-4 w-4" /> Reconcile with gateway</Button>
                )}
              </div>
              {refundOpen && (
                <div className="mt-4 space-y-3 rounded-2xl bg-berry-50 p-4">
                  <Field label="Refund reason (required)" htmlFor="rr"><Textarea id="rr" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Item unavailable after payment" /></Field>
                  <p className="text-xs text-ink-500">{p.method === "WALLET" ? "Amount returns to the customer's wallet (reversal ledger entry)." : p.method === "UPI" ? "A refund is requested at the payment gateway." : p.method === "COUNTER" ? "Record that cash/card was returned at the counter." : "Outstanding Udhaar is reduced; any already-repaid part goes to the wallet."} Not-yet-served orders are cancelled.</p>
                  <Button variant="danger" className="w-full" disabled={reason.trim().length < 3} loading={busy} onClick={async () => {
                    setBusy(true);
                    try {
                      const r = await api<{ paymentStatus: string }>(`/api/admin/payments/${p.id}/refund`, { body: { reason, idempotencyKey: newIdempotencyKey() } });
                      toast.success(`Refund done · payment ${r.paymentStatus}`);
                      setRefundOpen(false);
                      load();
                      onChanged();
                    } catch (e) {
                      toast.error((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}>Confirm full refund · {formatINR(p.amountPaise)}</Button>
                </div>
              )}
            </section>
            {p.order && (
              <section className="rounded-2xl bg-surface p-4 ring-1 ring-cream-200">
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-400">Items</h4>
                {p.order.items.map((i, k) => <p key={k} className="flex justify-between text-sm"><span>{i.quantity}× {i.nameSnapshot}</span><span className="tabular-nums">{formatINR(i.lineTotalPaise)}</span></p>)}
              </section>
            )}
            {(p.walletEntries.length > 0 || d.creditEntries.length > 0 || p.refunds.length > 0) && (
              <section className="rounded-2xl bg-surface p-4 ring-1 ring-cream-200">
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-400">Ledger entries</h4>
                <ul className="space-y-1.5 text-sm">
                  {p.walletEntries.map((e) => <li key={e.id} className="flex justify-between"><span><Badge tone={e.direction === "CREDIT" ? "sage" : "clay"}>{e.direction}</Badge> wallet · {e.reason.toLowerCase()} <span className="font-mono text-[10px] text-ink-300">{e.entryRef}</span></span><span className="tabular-nums">{formatINR(e.amountPaise)}</span></li>)}
                  {d.creditEntries.map((e) => <li key={e.id} className="flex justify-between"><span><Badge tone="saffron">{e.type}</Badge> udhaar <span className="font-mono text-[10px] text-ink-300">{e.entryRef}</span></span><span className="tabular-nums">{formatINR(e.amountPaise)}</span></li>)}
                  {p.refunds.map((r) => <li key={r.id} className="flex justify-between"><span><Badge tone="berry">REFUND {r.status}</Badge> {r.reason} · {r.initiatedBy?.name ?? "system"}</span><span className="tabular-nums">{formatINR(r.amountPaise)}</span></li>)}
                </ul>
              </section>
            )}
          </div>
          <div className="space-y-4">
            <section className="rounded-2xl bg-surface p-4 ring-1 ring-cream-200">
              <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-ink-400">Status history</h4>
              <ol className="relative space-y-3 border-l-2 border-cream-200 pl-4">
                {p.history.map((h) => (
                  <li key={h.id} className="relative text-sm">
                    <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-clay ring-4 ring-white" />
                    <p className="font-semibold">{h.fromStatus ? `${h.fromStatus} → ` : ""}{h.toStatus}</p>
                    <p className="text-xs text-ink-400">{fmtDateTime(h.createdAt)} · {h.actor ? `${h.actor.name} (${h.actor.role.toLowerCase()})` : h.source.toLowerCase()}{h.note ? ` — ${h.note}` : ""}</p>
                  </li>
                ))}
              </ol>
            </section>
            {p.attempts.length > 0 && (
              <section className="rounded-2xl bg-surface p-4 ring-1 ring-cream-200">
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-400">Gateway attempts</h4>
                <ul className="space-y-2 text-xs">
                  {p.attempts.map((a) => (
                    <li key={a.id} className="rounded-xl bg-cream-50 px-3 py-2">
                      <p className="flex justify-between font-semibold"><span className={cn(a.status === "CAPTURED" ? "text-sage-700" : ["FAILED", "SIGNATURE_INVALID", "AMOUNT_MISMATCH"].includes(a.status) ? "text-berry" : "")}>{a.status}</span><span className="text-ink-400">{a.source.toLowerCase()} · {fmtDateTime(a.createdAt)}</span></p>
                      <p className="break-all font-mono text-[10px] text-ink-400">{a.providerPaymentId ?? a.providerOrderId}{a.amountPaise !== null && ` · ${formatINR(a.amountPaise)}`}</p>
                      {a.errorDescription && <p className="text-berry">{a.errorDescription}</p>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="rounded-2xl bg-surface p-4 ring-1 ring-cream-200">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-400">Audit</h4>
              <ul className="space-y-1 text-xs">
                {d.audit.map((a) => <li key={a.id} className="flex justify-between gap-2"><span className="font-mono">{a.action}</span><span className="text-ink-400">{a.actor?.name ?? a.actorRole} · {fmtDateTime(a.createdAt)}</span></li>)}
              </ul>
            </section>
          </div>
        </div>
      )}
    </Dialog>
  );
}
