"use client";
import * as React from "react";
import Link from "next/link";
import { Search, XCircle } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { useRealtime } from "@/lib/client/socket";
import { fmtDateTime } from "@/lib/utils";
import { formatINR } from "@/lib/money";
import { PageHeader } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Badge, DemoBadge, OrderStatusBadge, PaymentStatusBadge, METHOD_LABEL } from "@/components/ui/badge";
import { EmptyState, Spinner } from "@/components/ui/misc";

type O = { id: string; orderNumber: number; status: string; paymentMethod: string; totalPaise: number; createdAt: string; cancelReason: string | null; table: { label: string }; customer: { name: string; phone: string | null }; kot: { kotNumber: number; status: string } | null; payment: { id: string; status: string; isDemo: boolean; txnRef: string } | null; items: { nameSnapshot: string; quantity: number }[] };

export default function OrdersPage() {
  const [q, setQ] = React.useState("");
  const [status, setStatus] = React.useState("ALL");
  const [page, setPage] = React.useState(1);
  const [d, setD] = React.useState<{ items: O[]; total: number; pages: number } | null>(null);
  const load = React.useCallback(() => api<typeof d>(`/api/admin/orders?${new URLSearchParams({ q, status, page: String(page) })}`).then(setD).catch((e) => toast.error(e.message)), [q, status, page]);
  React.useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);
  useRealtime({ "order.updated": () => load() });

  return (
    <div>
      <PageHeader title="Orders" sub="Order status, payment status and kitchen status are tracked separately" />
      <Card className="mb-4 flex flex-wrap gap-3 p-4">
        <label className="relative min-w-[220px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" /><Input className="pl-9" placeholder="Order #, customer, table (T5)" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search orders" /></label>
        <Select className="w-52" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status"><option value="ALL">All orders</option><option value="PENDING_PAYMENT">Awaiting payment</option><option value="CONFIRMED">Confirmed</option><option value="COMPLETED">Completed</option><option value="CANCELLED">Cancelled</option></Select>
      </Card>
      <Card className="overflow-hidden">
        {!d ? <div className="flex justify-center py-16"><Spinner /></div> : d.items.length === 0 ? <EmptyState title="No orders found" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-cream-100 text-left text-[11px] font-bold uppercase tracking-wider text-ink-400"><tr><th className="px-4 py-2.5">Order</th><th className="px-4">Customer</th><th className="px-4">Items</th><th className="px-4">Order</th><th className="px-4">Payment</th><th className="px-4">Kitchen</th><th className="px-4 text-right">Total</th><th /></tr></thead>
              <tbody className="divide-y divide-cream-200">
                {d.items.map((o) => (
                  <tr key={o.id} className="align-top hover:bg-cream-50">
                    <td className="px-4 py-3"><p className="font-bold">#{o.orderNumber} <span className="font-normal text-ink-400">· {o.table.label}</span></p><p className="text-xs text-ink-400">{fmtDateTime(o.createdAt)}</p></td>
                    <td className="px-4 py-3">{o.customer.name}<p className="text-xs text-ink-400">{o.customer.phone}</p></td>
                    <td className="max-w-[220px] px-4 py-3 text-xs text-ink-500">{o.items.map((i) => `${i.quantity}× ${i.nameSnapshot}`).join(", ")}</td>
                    <td className="px-4 py-3"><OrderStatusBadge status={o.status} />{o.cancelReason && <p className="mt-1 max-w-[180px] text-[11px] text-berry">{o.cancelReason}</p>}</td>
                    <td className="px-4 py-3"><div className="flex flex-wrap items-center gap-1"><Badge>{METHOD_LABEL[o.paymentMethod]}</Badge>{o.payment && <PaymentStatusBadge status={o.payment.status} />}{o.payment?.isDemo && <DemoBadge />}</div>{o.payment && <Link href={`/admin/payments?q=${o.payment.txnRef}`} className="text-[11px] text-clay underline">{o.payment.txnRef}</Link>}</td>
                    <td className="px-4 py-3">{o.kot ? <Badge tone={o.kot.status === "SERVED" ? "sage" : "sky"}>KOT #{o.kot.kotNumber} · {o.kot.status}</Badge> : <span className="text-xs text-ink-300">no KOT</span>}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatINR(o.totalPaise)}</td>
                    <td className="px-4 py-3">{o.status === "PENDING_PAYMENT" && <Button size="sm" variant="ghost" className="text-berry" onClick={async () => { const reason = prompt("Reason for cancelling this unpaid order?", "Customer left"); if (!reason) return; try { await api(`/api/orders/${o.id}/cancel`, { body: { reason } }); toast.success("Order cancelled"); load(); } catch (e) { toast.error((e as Error).message); } }}><XCircle className="h-4 w-4" /> Cancel</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {d && <div className="flex items-center justify-between border-t border-cream-200 px-4 py-3 text-sm"><span className="text-ink-400">{d.total} orders</span><div className="flex items-center gap-2"><Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</Button><span>{page} / {d.pages}</span><Button size="sm" variant="outline" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>Next</Button></div></div>}
      </Card>
    </div>
  );
}
