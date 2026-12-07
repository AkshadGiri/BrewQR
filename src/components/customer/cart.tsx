"use client";
import * as React from "react";

export type CartAddOn = { id: string; name: string; groupName: string; pricePaise: number };
export type CartItem = {
  key: string;
  menuItemId: string;
  name: string;
  imageUrl: string | null;
  unitPricePaise: number; // display only — server re-prices everything
  addOns: CartAddOn[];
  quantity: number;
  instructions?: string;
};

type CartCtx = {
  items: CartItem[];
  count: number;
  estimatePaise: number;
  add: (i: Omit<CartItem, "key" | "quantity">, qty?: number) => void;
  setQty: (key: string, qty: number) => void;
  qtyForItem: (menuItemId: string) => number;
  simpleKey: (menuItemId: string) => string;
  clear: () => void;
  ready: boolean;
};

const Ctx = React.createContext<CartCtx | null>(null);
const STORAGE = "brewqr.cart.v1";

export const lineKey = (menuItemId: string, addOnIds: string[], instructions?: string) => `${menuItemId}|${[...addOnIds].sort().join(",")}|${(instructions ?? "").trim().toLowerCase()}`;

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<CartItem[]>([]);
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE);
      if (raw) setItems(JSON.parse(raw));
    } catch {}
    setReady(true);
  }, []);
  React.useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORAGE, JSON.stringify(items));
    } catch {}
  }, [items, ready]);

  const value = React.useMemo<CartCtx>(() => {
    const count = items.reduce((s, i) => s + i.quantity, 0);
    const estimatePaise = items.reduce((s, i) => s + (i.unitPricePaise + i.addOns.reduce((a, b) => a + b.pricePaise, 0)) * i.quantity, 0);
    return {
      items,
      count,
      estimatePaise,
      ready,
      add: (i, qty = 1) =>
        setItems((prev) => {
          const key = lineKey(i.menuItemId, i.addOns.map((a) => a.id), i.instructions);
          const existing = prev.find((p) => p.key === key);
          if (existing) return prev.map((p) => (p.key === key ? { ...p, quantity: Math.min(20, p.quantity + qty) } : p));
          return [...prev, { ...i, key, quantity: qty }];
        }),
      setQty: (key, qty) => setItems((prev) => (qty <= 0 ? prev.filter((p) => p.key !== key) : prev.map((p) => (p.key === key ? { ...p, quantity: Math.min(20, qty) } : p)))),
      qtyForItem: (id) => items.filter((i) => i.menuItemId === id).reduce((s, i) => s + i.quantity, 0),
      simpleKey: (id) => lineKey(id, []),
      clear: () => setItems([]),
    };
  }, [items, ready]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const c = React.useContext(Ctx);
  if (!c) throw new Error("useCart outside CartProvider");
  return c;
}
