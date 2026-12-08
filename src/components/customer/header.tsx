"use client";
import Link from "next/link";
import * as React from "react";
import { Bell, ChevronLeft, UserRound } from "lucide-react";
import { api } from "@/lib/client/api";
import { useRealtime } from "@/lib/client/socket";
import { cn, timeAgo } from "@/lib/utils";
import { Dialog } from "@/components/ui/dialog";
import { ThemeToggle } from "@/components/theme-toggle";

type N = { id: string; title: string; body: string; createdAt: string; readAt: string | null; orderId: string | null };

export function NotificationsBell() {
  const [data, setData] = React.useState<{ items: N[]; unread: number } | null>(null);
  const [open, setOpen] = React.useState(false);
  const load = React.useCallback(() => api<{ items: N[]; unread: number }>("/api/notifications").then(setData).catch(() => setData(null)), []);
  React.useEffect(() => {
    load();
  }, [load]);
  useRealtime({ notification: () => load() });
  if (!data) return null;
  return (
    <>
      <button
        onClick={() => {
          setOpen(true);
          if (data.unread) api("/api/notifications", { body: { all: true } }).then(load).catch(() => {});
        }}
        className="relative rounded-full p-2 text-ink-500 hover:bg-cream-200"
        aria-label="Notifications"
      >
        <Bell className="h-5 w-5" />
        {data.unread > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-clay px-1 text-[10px] font-bold text-white">{data.unread}</span>}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Notifications">
        <div className="divide-y divide-cream-200">
          {data.items.length === 0 && <p className="p-6 text-center text-sm text-ink-400">No notifications yet.</p>}
          {data.items.map((n) => (
            <Link key={n.id} href={n.orderId ? `/orders/${n.orderId}` : "/profile"} onClick={() => setOpen(false)} className="block px-5 py-3.5 hover:bg-cream-100">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-semibold text-ink">{n.title}</p>
                <span className="shrink-0 text-xs text-ink-300">{timeAgo(n.createdAt)}</span>
              </div>
              <p className="mt-0.5 text-sm text-ink-500">{n.body}</p>
            </Link>
          ))}
        </div>
      </Dialog>
    </>
  );
}

export function SubHeader({ title, back = "/menu", right }: { title: React.ReactNode; back?: string; right?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-30 border-b border-cream-200 bg-cream/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-xl items-center gap-2 px-3">
        <Link href={back} className="rounded-full p-2 text-ink hover:bg-cream-200" aria-label="Back">
          <ChevronLeft className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 truncate text-[15px] font-bold">{title}</h1>
        <ThemeToggle />
        {right}
      </div>
    </header>
  );
}

export function AccountButton({ name }: { name?: string | null }) {
  return name ? (
    <Link href="/profile" className="flex items-center gap-2 rounded-full border border-cream-300 bg-surface py-1 pl-1 pr-3 text-sm font-semibold hover:bg-cream-100">
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-clay text-xs font-bold text-white">{name[0]}</span>
      <span className="max-w-[90px] truncate">{name.split(" ")[0]}</span>
    </Link>
  ) : (
    <Link href="/login?next=/menu" className={cn("flex items-center gap-1.5 rounded-full bg-ink px-3.5 py-2 text-sm font-semibold text-cream-50")}>
      <UserRound className="h-4 w-4" /> Login
    </Link>
  );
}
