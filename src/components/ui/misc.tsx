"use client";
import * as React from "react";
import { cn } from "@/lib/utils";
import { formatINR } from "@/lib/money";

export function Money({ paise, className, decimals }: { paise: number; className?: string; decimals?: boolean }) {
  return <span className={cn("tabular-nums", className)}>{formatINR(paise, { decimals })}</span>;
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn("inline-block h-5 w-5 animate-spin rounded-full border-2 border-clay border-r-transparent", className)} aria-label="Loading" />;
}

export function EmptyState({ icon, title, body, action }: { icon?: React.ReactNode; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon && <div className="mb-3 rounded-2xl bg-cream-200 p-3 text-ink-400">{icon}</div>}
      <p className="font-semibold text-ink">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-ink-400">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Food photo with a warm fallback if the remote image fails to load. */
export function FoodImage({ src, alt, className }: { src?: string | null; alt: string; className?: string }) {
  const [failed, setFailed] = React.useState(!src);
  if (failed)
    return (
      <div className={cn("flex items-center justify-center bg-gradient-to-br from-cream-200 to-clay-100 font-display text-2xl font-semibold text-clay-700", className)} aria-label={alt}>
        {alt
          .split(" ")
          .slice(0, 2)
          .map((w) => w[0])
          .join("")}
      </div>
    );
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src!} alt={alt} loading="lazy" onError={() => setFailed(true)} className={cn("object-cover", className)} />;
}

export function VegMark({ veg }: { veg: boolean }) {
  return (
    <span className={cn("inline-flex h-3.5 w-3.5 items-center justify-center rounded-[3px] border-[1.5px]", veg ? "border-sage" : "border-berry")} title={veg ? "Vegetarian" : "Non-vegetarian"}>
      <span className={cn("h-1.5 w-1.5 rounded-full", veg ? "bg-sage" : "bg-berry")} />
    </span>
  );
}

export function Stat({ label, value, sub, icon, tone = "default" }: { label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: React.ReactNode; tone?: "default" | "dark" }) {
  return (
    <div className={cn("rounded-2xl border p-4", tone === "dark" ? "border-ink bg-ink text-cream-50" : "border-cream-200 bg-surface shadow-card")}>
      <div className={cn("flex items-center justify-between text-xs font-semibold uppercase tracking-wide", tone === "dark" ? "text-cream-300" : "text-ink-400")}>
        {label}
        {icon}
      </div>
      <div className="mt-2 font-display text-[28px] font-semibold leading-none tracking-tight">{value}</div>
      {sub && <div className={cn("mt-1.5 text-xs", tone === "dark" ? "text-cream-300" : "text-ink-400")}>{sub}</div>}
    </div>
  );
}
