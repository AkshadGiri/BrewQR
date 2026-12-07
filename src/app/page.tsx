import Link from "next/link";
import { ArrowRight, ChefHat, HandCoins, LayoutDashboard, QrCode, Smartphone, ShieldCheck, Zap, Database } from "lucide-react";
import { prisma } from "@/lib/db";
import { currentUser, homeForRole } from "@/lib/auth";
import { DemoLoginButton } from "@/components/auth/demo-login";

export const dynamic = "force-dynamic";

const ROLES = [
  { role: "Customer", email: "aarav@brewqr.demo", pw: "Customer@123", icon: Smartphone, desc: "Scan, browse, customise, pay four ways, track live.", note: "Wallet + Udhaar enabled", next: "/menu" },
  { role: "Cashier", email: "cashier@brewqr.demo", pw: "Cashier@123", icon: HandCoins, desc: "Approve or reject cash/card payments in real time.", note: "Pending requests waiting" },
  { role: "Kitchen", email: "kitchen@brewqr.demo", pw: "Kitchen@123", icon: ChefHat, desc: "KOT board — New, Preparing, Ready, with sound alerts.", note: "Live KOTs on the board" },
  { role: "Owner", email: "owner@brewqr.demo", pw: "Owner@123", icon: LayoutDashboard, desc: "Revenue, payments, Udhaar control, menu, QR, audit.", note: "Two weeks of history" },
];

export default async function Home() {
  const [cafe, user, tables] = await Promise.all([
    prisma.cafe.findFirst({ orderBy: { createdAt: "asc" } }),
    currentUser(),
    process.env.DEMO_MODE !== "false" ? prisma.cafeTable.findMany({ where: { isActive: true }, orderBy: { number: "asc" }, take: 10, include: { qrTokens: { where: { isActive: true }, take: 1 } } }) : Promise.resolve([]),
  ]);

  return (
    <div className="min-h-dvh bg-cream">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink text-cream-50"><QrCode className="h-5 w-5" /></span>
          <span className="font-display text-xl font-semibold">BrewQR</span>
        </div>
        {user ? (
          <Link href={homeForRole(user.role)} className="flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-cream-50">Continue as {user.name.split(" ")[0]} <ArrowRight className="h-4 w-4" /></Link>
        ) : (
          <Link href="/login" className="rounded-full border border-cream-300 bg-white px-4 py-2 text-sm font-semibold">Sign in</Link>
        )}
      </header>

      <section className="mx-auto grid max-w-6xl gap-10 px-5 pb-14 pt-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-clay-100 bg-clay-50 px-3 py-1 text-xs font-bold uppercase tracking-[0.15em] text-clay-700">QR ordering · payments · kitchen</p>
          <h1 className="mt-5 font-display text-[44px] font-semibold leading-[1.02] tracking-tight sm:text-6xl">
            From table scan<br />to served plate,<br /><span className="italic text-clay">without the wait.</span>
          </h1>
          <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-ink-500">
            {cafe?.name ?? "Your cafe"} runs on BrewQR: customers order from their phone, pay by UPI, wallet, counter or Udhaar, and the kitchen sees every paid order instantly.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href={tables[4]?.qrTokens[0] ? `/t/${tables[4].qrTokens[0].token}` : "/menu"} className="inline-flex items-center gap-2 rounded-2xl bg-clay px-6 py-3.5 text-[15px] font-bold text-white shadow-lift transition hover:bg-clay-600">
              <QrCode className="h-5 w-5" /> Simulate scanning Table 5
            </Link>
            <Link href="/menu" className="inline-flex items-center gap-2 rounded-2xl border border-cream-300 bg-white px-6 py-3.5 text-[15px] font-bold">View menu</Link>
          </div>
          <div className="mt-8 grid max-w-lg grid-cols-3 gap-3 text-xs text-ink-500">
            {[
              [ShieldCheck, "Server-verified payments"],
              [Zap, "Real-time via Socket.IO"],
              [Database, "Immutable ledgers"],
            ].map(([Icon, t], i) => {
              const I = Icon as typeof ShieldCheck;
              return (
                <div key={i} className="flex items-center gap-2 rounded-xl bg-white/70 px-3 py-2 ring-1 ring-cream-200"><I className="h-4 w-4 shrink-0 text-clay" /> {t as string}</div>
              );
            })}
          </div>
        </div>

        <div className="rounded-[2rem] border border-cream-200 bg-white p-5 shadow-lift">
          <p className="px-1 text-xs font-bold uppercase tracking-[0.15em] text-ink-400">One-click demo — pick a role</p>
          <div className="mt-3 space-y-2.5">
            {ROLES.map((r) => (
              <DemoLoginButton key={r.role} email={r.email} password={r.pw} next={r.next} className="group flex w-full items-center gap-4 rounded-2xl border border-cream-200 bg-cream-50 p-4 text-left transition hover:border-ink hover:bg-white">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-ink text-cream-50 transition group-hover:bg-clay"><r.icon className="h-6 w-6" /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[15px] font-bold">{r.role}<span className="rounded-md bg-cream-200 px-1.5 py-0.5 text-[10px] font-semibold text-ink-500">{r.note}</span></span>
                  <span className="block text-sm text-ink-400">{r.desc}</span>
                  <span className="mt-0.5 block font-mono text-[11px] text-ink-300">{r.email} · {r.pw}</span>
                </span>
                <ArrowRight className="h-5 w-5 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-ink" />
              </DemoLoginButton>
            ))}
          </div>
          <p className="mt-3 px-1 text-xs text-ink-400">Tip: open Customer, Cashier and Kitchen in separate browser windows (or on your phone) to watch updates flow in real time.</p>
        </div>
      </section>

      {tables.length > 0 && (
        <section id="tables" className="border-t border-cream-200 bg-white/60">
          <div className="mx-auto max-w-6xl px-5 py-10">
            <h2 className="font-display text-2xl font-semibold">Demo table QR links</h2>
            <p className="mt-1 text-sm text-ink-400">Each link is what a table&apos;s printed QR code opens. Printable QR codes are in Owner → Tables &amp; QR.</p>
            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              {tables.map((t) =>
                t.qrTokens[0] ? (
                  <Link key={t.id} href={`/t/${t.qrTokens[0].token}`} className="flex items-center justify-between rounded-2xl border border-cream-200 bg-white px-4 py-3 text-sm font-bold transition hover:border-ink">
                    <span>Table {t.number}</span>
                    <span className="text-xs font-medium text-ink-300">{t.zone}</span>
                  </Link>
                ) : null,
              )}
            </div>
          </div>
        </section>
      )}
      <footer className="mx-auto max-w-6xl px-5 py-8 text-xs text-ink-300">BrewQR · Next.js · PostgreSQL · Prisma · Socket.IO · Razorpay. Demo transactions are clearly marked DEMO.</footer>
    </div>
  );
}
