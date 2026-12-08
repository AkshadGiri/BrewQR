import * as React from "react";
import { cn } from "@/lib/utils";

const tones = {
  neutral: "bg-cream-200 text-ink-600",
  dark: "bg-ink text-cream-50",
  clay: "bg-clay-50 text-clay-700",
  sage: "bg-sage-50 text-sage-700",
  saffron: "bg-saffron-50 text-saffron-700",
  berry: "bg-berry-50 text-berry",
  sky: "bg-sky-50 text-sky",
} as const;

export type Tone = keyof typeof tones;

export function Badge({ tone = "neutral", className, ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", tones[tone], className)} {...p} />;
}

export function DemoBadge({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded border border-dashed border-saffron px-1.5 py-px font-mono text-[10px] font-bold tracking-wider text-saffron-700", className)} title="Simulated transaction — no real money moved">
      TEST
    </span>
  );
}

const PAYMENT_TONE: Record<string, Tone> = {
  INITIATED: "neutral",
  PENDING: "saffron",
  AUTHORIZED: "sky",
  PAID: "sage",
  FAILED: "berry",
  REJECTED: "berry",
  REFUND_PENDING: "saffron",
  REFUNDED: "neutral",
};
export function PaymentStatusBadge({ status }: { status: string }) {
  const label = status === "AUTHORIZED" ? "AUTHORIZED" : status.replace("_", " ");
  return <Badge tone={PAYMENT_TONE[status] ?? "neutral"}>{label}</Badge>;
}

const ORDER_TONE: Record<string, Tone> = { PENDING_PAYMENT: "saffron", CONFIRMED: "sky", COMPLETED: "sage", CANCELLED: "berry" };
export function OrderStatusBadge({ status }: { status: string }) {
  return <Badge tone={ORDER_TONE[status] ?? "neutral"}>{status === "PENDING_PAYMENT" ? "AWAITING PAYMENT" : status}</Badge>;
}

export const METHOD_LABEL: Record<string, string> = { UPI: "UPI", WALLET: "Wallet", COUNTER: "Cash/Card", UDHAAR: "Udhaar" };
