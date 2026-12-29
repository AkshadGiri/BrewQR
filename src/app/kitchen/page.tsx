"use client";
import * as React from "react";
import Link from "next/link";
import { ChefHat, Volume2, VolumeX, Printer, Clock, Check, Flame, BellRing, Utensils, ListChecks, LayoutDashboard, MessageSquareWarning } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { useRealtime } from "@/lib/client/socket";
import { useAlertSound, type Tone } from "@/lib/client/sound";
import { cn, fmtTime } from "@/lib/utils";
import { Dialog } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/input";
import { Spinner } from "@/components/ui/misc";
import { LogoutButton, LiveDot } from "@/components/staff/logout";
import { ThemeToggle } from "@/components/theme-toggle";

type Item = { id: string; nameSnapshot: string; quantity: number; addOnsSnapshot: { name: string }[]; instructions: string | null; prepStatus: "PENDING" | "PREPARING" | "READY" };
type Kot = { id: string; kotNumber: number; status: "NEW" | "PREPARING" | "READY" | "SERVED"; printCount: number; createdAt: string; acceptedAt: string | null; readyAt: string | null; order: { id: string; orderNumber: number; paymentMethod: string; notes: string | null; table: { label: string }; customer: { name: string }; items: Item[] } };

const COLS = [
  { status: "NEW", title: "New", icon: Flame, accent: "bg-clay", action: "accept", label: "Accept" },
  { status: "PREPARING", title: "Preparing", icon: ChefHat, accent: "bg-saffron", action: "ready", label: "Mark ready" },
  { status: "READY", title: "Ready", icon: BellRing, accent: "bg-sage", action: "served", label: "Mark served" },
] as const;

export default function KitchenPage() {
  const [kots, setKots] = React.useState<Kot[] | null>(null);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [me, setMe] = React.useState<{ role: string } | null>(null);
  const [now, setNow] = React.useState(Date.now());
  const sound = useAlertSound("kitchen");
  // Last known status of every KOT. Sounds come from comparing each fresh list with it, so they
  // also play when live updates drop and the 15-second refresh picks up the change.
  const seen = React.useRef<Map<string, Kot["status"]> | null>(null);

  const load = React.useCallback(
    () =>
      api<{ kots: Kot[] }>("/api/kitchen/kots")
        .then((r) => {
          const prev = seen.current;
          if (prev) {
            let tone: Tone | null = null;
            for (const k of r.kots) {
              const before = prev.get(k.id);
              if (before === k.status) continue;
              if (k.status === "NEW" && !before) tone = "new";
              else if (k.status === "READY") tone = tone === "new" ? tone : "ready";
              else if (k.status === "PREPARING" && !tone) tone = "preparing";
            }
            if (tone) sound.play(tone);
          }
          seen.current = new Map(r.kots.map((k) => [k.id, k.status]));
          setKots(r.kots);
        })
        .catch((e) => toast.error(e.message)),
    [sound.play],
  );
  React.useEffect(() => {
    load();
    api<{ user: { role: string } }>("/api/auth/me").then((r) => setMe(r.user));
    const p = setInterval(load, 15000);
    const c = setInterval(() => setNow(Date.now()), 20000);
    return () => {
      clearInterval(p);
      clearInterval(c);
    };
  }, [load]);
  const live = useRealtime({
    "kot.new": (p: { kotNumber: number; table: string }) => {
      toast(`New KOT #${p.kotNumber} · ${p.table}`);
      load();
    },
    "kot.updated": () => load(),
  });

  async function act(k: Kot, action: string) {
    setBusy(k.id);
    try {
      await api(`/api/kitchen/kots/${k.id}`, { body: { action } });
      await load();
    } catch (e) {
      toast.error((e as Error).message);
      load();
    } finally {
      setBusy(null);
    }
  }

  async function cycleItem(k: Kot, i: Item) {
    const next = i.prepStatus === "PENDING" ? "PREPARING" : i.prepStatus === "PREPARING" ? "READY" : "PENDING";
    setKots((ks) => ks?.map((x) => (x.id === k.id ? { ...x, order: { ...x.order, items: x.order.items.map((y) => (y.id === i.id ? { ...y, prepStatus: next } : y)) } } : x)) ?? null);
    try {
      await api(`/api/kitchen/items/${i.id}`, { body: { status: next } });
    } catch (e) {
      toast.error((e as Error).message);
      load();
    }
  }

  async function reprint(k: Kot) {
    await api(`/api/kitchen/kots/${k.id}`, { body: { action: "reprint" } }).catch(() => {});
    const w = window.open("", "_blank", "width=380,height=600");
    if (!w) return toast.error("Allow pop-ups to print KOTs");
    const rows = k.order.items.map((i) => `<tr><td style="padding:4px 0;font-size:16px"><b>${i.quantity}×</b> ${esc(i.nameSnapshot)}${i.addOnsSnapshot.length ? `<div style="font-size:12px">+ ${esc(i.addOnsSnapshot.map((a) => a.name).join(", "))}</div>` : ""}${i.instructions ? `<div style="font-size:12px"><i>“${esc(i.instructions)}”</i></div>` : ""}</td></tr>`).join("");
    w.document.write(`<html><head><title>KOT ${k.kotNumber}</title></head><body style="font-family:monospace;width:72mm;margin:0 auto">
      <h2 style="text-align:center;margin:8px 0">KOT #${k.kotNumber}</h2>
      <p style="text-align:center;margin:0">Order #${k.order.orderNumber} · <b style="font-size:20px">${esc(k.order.table.label)}</b></p>
      <p style="text-align:center;margin:4px 0;font-size:12px">${new Date(k.createdAt).toLocaleString("en-IN")} · REPRINT</p><hr/>
      <table style="width:100%">${rows}</table>${k.order.notes ? `<hr/><p><b>NOTE:</b> ${esc(k.order.notes)}</p>` : ""}<hr/></body></html>`);
    w.document.close();
    w.focus();
    w.print();
  }

  const counts = Object.fromEntries(COLS.map((c) => [c.status, kots?.filter((k) => k.status === c.status).length ?? 0]));

  return (
    <div className="min-h-dvh bg-cream text-ink">
      <header className="sticky top-0 z-20 border-b border-cream-200 bg-cream/90 backdrop-blur">
        <div className="flex flex-wrap items-center gap-3 px-5 py-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-clay text-white"><ChefHat className="h-5 w-5" /></span>
          <div className="mr-auto">
            <h1 className="font-display text-xl font-semibold">Kitchen · Live KOTs</h1>
            <p className="text-xs text-ink-400">Only paid, cashier-approved or Udhaar-authorised orders appear here · {fmtTime(new Date(now))}</p>
          </div>
          <LiveDot on={live} />
          <button onClick={() => setMenuOpen(true)} className="inline-flex items-center gap-2 rounded-xl border border-cream-300 bg-surface px-3 py-2 text-sm font-semibold hover:bg-cream-100"><ListChecks className="h-4 w-4" /> Item availability</button>
          <button
            onClick={sound.toggle}
            aria-pressed={sound.on}
            title={sound.on ? "Mute alert sounds" : "Turn alert sounds on"}
            className={cn("inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold", sound.on ? "bg-sage text-white" : "border border-cream-300 bg-surface hover:bg-cream-100")}
          >
            {sound.on ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />} {sound.on ? "Sound on" : "Muted"}
          </button>
          {me?.role === "OWNER" && <Link href="/admin" className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold hover:bg-cream-100"><LayoutDashboard className="h-4 w-4" /> Dashboard</Link>}
          <ThemeToggle />
          <LogoutButton className="hover:bg-cream-100" />
        </div>
      </header>
      {sound.on && sound.blocked && (
        <div role="status" className="cursor-pointer bg-saffron-50 px-5 py-2 text-center text-sm font-semibold text-saffron-700">
          Tap anywhere once to allow alert sounds. Your browser blocks sound until you do.
        </div>
      )}

      {!kots ? (
        <div className="flex justify-center py-24"><Spinner /></div>
      ) : (
        <main className="grid gap-4 p-4 lg:grid-cols-3">
          {COLS.map((col) => (
            <section key={col.status} className="flex min-h-[60vh] flex-col rounded-3xl bg-cream-100/70 ring-1 ring-cream-200">
              <h2 className="flex items-center justify-between px-4 py-3">
                <span className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.15em] text-ink-500"><span className={cn("h-2.5 w-2.5 rounded-full", col.accent)} /> {col.title}</span>
                <span className="rounded-full bg-cream-200 px-2.5 py-0.5 text-sm font-bold tabular-nums">{counts[col.status]}</span>
              </h2>
              <div className="flex-1 space-y-3 px-3 pb-3">
                {kots.filter((k) => k.status === col.status).length === 0 && <p className="py-10 text-center text-sm text-ink-300">Nothing here</p>}
                {kots
                  .filter((k) => k.status === col.status)
                  .map((k) => {
                    const mins = Math.floor((now - new Date(k.createdAt).getTime()) / 60000);
                    const late = col.status !== "READY" && mins >= 15;
                    const warn = col.status !== "READY" && mins >= 10;
                    const allReady = k.order.items.every((i) => i.prepStatus === "READY");
                    return (
                      <article key={k.id} className={cn("overflow-hidden rounded-2xl bg-surface text-ink shadow-lift ring-1 ring-cream-200", col.status === "NEW" && "animate-fade-in ring-2 ring-clay", late && "ring-2 ring-berry")}>
                        <div className="flex items-start justify-between gap-2 border-b border-cream-200 px-4 py-3">
                          <div>
                            <p className="font-mono text-[11px] font-bold text-ink-400">KOT #{k.kotNumber} · Order #{k.order.orderNumber}</p>
                            <p className="font-display text-3xl font-semibold leading-none">{k.order.table.label}</p>
                          </div>
                          <div className="text-right">
                            <p className={cn("flex items-center justify-end gap-1 text-sm font-bold tabular-nums", late ? "text-berry" : warn ? "text-saffron-700" : "text-ink-500")}><Clock className="h-4 w-4" /> {mins}m</p>
                            <p className="text-[11px] text-ink-400">{fmtTime(k.createdAt)} · {k.order.paymentMethod === "UDHAAR" ? "Udhaar" : "Paid"}</p>
                          </div>
                        </div>
                        <ul className="divide-y divide-cream-200">
                          {k.order.items.map((i) => (
                            <li key={i.id}>
                              <button onClick={() => col.status !== "NEW" && cycleItem(k, i)} disabled={col.status === "NEW"} className="flex w-full items-start gap-3 px-4 py-2.5 text-left enabled:hover:bg-cream-100" title={col.status === "NEW" ? "Accept the KOT first" : "Tap to change item status"}>
                                <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 text-[10px] font-bold", i.prepStatus === "READY" ? "border-sage bg-sage text-white" : i.prepStatus === "PREPARING" ? "border-saffron bg-saffron-50 text-saffron-700" : "border-cream-300")}>
                                  {i.prepStatus === "READY" ? <Check className="h-3.5 w-3.5" /> : i.prepStatus === "PREPARING" ? <Flame className="h-3.5 w-3.5" /> : null}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className={cn("block text-[15px] font-bold", i.prepStatus === "READY" && "text-ink-400 line-through decoration-2")}><span className="tabular-nums">{i.quantity}×</span> {i.nameSnapshot}</span>
                                  {i.addOnsSnapshot.length > 0 && <span className="block text-xs font-semibold text-clay-700">+ {i.addOnsSnapshot.map((a) => a.name).join(", ")}</span>}
                                  {i.instructions && <span className="mt-0.5 block rounded bg-saffron-50 px-1.5 py-0.5 text-xs font-semibold text-saffron-700">“{i.instructions}”</span>}
                                </span>
                                {col.status !== "NEW" && <span className="text-[10px] font-bold uppercase text-ink-300">{i.prepStatus.toLowerCase()}</span>}
                              </button>
                            </li>
                          ))}
                        </ul>
                        {k.order.notes && <p className="flex items-start gap-2 border-t border-cream-200 bg-saffron-50 px-4 py-2 text-sm font-semibold text-saffron-700"><MessageSquareWarning className="mt-0.5 h-4 w-4 shrink-0" /> {k.order.notes}</p>}
                        {col.status === "READY" && <p className="border-t border-cream-200 bg-sage-50 px-4 py-2 text-xs font-semibold text-sage-700">Customer notified · ready {k.readyAt ? fmtTime(k.readyAt) : ""}</p>}
                        <div className="flex gap-2 p-3">
                          <button onClick={() => reprint(k)} className="rounded-xl border border-cream-300 px-3 text-ink-500 hover:bg-cream-100" aria-label="Reprint KOT" title={`Reprint (printed ${k.printCount}×)`}><Printer className="h-4 w-4" /></button>
                          <button
                            onClick={() => act(k, col.action)}
                            disabled={busy === k.id}
                            className={cn(
                              "flex h-12 flex-1 items-center justify-center gap-2 rounded-xl text-[15px] font-extrabold text-white transition active:scale-[0.98] disabled:opacity-60",
                              col.status === "NEW" ? "bg-clay hover:bg-clay-600" : col.status === "PREPARING" ? (allReady ? "bg-sage hover:bg-sage-700" : "bg-ink text-cream hover:bg-ink-600") : "bg-ink text-cream hover:bg-ink-600",
                            )}
                          >
                            {busy === k.id ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-r-transparent" /> : col.status === "READY" ? <Utensils className="h-5 w-5" /> : col.status === "PREPARING" ? <BellRing className="h-5 w-5" /> : <Check className="h-5 w-5" />}
                            {col.label}
                          </button>
                        </div>
                      </article>
                    );
                  })}
              </div>
            </section>
          ))}
        </main>
      )}
      <p className="px-5 pb-6 text-center text-xs text-ink-300">Tap an item to move it Pending → Preparing → Ready. Alert sounds play for new, preparing and ready orders; use the sound button to mute.</p>
      <AvailabilityDialog open={menuOpen} onClose={() => setMenuOpen(false)} />
    </div>
  );
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function AvailabilityDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [items, setItems] = React.useState<{ id: string; name: string; isAvailable: boolean; category: { name: string } }[] | null>(null);
  React.useEffect(() => {
    if (open) api<{ items: typeof items }>("/api/kitchen/menu").then((r) => setItems(r.items));
  }, [open]);
  return (
    <Dialog open={open} onClose={onClose} title="Item availability (updates the menu live)">
      <ul className="divide-y divide-cream-200 text-ink">
        {!items && <li className="flex justify-center p-8"><Spinner /></li>}
        {items?.map((i) => (
          <li key={i.id} className="flex items-center justify-between px-5 py-3">
            <div>
              <p className={cn("text-sm font-semibold", !i.isAvailable && "text-ink-400 line-through")}>{i.name}</p>
              <p className="text-xs text-ink-400">{i.category.name}</p>
            </div>
            <Switch
              checked={i.isAvailable}
              label={`${i.name} available`}
              onChange={async (v) => {
                setItems((xs) => xs?.map((x) => (x.id === i.id ? { ...x, isAvailable: v } : x)) ?? null);
                try {
                  await api(`/api/kitchen/menu/${i.id}`, { body: { isAvailable: v } });
                  toast.success(`${i.name} marked ${v ? "available" : "sold out"}`);
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
            />
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
