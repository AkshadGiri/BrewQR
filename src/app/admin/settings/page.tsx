"use client";
import * as React from "react";
import { CheckCircle2, CircleDashed, QrCode, Trash2, Upload } from "lucide-react";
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
  cafe: { name: string; tagline: string | null; address: string | null; phone: string | null; taxBps: number; serviceBps: number; udhaarGlobal: boolean; upiId: string | null; upiPayeeName: string | null; upiQrImage: string | null };
  integrations: { payments: { activeProvider: string | null; razorpayConfigured: boolean; razorpayMode: string | null; webhookSecretSet: boolean; autoCapture: boolean }; cloudinary: boolean; fcm: boolean };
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
        <UpiCard cafe={s.cafe} />
        <Card>
          <CardHeader><CardTitle>Integrations</CardTitle><Badge tone={p.activeProvider === "RAZORPAY" ? "sage" : p.activeProvider === "MOCK" ? "saffron" : "dark"}>Online UPI: {p.activeProvider === "RAZORPAY" ? `Razorpay ${p.razorpayMode ?? ""}` : p.activeProvider === "MOCK" ? "simulator (development)" : "off"}</Badge></CardHeader>
          <CardBody>
            <ul className="divide-y divide-cream-200">
              {ok(p.razorpayConfigured, "Razorpay online UPI (optional)", p.razorpayConfigured ? `Mode: ${p.razorpayMode}. Auto-capture ${p.autoCapture ? "on" : "off"}.` : "Off. Customers pay to your own UPI QR and the cashier confirms each payment.")}
              {p.razorpayConfigured && ok(p.webhookSecretSet, "Razorpay webhook secret", `Webhook URL: ${s.baseUrl}/api/webhooks/razorpay`)}
              {ok(s.integrations.cloudinary, "Cloudinary image uploads", s.integrations.cloudinary ? "Menu images upload to your Cloudinary folder." : "Optional. Without it, paste image URLs in the menu editor.")}
              {ok(s.integrations.fcm, "Firebase Cloud Messaging", "Optional push notifications. Live in-app updates work without it.")}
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

function UpiCard({ cafe }: { cafe: S["cafe"] }) {
  const [upiId, setUpiId] = React.useState(cafe.upiId ?? "");
  const [payee, setPayee] = React.useState(cafe.upiPayeeName ?? "");
  const [image, setImage] = React.useState<string | null>(cafe.upiQrImage);
  const [busy, setBusy] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  function pick(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast.error("Choose a PNG, JPG or WEBP image");
    if (file.size > 400 * 1024) return toast.error("Image must be under 400 KB. Crop it to just the QR code.");
    const r = new FileReader();
    r.onload = () => setImage(String(r.result));
    r.readAsDataURL(file);
  }

  async function save() {
    setBusy(true);
    try {
      await api("/api/admin/settings", { method: "PATCH", body: { upiId: upiId.trim(), upiPayeeName: payee.trim(), upiQrImage: image ?? "" } });
      toast.success("UPI QR settings saved");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const active = !!(upiId.trim() || image);
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><QrCode className="h-4 w-4" /> UPI QR payments</CardTitle><Badge tone={active ? "sage" : "dark"}>{active ? "On" : "Off"}</Badge></CardHeader>
      <CardBody className="space-y-4">
        <p className="text-sm text-ink-500">Customers pick <b>UPI · scan cafe QR</b>, pay straight to your account with any UPI app, and the cashier or owner confirms the payment. No gateway, no commission.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Your UPI ID" htmlFor="upi" hint="e.g. cafename@okaxis. The QR then has the exact amount filled in."><Input id="upi" value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="name@bank" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></Field>
          <Field label="Name shown to customers" htmlFor="payee"><Input id="payee" value={payee} onChange={(e) => setPayee(e.target.value)} placeholder={cafe.name} maxLength={50} /></Field>
        </div>
        <div className="rounded-2xl bg-cream-100 p-4">
          <p className="text-sm font-semibold">Your own QR image (optional)</p>
          <p className="text-xs text-ink-400">Upload the QR from your bank or PhonePe / Paytm / GPay business app. If you upload one, customers see it instead of the generated QR and type the amount themselves.</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={image} alt="Your UPI QR" className="h-28 w-28 rounded-xl bg-white object-contain p-1 ring-1 ring-cream-200" />
            )}
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" /> {image ? "Replace image" : "Upload QR image"}</Button>
            {image && <Button variant="ghost" size="sm" className="text-berry" onClick={() => setImage(null)}><Trash2 className="h-4 w-4" /> Remove</Button>}
          </div>
        </div>
        <Button loading={busy} onClick={save}>Save UPI settings</Button>
      </CardBody>
    </Card>
  );
}
