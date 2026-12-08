"use client";
import * as React from "react";
import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { useSearchParams } from "next/navigation";
import { Search, Minus, Plus, MapPin, QrCode, ShoppingBag, Clock, X, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { useRealtime } from "@/lib/client/socket";
import { cn } from "@/lib/utils";
import { formatINR } from "@/lib/money";
import { useCart, type CartAddOn } from "@/components/customer/cart";
import { AccountButton, NotificationsBell } from "@/components/customer/header";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { FoodImage, VegMark, Spinner } from "@/components/ui/misc";

type AddOn = { id: string; name: string; groupName: string; pricePaise: number };
type Item = { id: string; name: string; description: string; pricePaise: number; imageUrl: string | null; isVeg: boolean; isAvailable: boolean; isFeatured: boolean; prepMinutes: number; tags: string[]; addOns: AddOn[] };
type Category = { id: string; name: string; slug: string; items: Item[] };
type MenuData = { cafe: { name: string; tagline: string | null; taxBps: number }; table: { id: string; label: string; number: number } | null; user: { name: string; role: string } | null; categories: Category[] };

const SINGLE = new Set(["Size", "Milk"]);

export default function MenuPage() {
  return (
    <React.Suspense fallback={<div className="flex min-h-dvh items-center justify-center"><Spinner /></div>}>
      <Menu />
    </React.Suspense>
  );
}

function Menu() {
  const sp = useSearchParams();
  const [data, setData] = React.useState<MenuData | null>(null);
  const [q, setQ] = React.useState("");
  const [active, setActive] = React.useState<string>("all");
  const [detail, setDetail] = React.useState<Item | null>(null);
  const cart = useCart();

  const load = React.useCallback(() => api<MenuData>("/api/menu").then(setData).catch((e) => toast.error(e.message)), []);
  React.useEffect(() => {
    load();
  }, [load]);
  React.useEffect(() => {
    if (sp.get("qr") === "invalid") toast.error("That QR code is no longer valid. Please ask staff for help.");
  }, [sp]);
  useRealtime({ "menu.updated": () => load() });

  if (!data) return <div className="flex min-h-dvh items-center justify-center"><Spinner /></div>;

  const term = q.trim().toLowerCase();
  const cats = data.categories
    .map((c) => ({ ...c, items: c.items.filter((i) => !term || i.name.toLowerCase().includes(term) || i.description.toLowerCase().includes(term) || i.tags.some((t) => t.toLowerCase().includes(term))) }))
    .filter((c) => c.items.length && (active === "all" || c.slug === active || term));
  const featured = data.categories.flatMap((c) => c.items).filter((i) => i.isFeatured && i.isAvailable);

  const quickAdd = (i: Item) => {
    if (!i.isAvailable) return;
    if (i.addOns.length) return setDetail(i);
    cart.add({ menuItemId: i.id, name: i.name, imageUrl: i.imageUrl, unitPricePaise: i.pricePaise, addOns: [] });
  };

  return (
    <div className="mx-auto max-w-xl pb-32">
      {/* Header */}
      <header className="relative overflow-hidden bg-espresso px-5 pb-6 pt-5 text-chalk-50">
        <div className="grain pointer-events-none absolute inset-0 opacity-40" />
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-chalk-300">Welcome to</p>
            <h1 className="font-display text-[30px] font-semibold leading-tight">{data.cafe.name}</h1>
            {data.cafe.tagline && <p className="mt-0.5 text-sm text-chalk-300">{data.cafe.tagline}</p>}
          </div>
          <div className="flex items-center gap-1 [&_a]:border-white/20 [&_a]:bg-white/10 [&_a]:text-chalk-50 [&_button]:text-chalk-100">
            <ThemeToggle className="border-white/20 bg-white/10 hover:bg-white/20" />
            {data.user && <NotificationsBell />}
            <AccountButton name={data.user?.name} />
          </div>
        </div>
        <div className="relative mt-4">
          {data.table ? (
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-sm ring-1 ring-white/15">
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sage-100 opacity-70" /><span className="relative inline-flex h-2 w-2 rounded-full bg-[#9BD29E]" /></span>
              <MapPin className="h-3.5 w-3.5" /> Table <b>{data.table.label.replace("T", "")}</b>
              <span className="text-chalk-300">· detected from QR</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-2xl bg-saffron/20 px-3 py-2 text-sm text-chalk-50 ring-1 ring-saffron/40">
              <QrCode className="h-4 w-4 shrink-0" /> Scan the QR code on your table to order.
            </div>
          )}
        </div>
      </header>

      {/* Search + categories */}
      <div className="sticky top-0 z-20 -mt-px bg-cream/95 px-4 pb-2 pt-3 backdrop-blur">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes, drinks…" className="h-11 w-full rounded-2xl border border-cream-300 bg-surface pl-10 pr-10 text-sm shadow-sm focus:border-clay focus:outline-none focus:ring-2 focus:ring-clay/20" aria-label="Search dishes" />
          {q && (
            <button onClick={() => setQ("")} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-ink-300 hover:bg-cream-200" aria-label="Clear search">
              <X className="h-4 w-4" />
            </button>
          )}
        </label>
        <nav className="scrollbar-none -mx-4 mt-3 flex gap-2 overflow-x-auto px-4" aria-label="Categories">
          {[{ slug: "all", name: "All" }, ...data.categories].map((c) => (
            <button key={c.slug} onClick={() => setActive(c.slug)} className={cn("shrink-0 rounded-full border px-4 py-2 text-[13px] font-semibold transition", active === c.slug ? "border-ink bg-ink text-cream-50" : "border-cream-300 bg-surface text-ink-500 hover:border-ink-300")}>
              {c.name}
            </button>
          ))}
        </nav>
      </div>

      {/* Featured */}
      {!term && active === "all" && featured.length > 0 && (
        <section className="mt-3">
          <h2 className="flex items-center gap-1.5 px-4 text-xs font-bold uppercase tracking-[0.15em] text-clay"><Sparkles className="h-3.5 w-3.5" /> Today&apos;s picks</h2>
          <div className="scrollbar-none mt-2.5 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {featured.map((i) => (
              <button key={i.id} onClick={() => setDetail(i)} className="group relative h-44 w-40 shrink-0 snap-start overflow-hidden rounded-3xl text-left shadow-card">
                <FoodImage src={i.imageUrl} alt={i.name} className="absolute inset-0 h-full w-full transition duration-500 group-hover:scale-105" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-3 text-white">
                  <p className="text-sm font-bold leading-tight">{i.name}</p>
                  <p className="mt-0.5 text-xs font-semibold text-chalk-200">{formatINR(i.pricePaise)}</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Items */}
      <main className="mt-2 px-4">
        {cats.length === 0 && <p className="py-16 text-center text-sm text-ink-400">No dishes match “{q}”.</p>}
        {cats.map((c) => (
          <section key={c.id} className="pt-5">
            <h2 className="mb-2 font-display text-xl font-semibold">{c.name}</h2>
            <ul className="divide-y divide-cream-200 overflow-hidden rounded-3xl border border-cream-200 bg-surface shadow-card">
              {c.items.map((i) => {
                const qty = cart.qtyForItem(i.id);
                const simple = cart.items.find((x) => x.key === cart.simpleKey(i.id));
                return (
                  <li key={i.id} className={cn("flex gap-3.5 p-3.5", !i.isAvailable && "opacity-60")}>
                    <button onClick={() => i.isAvailable && setDetail(i)} className="relative h-[88px] w-[88px] shrink-0 overflow-hidden rounded-2xl" aria-label={`View ${i.name}`}>
                      <FoodImage src={i.imageUrl} alt={i.name} className={cn("h-full w-full", !i.isAvailable && "grayscale")} />
                    </button>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-center gap-1.5">
                        <VegMark veg={i.isVeg} />
                        <button onClick={() => i.isAvailable && setDetail(i)} className="truncate text-left text-[15px] font-bold">{i.name}</button>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink-400">{i.isAvailable ? i.description : "Currently unavailable"}</p>
                      <div className="mt-auto flex items-end justify-between pt-2">
                        <div>
                          <span className="text-[15px] font-bold tabular-nums">{formatINR(i.pricePaise)}</span>
                          {i.tags[0] && <span className="ml-2 rounded-md bg-clay-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-clay-700">{i.tags[0]}</span>}
                        </div>
                        {!i.isAvailable ? (
                          <span className="rounded-xl border border-cream-300 px-3 py-1.5 text-xs font-bold uppercase text-ink-300">Sold out</span>
                        ) : simple && !i.addOns.length ? (
                          <div className="flex items-center rounded-xl bg-ink text-cream-50">
                            <button className="p-2" onClick={() => cart.setQty(simple.key, simple.quantity - 1)} aria-label="Decrease"><Minus className="h-4 w-4" /></button>
                            <span className="w-6 text-center text-sm font-bold tabular-nums">{simple.quantity}</span>
                            <button className="p-2" onClick={() => cart.setQty(simple.key, simple.quantity + 1)} aria-label="Increase"><Plus className="h-4 w-4" /></button>
                          </div>
                        ) : (
                          <button onClick={() => quickAdd(i)} className="relative rounded-xl border-2 border-ink bg-surface px-4 py-1.5 text-sm font-extrabold text-ink transition hover:bg-ink hover:text-cream-50">
                            ADD
                            {qty > 0 && <span className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-clay px-1 text-[10px] text-white">{qty}</span>}
                            {i.addOns.length > 0 && <span className="absolute -bottom-4 left-1/2 -translate-x-1/2 whitespace-nowrap text-[9px] font-semibold text-ink-300">customisable</span>}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </main>

      {/* Cart bar */}
      {cart.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Link href="/checkout" className="mx-auto flex max-w-xl animate-slide-up items-center justify-between rounded-2xl bg-clay px-5 py-4 text-white shadow-lift transition hover:bg-clay-600">
            <span className="flex items-center gap-2.5 text-sm font-semibold">
              <ShoppingBag className="h-5 w-5" /> View cart · {cart.count} item{cart.count > 1 ? "s" : ""}
            </span>
            <span className="text-base font-extrabold tabular-nums">{formatINR(cart.estimatePaise)}</span>
          </Link>
        </div>
      )}

      <ItemSheet item={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

function ItemSheet({ item, onClose }: { item: Item | null; onClose: () => void }) {
  const cart = useCart();
  const [sel, setSel] = React.useState<Record<string, string[]>>({});
  const [qty, setQty] = React.useState(1);
  const [note, setNote] = React.useState("");

  React.useEffect(() => {
    if (!item) return;
    const init: Record<string, string[]> = {};
    for (const a of item.addOns) if (SINGLE.has(a.groupName) && !init[a.groupName]) init[a.groupName] = [a.id]; // cheapest default (sorted by price)
    setSel(init);
    setQty(1);
    setNote("");
  }, [item]);

  if (!item) return null;
  const groups = item.addOns.reduce<Record<string, AddOn[]>>((g, a) => ((g[a.groupName] ??= []).push(a), g), {});
  const chosen: CartAddOn[] = item.addOns.filter((a) => (sel[a.groupName] ?? []).includes(a.id));
  const unit = item.pricePaise + chosen.reduce((s, a) => s + a.pricePaise, 0);

  const toggle = (g: string, id: string) =>
    setSel((s) => {
      if (SINGLE.has(g)) return { ...s, [g]: [id] };
      const cur = s[g] ?? [];
      return { ...s, [g]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] };
    });

  return (
    <Dialog open={!!item} onClose={onClose}>
      <div className="relative h-56 w-full overflow-hidden sm:rounded-t-3xl">
        <FoodImage src={item.imageUrl} alt={item.name} className="h-full w-full" />
        <button onClick={onClose} className="absolute right-3 top-3 rounded-full bg-surface/90 p-2 text-ink shadow" aria-label="Close"><X className="h-4 w-4" /></button>
      </div>
      <div className="p-5">
        <div className="flex items-center gap-2">
          <VegMark veg={item.isVeg} />
          {item.tags.map((t) => <span key={t} className="rounded-md bg-clay-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-clay-700">{t}</span>)}
          <span className="ml-auto flex items-center gap-1 text-xs text-ink-400"><Clock className="h-3.5 w-3.5" /> ~{item.prepMinutes} min</span>
        </div>
        <h2 className="mt-2 font-display text-2xl font-semibold">{item.name}</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-500">{item.description}</p>

        {Object.entries(groups).map(([g, opts]) => (
          <fieldset key={g} className="mt-5">
            <legend className="mb-2 flex w-full items-center justify-between text-sm font-bold">
              {g} <span className="text-xs font-medium text-ink-300">{SINGLE.has(g) ? "Choose 1" : "Optional"}</span>
            </legend>
            <div className="space-y-2">
              {opts.map((a) => {
                const on = (sel[g] ?? []).includes(a.id);
                return (
                  <label key={a.id} className={cn("flex cursor-pointer items-center justify-between rounded-2xl border px-4 py-3 text-sm transition", on ? "border-ink bg-cream-100" : "border-cream-300 bg-surface")}>
                    <span className="flex items-center gap-3">
                      <input type={SINGLE.has(g) ? "radio" : "checkbox"} name={g} checked={on} onChange={() => toggle(g, a.id)} className="h-4 w-4 accent-[#B5542D]" />
                      {a.name}
                    </span>
                    <span className="tabular-nums text-ink-500">{a.pricePaise ? `+${formatINR(a.pricePaise)}` : "Free"}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}

        <div className="mt-5">
          <label htmlFor="inst" className="mb-2 block text-sm font-bold">Cooking instructions <span className="font-medium text-ink-300">(optional)</span></label>
          <Textarea id="inst" value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} placeholder="e.g. less sugar, extra hot" className="min-h-[60px]" />
        </div>
      </div>
      <div className="sticky bottom-0 flex items-center gap-3 border-t border-cream-200 bg-cream-50 p-4">
        <div className="flex items-center rounded-2xl border border-cream-300 bg-surface">
          <button className="p-3" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Decrease"><Minus className="h-4 w-4" /></button>
          <span className="w-6 text-center font-bold tabular-nums">{qty}</span>
          <button className="p-3" onClick={() => setQty((q) => Math.min(20, q + 1))} aria-label="Increase"><Plus className="h-4 w-4" /></button>
        </div>
        <Button
          size="lg"
          variant="accent"
          className="flex-1"
          onClick={() => {
            cart.add({ menuItemId: item.id, name: item.name, imageUrl: item.imageUrl, unitPricePaise: item.pricePaise, addOns: chosen, instructions: note.trim() || undefined }, qty);
            toast.success(`${item.name} added to cart`);
            onClose();
          }}
        >
          Add · {formatINR(unit * qty)}
        </Button>
      </div>
    </Dialog>
  );
}
