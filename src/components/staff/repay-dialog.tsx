"use client";
import * as React from "react";
import { toast } from "sonner";
import { api, newIdempotencyKey } from "@/lib/client/api";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Field } from "@/components/ui/input";

export function RepayDialog({ u, onClose, onDone }: { u: { user: { id: string; name: string }; outstandingPaise: number } | null; onClose: () => void; onDone: () => void }) {
  const [amt, setAmt] = React.useState("");
  const [mode, setMode] = React.useState<"CASH" | "CARD" | "UPI">("CASH");
  const [ref, setRef] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const key = React.useRef(newIdempotencyKey());
  React.useEffect(() => {
    setAmt(u ? (u.outstandingPaise / 100).toFixed(2) : "");
    setRef("");
    key.current = newIdempotencyKey();
  }, [u]);
  if (!u) return null;
  return (
    <Dialog open onClose={onClose} title={`Udhaar repayment · ${u.user.name}`}>
      <div className="space-y-4 p-5">
        <p className="text-sm text-ink-500">Outstanding: <b className="text-ink">{formatINR(u.outstandingPaise, { decimals: true })}</b>. Partial repayments are allowed.</p>
        <Field label="Amount received (₹)" htmlFor="amt"><Input id="amt" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /></Field>
        <Field label="Mode" htmlFor="mode">
          <Select id="mode" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}><option value="CASH">Cash</option><option value="CARD">Card</option><option value="UPI">UPI (to cafe account)</option></Select>
        </Field>
        <Field label="Reference (optional)" htmlFor="r"><Input id="r" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UTR / slip no." /></Field>
        <Button
          className="w-full"
          size="lg"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await api<{ outstandingAfterPaise: number }>(`/api/admin/customers/${u.user.id}/repay`, { body: { amountPaise: rupeesToPaise(amt || "0"), mode, reference: ref || undefined, idempotencyKey: key.current } });
              toast.success(r.outstandingAfterPaise === 0 ? "Account fully settled" : `Recorded. Remaining ${formatINR(r.outstandingAfterPaise)}`);
              onClose();
              onDone();
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Record repayment
        </Button>
        <p className="text-center text-[11px] text-ink-300">Saved with your name in the immutable credit ledger.</p>
      </div>
    </Dialog>
  );
}
