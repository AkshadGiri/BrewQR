"use client";
import * as React from "react";
import { Plus, Pencil, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { formatINR, rupeesToPaise } from "@/lib/money";
import { PageHeader } from "@/components/admin/sidebar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Switch, Textarea, Field } from "@/components/ui/input";
import { FoodImage, Spinner, VegMark } from "@/components/ui/misc";

type AddOn = { id?: string; groupName: string; name: string; pricePaise: number; isActive: boolean };
type Item = { id: string; categoryId: string; name: string; description: string; pricePaise: number; imageUrl: string | null; isVeg: boolean; isAvailable: boolean; isFeatured: boolean; prepMinutes: number; tags: string[]; addOns: AddOn[]; _count: { orderItems: number } };
type Cat = { id: string; name: string; isActive: boolean; items: Item[] };

export default function MenuAdmin() {
  const [cats, setCats] = React.useState<Cat[] | null>(null);
  const [edit, setEdit] = React.useState<Partial<Item> | null>(null);
  const [newCat, setNewCat] = React.useState("");
  const load = React.useCallback(() => api<{ categories: Cat[] }>("/api/admin/menu").then((r) => setCats(r.categories)), []);
  React.useEffect(() => {
    load();
  }, [load]);

  async function toggleItem(i: Item, v: boolean) {
    setCats((cs) => cs?.map((c) => ({ ...c, items: c.items.map((x) => (x.id === i.id ? { ...x, isAvailable: v } : x)) })) ?? null);
    try {
      await api(`/api/admin/menu/items/${i.id}`, { method: "PATCH", body: { isAvailable: v } });
    } catch (e) {
      toast.error((e as Error).message);
      load();
    }
  }

  return (
    <div>
      <PageHeader
        title="Menu"
        sub="Prices are always recalculated on the server; changes apply to new orders immediately"
        actions={
          <>
            <Input className="h-9 w-44" placeholder="New category" value={newCat} onChange={(e) => setNewCat(e.target.value)} aria-label="New category name" />
            <Button size="sm" variant="outline" disabled={newCat.trim().length < 2} onClick={async () => {
              try {
                await api("/api/admin/menu/categories", { body: { name: newCat } });
                setNewCat("");
                load();
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}><Plus className="h-4 w-4" /> Category</Button>
            <Button size="sm" onClick={() => setEdit({ categoryId: cats?.[0]?.id, isVeg: true, isAvailable: true, isFeatured: false, prepMinutes: 10, tags: [], addOns: [] })}><Plus className="h-4 w-4" /> New item</Button>
          </>
        }
      />
      {!cats ? <div className="flex justify-center py-16"><Spinner /></div> : (
        <div className="space-y-5">
          {cats.map((c) => (
            <Card key={c.id} className={cn(!c.isActive && "opacity-60")}>
              <div className="flex items-center justify-between border-b border-cream-200 px-5 py-3">
                <h2 className="font-display text-xl font-semibold">{c.name} <span className="text-sm font-normal text-ink-400">· {c.items.length} items</span></h2>
                <label className="flex items-center gap-2 text-xs font-semibold text-ink-400">Visible <Switch checked={c.isActive} label={`${c.name} visible`} onChange={async (v) => { await api(`/api/admin/menu/categories/${c.id}`, { method: "PATCH", body: { isActive: v } }).catch((e) => toast.error(e.message)); load(); }} /></label>
              </div>
              <ul className="divide-y divide-cream-200">
                {c.items.map((i) => (
                  <li key={i.id} className="flex items-center gap-4 px-5 py-3">
                    <FoodImage src={i.imageUrl} alt={i.name} className="h-14 w-14 shrink-0 rounded-xl" />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 font-bold"><VegMark veg={i.isVeg} /> {i.name} {i.isFeatured && <span className="rounded bg-clay-50 px-1.5 text-[10px] font-bold text-clay-700">FEATURED</span>}</p>
                      <p className="truncate text-xs text-ink-400">{i.description}</p>
                      <p className="text-xs text-ink-400">{i.addOns.filter((a) => a.isActive).length} add-ons · ~{i.prepMinutes} min · sold {i._count.orderItems}×</p>
                    </div>
                    <span className="w-20 text-right font-bold tabular-nums">{formatINR(i.pricePaise)}</span>
                    <label className="flex items-center gap-2 text-xs font-semibold text-ink-400"><Switch checked={i.isAvailable} onChange={(v) => toggleItem(i, v)} label={`${i.name} available`} /><span className="hidden w-14 sm:inline">{i.isAvailable ? "In stock" : "Sold out"}</span></label>
                    <Button size="icon" variant="ghost" onClick={() => setEdit(i)} aria-label={`Edit ${i.name}`}><Pencil className="h-4 w-4" /></Button>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
      <ItemEditor item={edit} cats={cats ?? []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />
    </div>
  );
}

function ItemEditor({ item, cats, onClose, onSaved }: { item: Partial<Item> | null; cats: Cat[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = React.useState<Partial<Item> & { price?: string; tagStr?: string }>({});
  const [busy, setBusy] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  React.useEffect(() => {
    if (item) setF({ ...item, price: item.pricePaise ? (item.pricePaise / 100).toFixed(2) : "", tagStr: (item.tags ?? []).join(", "), addOns: (item.addOns ?? []).filter((a) => a.isActive !== false).map((a) => ({ ...a })) });
  }, [item]);
  if (!item) return null;
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const addOns = f.addOns ?? [];

  async function save() {
    setBusy(true);
    try {
      const payload = {
        categoryId: f.categoryId,
        name: f.name,
        description: f.description ?? "",
        pricePaise: rupeesToPaise(f.price || "0"),
        imageUrl: f.imageUrl || "",
        isVeg: !!f.isVeg,
        isAvailable: !!f.isAvailable,
        isFeatured: !!f.isFeatured,
        prepMinutes: Number(f.prepMinutes) || 10,
        tags: (f.tagStr ?? "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 5),
        addOns: addOns.map((a) => ({ id: a.id, groupName: a.groupName, name: a.name, pricePaise: a.pricePaise, isActive: true })),
      };
      if (item!.id) await api(`/api/admin/menu/items/${item!.id}`, { method: "PATCH", body: payload });
      else await api("/api/admin/menu/items", { body: payload });
      toast.success("Menu item saved");
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} wide title={item.id ? `Edit ${item.name}` : "New menu item"}>
      <div className="grid gap-5 p-5 md:grid-cols-[220px_1fr]">
        <div className="space-y-3">
          <FoodImage src={f.imageUrl} alt={f.name || "Item"} className="aspect-square w-full rounded-2xl" />
          <Field label="Image URL" htmlFor="img"><Input id="img" value={f.imageUrl ?? ""} onChange={(e) => set("imageUrl", e.target.value)} placeholder="https://…" /></Field>
          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-cream-300 py-2.5 text-sm font-semibold text-ink-500 hover:bg-cream-100">
            {uploading ? <Spinner className="h-4 w-4" /> : <Upload className="h-4 w-4" />} Upload to Cloudinary
            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setUploading(true);
              try {
                const fd = new FormData();
                fd.append("file", file);
                const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
                const j = await res.json();
                if (!res.ok) throw new Error(j?.error?.message ?? "Upload failed");
                set("imageUrl", j.url);
                toast.success("Image uploaded");
              } catch (err) {
                toast.error((err as Error).message);
              } finally {
                setUploading(false);
              }
            }} />
          </label>
        </div>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" htmlFor="nm"><Input id="nm" value={f.name ?? ""} onChange={(e) => set("name", e.target.value)} /></Field>
            <Field label="Category" htmlFor="ct"><Select id="ct" value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          </div>
          <Field label="Description" htmlFor="ds"><Textarea id="ds" value={f.description ?? ""} onChange={(e) => set("description", e.target.value)} maxLength={240} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Price (₹)" htmlFor="pr"><Input id="pr" inputMode="decimal" value={f.price ?? ""} onChange={(e) => set("price", e.target.value)} /></Field>
            <Field label="Prep (min)" htmlFor="pm"><Input id="pm" inputMode="numeric" value={String(f.prepMinutes ?? "")} onChange={(e) => set("prepMinutes", Number(e.target.value.replace(/\D/g, "")) as never)} /></Field>
            <Field label="Tags (comma)" htmlFor="tg"><Input id="tg" value={f.tagStr ?? ""} onChange={(e) => set("tagStr", e.target.value)} placeholder="Bestseller, New" /></Field>
          </div>
          <div className="flex flex-wrap gap-5 text-sm font-semibold">
            <label className="flex items-center gap-2"><Switch checked={!!f.isVeg} onChange={(v) => set("isVeg", v)} label="Vegetarian" /> Veg</label>
            <label className="flex items-center gap-2"><Switch checked={!!f.isAvailable} onChange={(v) => set("isAvailable", v)} label="Available" /> Available</label>
            <label className="flex items-center gap-2"><Switch checked={!!f.isFeatured} onChange={(v) => set("isFeatured", v)} label="Featured" /> Featured</label>
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Add-ons &amp; options</p><Button size="sm" variant="ghost" onClick={() => set("addOns", [...addOns, { groupName: "Extras", name: "", pricePaise: 0, isActive: true }])}><Plus className="h-4 w-4" /> Add</Button></div>
            <p className="mb-2 text-[11px] text-ink-400">Groups named “Size” or “Milk” are single-choice; anything else is multi-select.</p>
            <div className="space-y-2">
              {addOns.map((a, idx) => (
                <div key={idx} className="grid grid-cols-[110px_1fr_100px_36px] gap-2">
                  <Input value={a.groupName} onChange={(e) => set("addOns", addOns.map((x, j) => (j === idx ? { ...x, groupName: e.target.value } : x)))} aria-label="Group" />
                  <Input value={a.name} placeholder="Option name" onChange={(e) => set("addOns", addOns.map((x, j) => (j === idx ? { ...x, name: e.target.value } : x)))} aria-label="Option" />
                  <Input inputMode="decimal" value={(a.pricePaise / 100).toString()} onChange={(e) => { let p = 0; try { p = rupeesToPaise(e.target.value || "0"); } catch {} set("addOns", addOns.map((x, j) => (j === idx ? { ...x, pricePaise: p } : x))); }} aria-label="Price" />
                  <Button size="icon" variant="ghost" onClick={() => set("addOns", addOns.filter((_, j) => j !== idx))} aria-label="Remove add-on"><X className="h-4 w-4" /></Button>
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-between gap-2 border-t border-cream-200 pt-4">
            {item.id ? (
              <Button variant="ghost" className="text-berry" onClick={async () => {
                if (!confirm(`Delete ${item.name}?`)) return;
                try {
                  await api(`/api/admin/menu/items/${item.id}`, { method: "DELETE" });
                  toast.success("Deleted");
                  onSaved();
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}><Trash2 className="h-4 w-4" /> Delete</Button>
            ) : <span />}
            <div className="flex gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Save item</Button></div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
