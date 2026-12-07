"use client";
import * as React from "react";
import { Plus, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { PageHeader } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Switch, Field } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/misc";

type S = { id: string; name: string; email: string | null; phone: string | null; role: string; isActive: boolean; actions7d: number };

export default function StaffPage() {
  const [list, setList] = React.useState<S[] | null>(null);
  const [open, setOpen] = React.useState(false);
  const [f, setF] = React.useState({ name: "", email: "", phone: "", role: "CASHIER", password: "" });
  const load = React.useCallback(() => api<{ staff: S[] }>("/api/admin/staff").then((r) => setList(r.staff)), []);
  React.useEffect(() => {
    load();
  }, [load]);
  const patch = async (id: string, body: Record<string, unknown>, msg: string) => {
    try {
      await api(`/api/admin/staff/${id}`, { method: "PATCH", body });
      toast.success(msg);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <div>
      <PageHeader title="Staff" sub="Role-based access: only cashiers/owner approve payments; only the owner authorises Udhaar and refunds" actions={<Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> Add staff</Button>} />
      <Card className="overflow-hidden">
        {!list ? <div className="flex justify-center py-16"><Spinner /></div> : (
          <table className="w-full text-sm">
            <thead className="bg-cream-100 text-left text-[11px] font-bold uppercase tracking-wider text-ink-400"><tr><th className="px-5 py-2.5">Name</th><th className="px-5">Role</th><th className="px-5">Actions (7d)</th><th className="px-5">Active</th><th className="px-5" /></tr></thead>
            <tbody className="divide-y divide-cream-200">
              {list.map((s) => (
                <tr key={s.id}>
                  <td className="px-5 py-3"><p className="font-bold">{s.name}</p><p className="text-xs text-ink-400">{s.email} {s.phone && `· ${s.phone}`}</p></td>
                  <td className="px-5"><Select className="h-9 w-32" value={s.role} onChange={(e) => patch(s.id, { role: e.target.value }, "Role updated")}><option>OWNER</option><option>CASHIER</option><option>KITCHEN</option></Select></td>
                  <td className="px-5"><Badge>{s.actions7d} logged</Badge></td>
                  <td className="px-5"><Switch checked={s.isActive} label="Active" onChange={(v) => patch(s.id, { isActive: v }, v ? "Enabled" : "Disabled and signed out")} /></td>
                  <td className="px-5 text-right"><Button size="sm" variant="ghost" onClick={() => { const pw = prompt(`New password for ${s.name} (min 8 chars)`); if (pw) patch(s.id, { password: pw }, "Password reset; sessions revoked"); }}><KeyRound className="h-4 w-4" /> Reset password</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add staff member">
        <div className="space-y-3 p-5">
          <Field label="Name" htmlFor="sn"><Input id="sn" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Email (login)" htmlFor="se"><Input id="se" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Phone (optional)" htmlFor="sp"><Input id="sp" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Role" htmlFor="sr"><Select id="sr" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option>CASHIER</option><option>KITCHEN</option><option>OWNER</option></Select></Field>
          <Field label="Temporary password" htmlFor="sw" hint="At least 8 characters"><Input id="sw" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          <Button className="w-full" onClick={async () => { try { await api("/api/admin/staff", { body: f }); toast.success("Staff account created"); setOpen(false); setF({ name: "", email: "", phone: "", role: "CASHIER", password: "" }); load(); } catch (e) { toast.error((e as Error).message); } }}>Create account</Button>
        </div>
      </Dialog>
    </div>
  );
}
