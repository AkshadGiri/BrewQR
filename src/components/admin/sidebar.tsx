"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import { LayoutDashboard, Receipt, CreditCard, QrCode, Users, UtensilsCrossed, ScrollText, Settings, ChefHat, HandCoins, Menu as MenuIcon, X, UserCog, ClipboardList } from "lucide-react";
import { cn } from "@/lib/utils";
import { LogoutButton } from "@/components/staff/logout";
import { ThemeToggle } from "@/components/theme-toggle";

const NAV = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/orders", label: "Orders", icon: Receipt },
  { href: "/admin/kots", label: "KOTs", icon: ClipboardList },
  { href: "/admin/payments", label: "Payments", icon: CreditCard },
  { href: "/admin/customers", label: "Customers · Wallet · Udhaar", icon: Users },
  { href: "/admin/menu", label: "Menu", icon: UtensilsCrossed },
  { href: "/admin/tables", label: "Tables & QR", icon: QrCode },
  { href: "/admin/staff", label: "Staff", icon: UserCog },
  { href: "/admin/audit", label: "Audit log", icon: ScrollText },
  { href: "/admin/settings", label: "Settings", icon: Settings },
];

export function AdminSidebar({ cafe, user }: { cafe: string; user: string }) {
  const path = usePathname();
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => setOpen(false), [path]);
  const nav = (
    <nav className="flex flex-1 flex-col gap-0.5">
      {NAV.map((n) => {
        const active = n.href === "/admin" ? path === "/admin" : path.startsWith(n.href);
        return (
          <Link key={n.href} href={n.href} className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition", active ? "bg-ink text-cream-50" : "text-ink-500 hover:bg-cream-200 hover:text-ink")}>
            <n.icon className="h-4 w-4 shrink-0" /> {n.label}
          </Link>
        );
      })}
      <div className="my-3 h-px bg-cream-300" />
      <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.15em] text-ink-300">Stations</p>
      <Link href="/cashier" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-ink-500 hover:bg-cream-200"><HandCoins className="h-4 w-4" /> Cashier view</Link>
      <Link href="/kitchen" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-ink-500 hover:bg-cream-200"><ChefHat className="h-4 w-4" /> Kitchen display</Link>
    </nav>
  );
  const head = (
    <div className="mb-5 flex items-center gap-2.5 px-2">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-clay text-white"><QrCode className="h-5 w-5" /></span>
      <div className="min-w-0">
        <p className="truncate font-display text-lg font-semibold leading-tight">{cafe}</p>
        <p className="text-[11px] text-ink-400">Owner console</p>
      </div>
    </div>
  );
  const foot = (
    <div className="mt-4 flex items-center justify-between rounded-2xl bg-cream-200 px-3 py-2">
      <span className="truncate text-sm font-semibold">{user}</span>
      <div className="flex items-center gap-1">
        <ThemeToggle className="h-8 w-8" />
        <LogoutButton label={false} className="px-2" />
      </div>
    </div>
  );
  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-cream-200 bg-cream-50 p-4 lg:flex">
        {head}
        {nav}
        {foot}
      </aside>
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-cream-200 bg-cream-50/95 px-4 py-3 backdrop-blur lg:hidden">
        <span className="font-display text-lg font-semibold">{cafe}</span>
        <button onClick={() => setOpen(true)} className="rounded-xl p-2 hover:bg-cream-200" aria-label="Open navigation"><MenuIcon className="h-5 w-5" /></button>
      </div>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} aria-label="Close navigation" />
          <aside className="absolute inset-y-0 left-0 flex w-72 animate-fade-in flex-col bg-cream-50 p-4">
            <button className="absolute right-3 top-3 rounded-lg p-1.5 hover:bg-cream-200" onClick={() => setOpen(false)} aria-label="Close"><X className="h-5 w-5" /></button>
            {head}
            {nav}
            {foot}
          </aside>
        </div>
      )}
    </>
  );
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-[28px] font-semibold leading-tight">{title}</h1>
        {sub && <p className="mt-0.5 text-sm text-ink-400">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
