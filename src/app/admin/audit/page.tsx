"use client";
import * as React from "react";
import { Search, Trash2, Download, CheckCircle2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { Dialog } from "@/components/ui/dialog";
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
  const [cleanupOpen, setCleanupOpen] = React.useState(false);
  const [reload, setReload] = React.useState(0);
  React.useEffect(() => {
    const t = setTimeout(() => api<typeof d>(`/api/admin/audit?${new URLSearchParams({ q, role, page: String(page) })}`).then(setD), 200);
    return () => clearTimeout(t);
  }, [q, role, page, reload]);
  return (
    <div>
      <PageHeader
        title="Audit log"
        sub="Entries can never be edited. They can only be deleted by the owner, after a backup is downloaded."
        actions={<Button variant="outline" className="border-berry/30 text-berry" onClick={() => setCleanupOpen(true)}><Trash2 className="h-4 w-4" /> Delete logs</Button>}
      />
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
        {d && d.items.length === 0 && <p className="py-12 text-center text-sm text-ink-400">No entries.</p>}
        {d && <div className="flex items-center justify-between border-t border-cream-200 px-4 py-3 text-sm"><span className="text-ink-400">{d.total} entries</span><div className="flex items-center gap-2"><Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</Button><span>{page} / {d.pages}</span><Button size="sm" variant="outline" disabled={page >= d.pages} onClick={() => setPage(page + 1)}>Next</Button></div></div>}
      </Card>
      <CleanupDialog open={cleanupOpen} onClose={() => setCleanupOpen(false)} onDone={() => { setPage(1); setReload((x) => x + 1); }} />
    </div>
  );
}

type Range = "day" | "week" | "month" | "all";
const RANGES: { id: Range; label: string }[] = [
  { id: "day", label: "Last 24 hours" },
  { id: "week", label: "Last 7 days" },
  { id: "month", label: "Last 30 days" },
  { id: "all", label: "Everything (all logs)" },
];

function CleanupDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [range, setRange] = React.useState<Range>("day");
  const [counts, setCounts] = React.useState<Record<Range, number> | null>(null);
  const [backup, setBackup] = React.useState<{ range: Range; until: string; count: number } | null>(null);
  const [saved, setSaved] = React.useState(false);
  const [busy, setBusy] = React.useState<"backup" | "delete" | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setRange("day");
    setBackup(null);
    setSaved(false);
    setCounts(null);
    api<{ counts: Record<Range, number> }>("/api/admin/audit/cleanup").then((r) => setCounts(r.counts)).catch((e) => toast.error(e.message));
  }, [open]);

  const choose = (r: Range) => {
    setRange(r);
    setBackup(null);
    setSaved(false);
  };

  async function download() {
    setBusy("backup");
    try {
      const res = await fetch(`/api/admin/audit/export?range=${range}`, { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? "Backup failed");
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `brewqr-audit-${range}.csv`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setBackup({ range, until: res.headers.get("X-Audit-Until") ?? "", count: Number(res.headers.get("X-Audit-Count") ?? 0) });
      toast.success(`Backup downloaded: ${name}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!backup) return;
    setBusy("delete");
    try {
      const r = await api<{ deleted: number }>("/api/admin/audit/cleanup", { body: { range: backup.range, until: backup.until, expectedCount: backup.count, confirm: "DELETE" } });
      toast.success(`Deleted ${r.deleted} audit entr${r.deleted === 1 ? "y" : "ies"}`);
      onClose();
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
      setBackup(null);
      setSaved(false);
    } finally {
      setBusy(null);
    }
  }

  const n = backup?.count ?? counts?.[range] ?? 0;
  return (
    <Dialog open={open} onClose={onClose} title="Delete audit logs">
      <div className="space-y-5 p-5">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-400">1 · What to delete</p>
          <div className="space-y-2" role="radiogroup" aria-label="Logs to delete">
            {RANGES.map((r) => (
              <button key={r.id} role="radio" aria-checked={range === r.id} onClick={() => choose(r.id)} className={cn("flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left text-sm font-semibold", range === r.id ? "border-ink bg-cream-100 ring-1 ring-ink" : "border-cream-300 bg-surface hover:border-ink-300")}>
                <span>{r.label}</span>
                <span className="tabular-nums text-ink-400">{counts ? `${counts[r.id]} entries` : "…"}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-400">2 · Save a backup first</p>
          <Button variant={backup ? "outline" : "primary"} className="w-full" loading={busy === "backup"} disabled={counts?.[range] === 0} onClick={download}>
            {backup ? <CheckCircle2 className="h-4 w-4 text-sage" /> : <Download className="h-4 w-4" />} {backup ? `Backup saved (${backup.count} entries). Download again` : "Download backup (CSV)"}
          </Button>
          <p className="mt-1.5 text-xs text-ink-400">Opens in Excel or Google Sheets. Keep this file safe: deleted logs cannot be brought back.</p>
        </div>

        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-400">3 · Delete</p>
          <label className={cn("flex items-start gap-3 rounded-2xl bg-cream-100 px-4 py-3 text-sm", !backup && "opacity-50")}>
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[rgb(var(--c-berry))]" disabled={!backup} checked={saved} onChange={(e) => setSaved(e.target.checked)} />
            <span>I have saved the backup file and want to permanently delete these {n} entries.</span>
          </label>
          <Button variant="danger" size="lg" className="mt-3 w-full" disabled={!backup || !saved || backup.count === 0} loading={busy === "delete"} onClick={remove}>
            <Trash2 className="h-4 w-4" /> Delete {backup ? backup.count : n} entries
          </Button>
          <p className="mt-2 flex items-start gap-1.5 text-xs text-ink-400"><ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Only entries that are in your backup are deleted. One new entry records that you cleared the log. Payments, orders and wallet records are not touched.</p>
        </div>
      </div>
    </Dialog>
  );
}
