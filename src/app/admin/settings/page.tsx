"use client";
import * as React from "react";
import { CheckCircle2, CircleDashed } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { fmtDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Switch, Field } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/misc";

type S = {
  cafe: { name: string; tagline: string | null; address: string | null; phone: string | null; taxBps: number; serviceBps: number; udhaarGlobal: boolean };
  integrations: { payments: { activeProvider: string; razorpayConfigured: boolean; razorpayMode: string | null; webhookSecretSet: boolean; autoCapture: boolean }; cloudinary: boolean; fcm: boolean };
  baseUrl: string;
  webhookStats: { provider: string; _count: number; _max: { receivedAt: string | null } }[];
  failedHooks: number;
};

export default function SettingsPage() {
  const [s, setS] = React.useState<S | null>(null);
  const [f, setF] = React.useState({ name: "", tagline: "", address: "", phone: "", tax: "5", service: "0", udhaarGlobal: true });
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    api<S>("/api/admin/settings").then((r) => {
      setS(r);
      setF({ name: r.cafe.name, tagline: r.cafe.tagline ?? "", address: r.cafe.address ?? "", phone: r.cafe.phone ?? "", tax: String(r.cafe.taxBps / 100), service: String(r.cafe.serviceBps / 100), udhaarGlobal: r.cafe.udhaarGlobal });
    });
  }, []);
  if (!s) return <div className="flex justify-center py-24"><Spinner /></div>;
  const ok = (b: boolean, label: string, sub?: string) => (
    <li className="flex items-start gap-3 py-2.5">{b ? <CheckCircle2 className="mt-0.5 h-5 w-5 text-sage" /> : <CircleDashed className="mt-0.5 h-5 w-5 text-ink-300" />}<div><p className="text-sm font-semibold">{label}</p>{sub && <p className="text-xs text-ink-400">{sub}</p>}</div></li>
  );
  const p = s.integrations.payments;
  return (
    <div>
      <PageHeader title="Settings" sub="Cafe details, taxes and integrations" />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Cafe</CardTitle></CardHeader>
          <CardBody className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="n"><Input id="n" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="Tagline" htmlFor="t"><Input id="t" value={f.tagline} onChange={(e) => setF({ ...f, tagline: e.target.value })} /></Field>
              <Field label="Address" htmlFor="a"><Input id="a" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
              <Field label="Phone" htmlFor="p"><Input id="p" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
              <Field label="GST %" htmlFor="g" hint="Applied to new orders"><Input id="g" inputMode="decimal" value={f.tax} onChange={(e) => setF({ ...f, tax: e.target.value })} /></Field>
              <Field label="Service charge %" htmlFor="sc"><Input id="sc" inputMode="decimal" value={f.service} onChange={(e) => setF({ ...f, service: e.target.value })} /></Field>
            </div>
            <label className="flex items-center gap-3 rounded-2xl bg-cream-100 px-4 py-3 text-sm font-semibold"><Switch checked={f.udhaarGlobal} onChange={(v) => setF({ ...f, udhaarGlobal: v })} label="Udhaar globally enabled" /> Udhaar (credit) enabled cafe-wide <span className="font-normal text-ink-400">— master switch over per-customer access</span></label>
            <Button loading={busy} onClick={async () => {
              setBusy(true);
              try {
                await api("/api/admin/settings", { method: "PATCH", body: { name: f.name, tagline: f.tagline, address: f.address, phone: f.phone, taxBps: Math.round(Number(f.tax) * 100), serviceBps: Math.round(Number(f.service) * 100), udhaarGlobal: f.udhaarGlobal } });
                toast.success("Settings saved");
              } catch (e) {
                toast.error((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}>Save settings</Button>
          </CardBody>
        </Card>
        <Card>
          <CardHeader><CardTitle>Integrations</CardTitle><Badge tone={p.activeProvider === "RAZORPAY" ? "sage" : "saffron"}>UPI via {p.activeProvider === "RAZORPAY" ? `Razorpay ${p.razorpayMode ?? ""}` : "DEMO gateway"}</Badge></CardHeader>
          <CardBody>
            <ul className="divide-y divide-cream-200">
              {ok(p.razorpayConfigured, "Razorpay API keys", p.razorpayConfigured ? `Mode: ${p.razorpayMode}. Auto-capture ${p.autoCapture ? "on" : "off"}.` : "Set RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET in .env (test keys start with rzp_test_). Until then UPI uses the clearly-labelled DEMO gateway.")}
              {ok(p.webhookSecretSet, "Razorpay webhook secret", `Webhook URL: ${s.baseUrl}/api/webhooks/razorpay (needs a public HTTPS URL, e.g. via ngrok)`)}
              {ok(s.integrations.cloudinary, "Cloudinary image uploads", s.integrations.cloudinary ? "Menu images upload to your Cloudinary folder." : "Optional. Without it, paste image URLs in the menu editor.")}
              {ok(s.integrations.fcm, "Firebase Cloud Messaging", "Optional push notifications. In-app notifications + Socket.IO work without it.")}
            </ul>
            <div className="mt-4 rounded-2xl bg-cream-100 p-4 text-sm">
              <p className="font-semibold">Webhook deliveries</p>
              {s.webhookStats.length === 0 ? <p className="text-ink-400">None received yet.</p> : s.webhookStats.map((w) => <p key={w.provider} className="text-ink-500">{w.provider}: {w._count} events · last {w._max.receivedAt ? fmtDateTime(w._max.receivedAt) : "—"}</p>)}
              {s.failedHooks > 0 && <p className="mt-1 text-berry">{s.failedHooks} event(s) failed processing — the provider will retry them.</p>}
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
