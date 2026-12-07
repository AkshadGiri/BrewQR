"use client";
import * as React from "react";
import { Search } from "lucide-react";
import { api } from "@/lib/client/api";
import { fmtDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/misc";

type A = { id: string; action: string; actorRole: string; entityType: string; entityId: string; metadata: Record<string, unknown>; ip: string | null; createdAt: string; actor: { name: string } | null };

export default function AuditPage() {
  const [q, setQ] = React.useState("");
  const [role, setRole] = React.useState("ALL");
  const [page, setPage] = React.useState(1);
  const [d, setD] = React.useState<{ items: A[]; total: number; pages: number } | null>(null);
  React.useEffect(() => {
    const t = setTimeout(() => api<typeof d>(`/api/admin/audit?${new URLSearchParams({ q, role, page: String(page) })}`).then(setD), 200);
    return () => clearTimeout(t);
  }, [q, role, page]);
  return (
    <div>
      <PageHeader title="Audit log" sub="Append-only: the database rejects any UPDATE or DELETE on this table" />
      <Card className="mb-4 flex flex-wrap gap-3 p-4">
        <label className="relative min-w-[220px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" /><Input className="pl-9" placeholder="Action (e.g. REFUND, UDHAAR) or entity id" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Search audit" /></label>
        <Select className="w-44" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }} aria-label="Actor role"><option value="ALL">All actors</option><option>OWNER</option><option>CASHIER</option><option>KITCHEN</option><option>CUSTOMER</option><option>SYSTEM</option><option>WEBHOOK</option><option>RECONCILE</option></Select>
      </Card>
      <Card className="overflow-hidden">
        {!d ? <div className="flex justify-center py-16"><Spinner /></div> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-sm">
              <thead className="bg-cream-100 text-left text-[11px] font-bold uppercase tracking-wider text-ink-400"><tr><th className="px-4 py-2.5">When</th><th className="px-4">Actor</th><th className="px-4">Action</th><th className="px-4">Entity</th><th className="px-4">Details</th></tr></thead>
              <tbody className="divide-y divide-cream-200">
                {d.items.map((a) => (
                  <tr key={a.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-400">{fmtDateTime(a.createdAt)}</td>
                    <td className="px-4 py-2.5">{a.actor?.name ?? "—"} <Badge className="ml-1">{a.actorRole}</Badge></td>
                    <td className="px-4 py-2.5 font-mono text-xs font-bold">{a.action}</td>
                    <td className="px-4 py-2.5 text-xs">{a.entityType}<p className="font-mono text-[10px] text-ink-300">{a.entityId}</p></td>
                    <td className="max-w-[360px] px-4 py-2.5"><code className="block truncate text-[11px] text-ink-500" title={JSON.stringify(a.metadata)}>{JSON.stringify(a.metadata)}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {d && <div className="flex items-center justify-between border-t border-cream-200 px-4 py-3 text-sm"><span className="text-ink-400">{d.total} entries</span><div className="flex items-center gap-2"><Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</Button><span>{page} / {d.pages}</span><Button size="sm" variant="outline" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>Next</Button></div></div>}
      </Card>
    </div>
  );
}
