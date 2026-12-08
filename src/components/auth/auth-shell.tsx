import Link from "next/link";
import { QrCode } from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";

export function AuthShell({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh items-center justify-center bg-cream px-4 py-10">
      <ThemeToggle className="absolute right-4 top-4" />
      <div className="w-full max-w-sm">
        <Link href="/" className="mx-auto mb-6 flex w-fit items-center gap-2"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink text-cream-50"><QrCode className="h-5 w-5" /></span><span className="font-display text-xl font-semibold">BrewQR</span></Link>
        <div className="rounded-3xl border border-cream-200 bg-surface p-6 shadow-lift">
          <h1 className="font-display text-3xl font-semibold">{title}</h1>
          <p className="mb-6 mt-1 text-sm text-ink-400">{sub}</p>
          {children}
        </div>
      </div>
    </div>
  );
}
