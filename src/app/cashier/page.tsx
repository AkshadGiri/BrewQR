"use client";
import * as React from "react";
import Link from "next/link";
import { Banknote, CreditCard, QrCode, Check, X, Volume2, VolumeX, Clock, HandCoins, History, NotebookPen, LayoutDashboard } from "lucide-react";
import { toast } from "sonner";
import { api, newIdempotencyKey } from "@/lib/client/api";
import { useRealtime } from "@/lib/client/socket";
import { useAlertSound } from "@/lib/client/sound";
import { cn, fmtTime, timeAgo } from "@/lib/utils";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Textarea, Select, Field } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState, Spinner } from "@/components/ui/misc";
import { LogoutButton, LiveDot } from "@/components/staff/logout";
import { ThemeToggle } from "@/components/theme-toggle";
import { RepayDialog } from "@/components/staff/repay-dialog";

type Pending = { id: string; txnRef: string; amountPaise: number; counterMode: "CASH" | "CARD" | "UPI" | null; createdAt: string; order: { id: string; orderNumber: number; table: { label: string }; customer: { name: string; phone: string | null }; items: { nameSnapshot: string; quantity: number }[] } };
type Recent = { id: string; status: string; amountPaise: number; counterMode: string | null; cardReference: string | null; rejectionReason: string | null; decidedAt: string; decidedBy: { name: string } | null; order: { orderNumber: number; table: { label: string }; customer: { name: string } } };
type Udhaar = { id: string; outstandingPaise: number; limitPaise: number; isEnabled: boolean; user: { id: string; name: string; phone: string | null } };

const REJECT_REASONS = ["Customer left without paying", "Payment not received", "UPI payment not received", "Card declined", "Duplicate order", "Customer changed mind"];

export default function CashierPage() {
  const [pending, setPending] = React.useState<Pending[] | null>(null);
  const [recent, setRecent] = React.useState<{ items: Recent[]; udhaar: Udhaar[] } | null>(null);
  const [approve, setApprove] = React.useState<Pending | null>(null);
  const [reject, setReject] = React.useState<Pending | null>(null);
  const [repay, setRepay] = React.useState<Udhaar | null>(null);
  const [me, setMe] = React.useState<{ name: string; role: string } | null>(null);
  const [, tick] = React.useState(0);
  const sound = useAlertSound("cashier");

  const load = React.useCallback(() => {
    api<{ items: Pending[] }>("/api/cashier/pending").then((r) => setPending(r.items)).catch((e) => toast.error(e.message));
    api<{ items: Recent[]; udhaar: Udhaar[] }>("/api/cashier/recent").then(setRecent).catch(() => {});
  }, []);
  React.useEffect(() => {
    load();
    api<{ user: { name: string; role: string } }>("/api/auth/me").then((r) => setMe(r.user));
    const poll = setInterval(load, 15000);
    const t = setInterval(() => tick((x) => x + 1), 30000);
    return () => {
      clearInterval(poll);
      clearInterval(t);
    };
  }, [load]);
  const live = useRealtime({
    "payment.pending": (p: { orderNumber: number; table: string; amountPaise: number; counterMode?: string | null }) => {
      sound.play("new");
      toast(`${p.counterMode === "UPI" ? "UPI QR payment to confirm" : "New counter payment"} · #${p.orderNumber} · ${p.table}`, { description: formatINR(p.amountPaise) });
      load();
    },
    "payment.updated": () => load(),
    "order.updated": () => load(),
  });

  React.useEffect(() => {
    document.title = pending?.length ? `(${pending.length}) Cashier · BrewQR` : "Cashier · BrewQR";
  }, [pending?.length]);

  return (
    <div className="min-h-dvh bg-cream">
      <header className="sticky top-0 z-20 border-b border-cream-200 bg-cream/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-5 py-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink text-cream-50"><HandCoins className="h-5 w-5" /></span>
          <div className="mr-auto">
            <h1 className="flex items-center gap-2 font-display text-xl font-semibold">
              Pending payments
              {!!pending?.length && <span className="flex h-6 min-w-6 animate-pulse2 items-center justify-center rounded-full bg-clay px-2 text-xs font-bold text-white">{pending.length} waiting</span>}
            </h1>
            <p className="text-xs text-ink-400">{me ? `${me.name} · ${me.role.toLowerCase()}` : "…"} · every action is logged with your name and time</p>
          </div>
          <LiveDot on={live} />
          <Button variant={sound.on ? "success" : "outline"} size="sm" onClick={sound.toggle} aria-pressed={sound.on} title={sound.blocked && sound.on ? "Tap anywhere once to allow sound" : undefined}>
            {sound.on ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />} {sound.on ? "Sound on" : "Muted"}
          </Button>
          {me?.role === "OWNER" && <Link href="/admin" className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold hover:bg-black/5"><LayoutDashboard className="h-4 w-4" /> Dashboard</Link>}
          <ThemeToggle />
          <LogoutButton />
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-5 px-5 py-5 lg:grid-cols-[1fr_340px]">
        <section className="overflow-hidden rounded-3xl border border-cream-200 bg-surface shadow-card">
          <div className="hidden grid-cols-[90px_70px_1fr_110px_90px_210px] gap-3 border-b border-cream-200 bg-cream-100 px-5 py-2.5 text-[11px] font-bold uppercase tracking-wider text-ink-400 md:grid">
            <span>Order #</span><span>Table</span><span>Customer · items</span><span className="text-right">Amount</span><span>Waiting</span><span className="text-right">Action</span>
          </div>
          {!pending ? (
            <div className="flex justify-center py-16"><Spinner /></div>
          ) : pending.length === 0 ? (
            <EmptyState icon={<Check className="h-6 w-6" />} title="All clear" body="New cash, card and UPI QR payments appear here instantly, with a chime if sound is on." />
          ) : (
            <ul className="divide-y divide-cream-200">
              {pending.map((p) => {
                const mins = Math.floor((Date.now() - new Date(p.createdAt).getTime()) / 60000);
                return (
                  <li key={p.id} className="grid grid-cols-2 items-center gap-3 px-5 py-4 md:grid-cols-[90px_70px_1fr_110px_90px_210px]">
                    <span className="font-display text-xl font-semibold">#{p.order.orderNumber}</span>
                    <span className="justify-self-end md:justify-self-start"><Badge tone="dark" className="text-sm">{p.order.table.label}</Badge></span>
                    <div className="col-span-2 min-w-0 md:col-span-1">
                      <p className="truncate text-sm font-bold">{p.order.customer.name}</p>
                      <p className="truncate text-xs text-ink-400">{p.order.items.map((i) => `${i.quantity}× ${i.nameSnapshot}`).join(", ")}</p>
                      {p.counterMode === "UPI" && <Badge tone="sky" className="mt-1"><QrCode className="mr-1 h-3 w-3" />UPI QR · verify</Badge>}
                    </div>
                    <span className="text-lg font-bold tabular-nums md:text-right">{formatINR(p.amountPaise, { decimals: true })}</span>
                    <span className={cn("flex items-center gap-1 justify-self-end text-xs font-semibold md:justify-self-start", mins >= 5 ? "text-berry" : "text-ink-400")}><Clock className="h-3.5 w-3.5" /> {mins < 1 ? "just now" : `${mins} min`}</span>
                    <div className="col-span-2 flex gap-2 md:col-span-1 md:justify-end">
                      <Button variant="success" className="flex-1 md:flex-none" onClick={() => setApprove(p)}><Check className="h-4 w-4" /> Approve</Button>
                      <Button variant="outline" className="flex-1 border-berry/30 text-berry md:flex-none" onClick={() => setReject(p)}><X className="h-4 w-4" /> Reject</Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="border-t border-cream-200 bg-cream-50 px-5 py-3 text-xs text-ink-400">
            On approve: choose Cash, Card or UPI. For UPI, first check that the money reached the cafe UPI app (amount and order number). The KOT is sent to the kitchen immediately. On reject: a reason is required, the customer is notified and no KOT is created.
          </p>
        </section>

        <aside className="space-y-5">
          <section className="rounded-3xl border border-cream-200 bg-surface shadow-card">
            <h2 className="flex items-center gap-2 border-b border-cream-200 px-5 py-3.5 text-sm font-bold"><History className="h-4 w-4" /> Recently handled</h2>
            <ul className="max-h-[420px] divide-y divide-cream-200 overflow-y-auto">
              {recent?.items.length === 0 && <li className="px-5 py-6 text-center text-sm text-ink-400">Nothing yet today.</li>}
              {recent?.items.map((r) => (
                <li key={r.id} className="px-5 py-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-bold">#{r.order.orderNumber} · {r.order.table.label}</span>
                    <span className="font-semibold tabular-nums">{formatINR(r.amountPaise)}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-ink-400">
                    {r.status === "PAID" ? <span className="font-semibold text-sage-700">Approved · {r.counterMode}{r.cardReference ? ` (${r.cardReference})` : ""}</span> : r.status === "REJECTED" ? <span className="font-semibold text-berry">Rejected · {r.rejectionReason}</span> : <span>{r.status}</span>}
                    {" "}by {r.decidedBy?.name} at {fmtTime(r.decidedAt)}
                  </p>
                </li>
              ))}
            </ul>
          </section>
          <section className="rounded-3xl border border-cream-200 bg-surface shadow-card">
            <h2 className="flex items-center gap-2 border-b border-cream-200 px-5 py-3.5 text-sm font-bold"><NotebookPen className="h-4 w-4" /> Udhaar repayments at counter</h2>
            <ul className="divide-y divide-cream-200">
              {recent?.udhaar.length === 0 && <li className="px-5 py-6 text-center text-sm text-ink-400">No outstanding balances.</li>}
              {recent?.udhaar.map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{u.user.name} {!u.isEnabled && <Badge tone="berry" className="ml-1">revoked</Badge>}</p>
                    <p className="text-xs text-ink-400">Outstanding <b className="tabular-nums text-ink">{formatINR(u.outstandingPaise)}</b></p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setRepay(u)}>Record</Button>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </main>

      <ApproveDialog p={approve} me={me?.name} onClose={() => setApprove(null)} onDone={load} />
      <RejectDialog p={reject} onClose={() => setReject(null)} onDone={load} />
      <RepayDialog u={repay} onClose={() => setRepay(null)} onDone={load} />
    </div>
  );
}

function ApproveDialog({ p, me, onClose, onDone }: { p: Pending | null; me?: string; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = React.useState<"CASH" | "CARD" | "UPI">("CASH");
  const [ref, setRef] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    setMode(p?.counterMode === "UPI" ? "UPI" : "CASH");
    setRef("");
  }, [p]);
  if (!p) return null;
  return (
    <Dialog open onClose={onClose} title={`Approve order #${p.order.orderNumber}`}>
      <div className="space-y-5 p-5">
        <div className="rounded-2xl bg-cream-100 p-4 text-center">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Collect from {p.order.customer.name} · {p.order.table.label}</p>
          <p className="mt-1 font-display text-4xl font-semibold tabular-nums">{formatINR(p.amountPaise, { decimals: true })}</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(["CASH", "CARD", "UPI"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={cn("flex flex-col items-center gap-1.5 rounded-2xl border-2 py-4 text-sm font-bold", mode === m ? "border-ink bg-cream-100" : "border-cream-300")}>
              {m === "CASH" ? <Banknote className="h-6 w-6" /> : m === "CARD" ? <CreditCard className="h-6 w-6" /> : <QrCode className="h-6 w-6" />} {m === "CASH" ? "Cash" : m === "CARD" ? "Card" : "UPI"}
            </button>
          ))}
        </div>
        {mode === "UPI" && <p className="rounded-xl bg-saffron-50 px-3 py-2 text-xs font-semibold text-saffron-700">Approve only after you see {formatINR(p.amountPaise, { decimals: true })} received in the cafe UPI app or bank SMS.</p>}
        {mode === "CARD" && <Field label="Card / POS reference (optional)" htmlFor="ref"><Input id="ref" value={ref} maxLength={40} onChange={(e) => setRef(e.target.value)} placeholder="e.g. last 4 digits or POS slip no." /></Field>}
        {mode === "UPI" && <Field label="UPI reference / UTR (optional)" htmlFor="ref"><Input id="ref" value={ref} maxLength={40} onChange={(e) => setRef(e.target.value)} placeholder="12-digit UTR or last 4 digits" /></Field>}
        <p className="text-xs text-ink-400">Will be recorded as received by <b>{me}</b> at {fmtTime(new Date())}.</p>
        <Button
          variant="success"
          size="lg"
          className="w-full"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await api<{ kotNumber: number | null }>(`/api/cashier/payments/${p.id}/approve`, { body: { mode, cardReference: ref || undefined } });
              toast.success(`Approved · KOT #${r.kotNumber} sent to kitchen`);
              onClose();
              onDone();
            } catch (e) {
              toast.error((e as Error).message);
              onDone();
            } finally {
              setBusy(false);
            }
          }}
        >
          <Check className="h-5 w-5" /> {formatINR(p.amountPaise)} received by {mode === "UPI" ? "UPI" : mode.toLowerCase()}
        </Button>
      </div>
    </Dialog>
  );
}

function RejectDialog({ p, onClose, onDone }: { p: Pending | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => setReason(""), [p]);
  if (!p) return null;
  return (
    <Dialog open onClose={onClose} title={`Reject order #${p.order.orderNumber}`}>
      <div className="space-y-4 p-5">
        <p className="text-sm text-ink-500">The order will be cancelled and {p.order.customer.name} notified. No KOT will be created.</p>
        <div className="flex flex-wrap gap-2">
          {REJECT_REASONS.map((r) => (
            <button key={r} onClick={() => setReason(r)} className={cn("rounded-full border px-3 py-1.5 text-xs font-semibold", reason === r ? "border-ink bg-ink text-cream-50" : "border-cream-300 bg-surface")}>{r}</button>
          ))}
        </div>
        <Field label="Reason (required)" htmlFor="reason"><Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} /></Field>
        <Button
          variant="danger"
          size="lg"
          className="w-full"
          disabled={reason.trim().length < 3}
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api(`/api/cashier/payments/${p.id}/reject`, { body: { reason } });
              toast.success("Payment rejected, customer notified");
              onClose();
              onDone();
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Reject payment
        </Button>
      </div>
    </Dialog>
  );
}
