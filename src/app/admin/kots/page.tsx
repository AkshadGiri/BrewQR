"use client";
import * as React from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { api } from "@/lib/client/api";
import { useRealtime } from "@/lib/client/socket";
import { cn, fmtDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, Spinner } from "@/components/ui/misc";

type K = { id: string; kotNumber: number; status: string; printCount: number; createdAt: string; acceptedAt: string | null; readyAt: string | null; servedAt: string | null; order: { orderNumber: number; status: string; paymentMethod: string; notes: string | null; table: { label: string }; customer: { name: string }; items: { id: string; nameSnapshot: string; quantity: number; prepStatus: string }[] } };
const mins = (a: string, b: string | null) => (b ? Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000) : null);

export default function KotsPage() {
  const [status, setStatus] = React.useState("ALL");
  const [items, setItems] = React.useState<K[] | null>(null);
  const load = React.useCallback(() => api<{ items: K[] }>(`/api/admin/kots?status=${status}`).then((r) => setItems(r.items)), [status]);
  React.useEffect(() => {
    load();
  }, [load]);
  useRealtime({ "kot.new": () => load(), "kot.updated": () => load() });
  return (
    <div>
      <PageHeader title="Kitchen order tickets" sub="KOTs are generated only after payment or credit authorisation succeeds" actions={<Link href="/kitchen"><Button size="sm" variant="outline"><ExternalLink className="h-4 w-4" /> Open kitchen display</Button></Link>} />
      <div className="mb-4 flex flex-wrap gap-2">
        {["ALL", "NEW", "PREPARING", "READY", "SERVED"].map((s) => <button key={s} onClick={() => setStatus(s)} className={cn("rounded-full border px-4 py-1.5 text-xs font-bold", status === s ? "border-ink bg-ink text-cream-50" : "border-cream-300 bg-surface")}>{s}</button>)}
      </div>
      {!items ? <div className="flex justify-center py-16"><Spinner /></div> : items.length === 0 ? <Card><EmptyState title="No KOTs" /></Card> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((k) => (
            <Card key={k.id} className="p-4">
              <div className="flex items-start justify-between">
                <div><p className="font-mono text-xs text-ink-400">KOT #{k.kotNumber} · Order #{k.order.orderNumber}</p><p className="font-display text-2xl font-semibold">{k.order.table.label} <span className="text-sm font-normal text-ink-400">{k.order.customer.name}</span></p></div>
                <Badge tone={k.status === "SERVED" ? "sage" : k.status === "READY" ? "sky" : k.status === "NEW" ? "clay" : "saffron"}>{k.status}</Badge>
              </div>
              <ul className="mt-2 space-y-0.5 text-sm">{k.order.items.map((i) => <li key={i.id} className="flex justify-between"><span>{i.quantity}× {i.nameSnapshot}</span><span className="text-[10px] font-bold uppercase text-ink-300">{i.prepStatus}</span></li>)}</ul>
              {k.order.notes && <p className="mt-2 rounded-lg bg-saffron-50 px-2 py-1 text-xs">{k.order.notes}</p>}
              <p className="mt-3 text-[11px] text-ink-400">{fmtDateTime(k.createdAt)} · accept {mins(k.createdAt, k.acceptedAt) ?? "–"}m · ready {mins(k.createdAt, k.readyAt) ?? "–"}m · served {mins(k.createdAt, k.servedAt) ?? "–"}m · printed {k.printCount}×</p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
