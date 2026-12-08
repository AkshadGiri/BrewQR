"use client";
import * as React from "react";
import { Printer, RefreshCw, Plus, ExternalLink, Download } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Switch } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/misc";

type T = { id: string; number: number; label: string; seats: number; zone: string | null; isActive: boolean; orders: number; activeOrders: number; token: string | null; scans: number; url: string | null; qr: string | null };

export default function TablesPage() {
  const [d, setD] = React.useState<{ baseUrl: string; tables: T[] } | null>(null);
  const [n, setN] = React.useState("");
  const load = React.useCallback(() => api<typeof d>("/api/admin/tables").then(setD), []);
  React.useEffect(() => {
    load();
  }, [load]);
  const isLocalhost = d?.baseUrl.includes("localhost") || d?.baseUrl.includes("127.0.0.1");

  return (
    <div>
      <PageHeader
        title="Tables & QR codes"
        sub={d ? <>QR codes point to <span className="font-mono">{d.baseUrl}</span></> : ""}
        actions={
          <>
            <Input className="h-9 w-28" placeholder="Table no." inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, ""))} aria-label="New table number" />
            <Button size="sm" variant="outline" disabled={!n} onClick={async () => { try { await api("/api/admin/tables", { body: { number: Number(n), seats: 4 } }); setN(""); load(); toast.success("Table added with a fresh QR"); } catch (e) { toast.error((e as Error).message); } }}><Plus className="h-4 w-4" /> Add table</Button>
            <Button size="sm" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print all QR cards</Button>
          </>
        }
      />
      {isLocalhost && <p className="no-print mb-4 rounded-2xl bg-saffron-50 px-4 py-3 text-sm text-saffron-700">These QR codes use <b>localhost</b>, which a phone cannot open. Open this page via your PC&apos;s network address (e.g. http://192.168.1.10:3000/admin/tables) or set <code>PUBLIC_BASE_URL</code> in .env, then print.</p>}
      {!d ? <div className="flex justify-center py-16"><Spinner /></div> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 print:grid-cols-3">
          {d.tables.map((t) => (
            <Card key={t.id} className={cn("break-inside-avoid p-4 print:shadow-none", !t.isActive && "opacity-50")}>
              <div className="flex items-start justify-between">
                <div><p className="font-display text-3xl font-semibold">Table {t.number}</p><p className="text-xs text-ink-400">{t.zone ?? "—"} · {t.seats} seats</p></div>
                <div className="no-print flex flex-col items-end gap-1">{t.activeOrders > 0 && <Badge tone="clay">{t.activeOrders} active</Badge>}<Badge>{t.scans} scans</Badge></div>
              </div>
              {t.qr && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={t.qr} alt={`QR code for table ${t.number}`} className="mx-auto my-3 aspect-square w-full max-w-[220px] rounded-xl ring-1 ring-cream-200" />
              )}
              <p className="text-center text-sm font-semibold">Scan to order &amp; pay</p>
              <p className="break-all text-center font-mono text-[10px] text-ink-300">{t.url}</p>
              <div className="no-print mt-3 flex items-center justify-between gap-1 border-t border-cream-200 pt-3">
                <label className="flex items-center gap-2 text-xs font-semibold"><Switch checked={t.isActive} label="Table active" onChange={async (v) => { await api(`/api/admin/tables/${t.id}`, { method: "PATCH", body: { isActive: v } }); load(); }} /> Active</label>
                <div className="flex gap-0.5">
                  {t.url && <a href={t.url} target="_blank" rel="noreferrer" className="rounded-lg p-2 hover:bg-cream-200" aria-label="Open table link"><ExternalLink className="h-4 w-4" /></a>}
                  {t.qr && <a href={t.qr} download={`table-${t.number}-qr.png`} className="rounded-lg p-2 hover:bg-cream-200" aria-label="Download QR"><Download className="h-4 w-4" /></a>}
                  <button className="rounded-lg p-2 hover:bg-cream-200" aria-label="Regenerate QR" title="Regenerate QR (old one stops working)" onClick={async () => { if (!confirm(`Regenerate QR for table ${t.number}? The printed QR will stop working.`)) return; await api(`/api/admin/tables/${t.id}/rotate`, { body: {} }); toast.success("New QR issued"); load(); }}><RefreshCw className="h-4 w-4" /></button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
