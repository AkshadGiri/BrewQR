import Link from "next/link";
import type { Role } from "@prisma/client";
import { ArrowRight, MapPin, Phone, QrCode, ScanLine, UtensilsCrossed, Wallet } from "lucide-react";
import { prisma } from "@/lib/db";
import { currentUser, homeForRole } from "@/lib/auth";
import { LogoutButton } from "@/components/staff/logout";
import { ThemeToggle } from "@/components/theme-toggle";

export const dynamic = "force-dynamic";

const STEPS = [
  { icon: ScanLine, title: "Scan your table's QR", body: "Point your phone camera at the code on your table. No app to install." },
  { icon: UtensilsCrossed, title: "Pick and customise", body: "Browse the menu, choose sizes and extras, and add a note for the kitchen." },
  { icon: Wallet, title: "Pay your way", body: "UPI, wallet or at the counter. Your order goes to the kitchen as soon as it's paid." },
];

const DESTINATION: Record<Role, string> = {
  OWNER: "Owner console",
  CASHIER: "Cashier desk",
  KITCHEN: "Kitchen board",
  CUSTOMER: "Order now",
};

export default async function Home() {
  const [cafe, user] = await Promise.all([prisma.cafe.findFirst({ orderBy: { createdAt: "asc" } }), currentUser()]);

  return (
    <div className="flex min-h-dvh flex-col bg-cream">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-5 py-5">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink text-cream-50"><QrCode className="h-5 w-5" /></span>
          <span className="font-display text-xl font-semibold">BrewQR</span>
        </Link>
        {user ? (
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href={homeForRole(user.role)} className="flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-cream-50">
              {DESTINATION[user.role]} <ArrowRight className="h-4 w-4" />
            </Link>
            <LogoutButton className="rounded-full border border-cream-300 bg-surface px-4" />
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href="/login" className="rounded-full border border-cream-300 bg-surface px-4 py-2 text-sm font-semibold">Log in</Link>
            <Link href="/register" className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-cream-50">Sign up</Link>
          </div>
        )}
      </header>

      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-5 pb-14 pt-8">
          <p className="inline-flex items-center gap-2 rounded-full border border-clay-100 bg-clay-50 px-3 py-1 text-xs font-bold uppercase tracking-[0.15em] text-clay-700">Order from your table</p>
          <h1 className="mt-5 max-w-3xl font-display text-[44px] font-semibold leading-[1.02] tracking-tight sm:text-6xl">
            Scan. Order. Relax.
            <span className="mt-3 block text-2xl font-medium italic text-clay sm:text-3xl">No queues, no waiting for the bill.</span>
          </h1>
          <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-ink-500">
            Scan the QR code on your table to see the menu, order and pay from your phone. We&apos;ll let you know the moment your food is ready.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/menu" className="inline-flex items-center gap-2 rounded-2xl bg-clay px-6 py-3.5 text-[15px] font-bold text-white shadow-lift transition hover:bg-clay-600">
              View menu <ArrowRight className="h-5 w-5" />
            </Link>
          </div>
        </section>

        <section className="border-t border-cream-200 bg-surface/60">
          <div className="mx-auto grid max-w-6xl gap-4 px-5 py-10 sm:grid-cols-3">
            {STEPS.map((s, i) => (
              <div key={s.title} className="rounded-2xl border border-cream-200 bg-surface p-5">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-ink text-cream-50"><s.icon className="h-5 w-5" /></span>
                <p className="mt-4 text-xs font-bold uppercase tracking-[0.15em] text-ink-300">Step {i + 1}</p>
                <h2 className="mt-1 text-[17px] font-bold">{s.title}</h2>
                <p className="mt-1 text-sm text-ink-400">{s.body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-cream-200">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-6 text-sm text-ink-400 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1.5 sm:flex-row sm:gap-5">
            {cafe?.address && <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" /> {cafe.address}</span>}
            {cafe?.phone && <a href={`tel:${cafe.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 hover:text-ink"><Phone className="h-4 w-4" /> {cafe.phone}</a>}
          </div>
          <div className="flex items-center gap-4 text-xs text-ink-300">
            {!user && <Link href="/login" className="hover:text-ink">Staff login</Link>}
            <span>© {new Date().getFullYear()} BrewQR</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
