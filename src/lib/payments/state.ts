import type { PaymentStatus, OrderStatus, KotStatus } from "@prisma/client";
import { AppError } from "../errors";

/**
 * Payment state machine. Any transition not listed here is rejected.
 *
 * INITIATED ─► PENDING ─► AUTHORIZED ─► PAID ─► REFUND_PENDING ─► REFUNDED
 *     │           │            │          └──────────────────────► REFUNDED (wallet / counter: instant)
 *     │           ├─► FAILED ◄─┘
 *     │           └─► REJECTED (cashier)
 *     └─► PAID (wallet: atomic) / AUTHORIZED (udhaar: credit granted)
 *
 * FAILED ─► PENDING  : customer retries UPI on the same order
 * FAILED ─► PAID     : a later gateway attempt on the same provider order was captured
 * FAILED ─► REFUND_PENDING : money captured after the order was cancelled (late capture)
 * AUTHORIZED ─► REFUNDED   : udhaar order reversed (credit ledger REVERSAL)
 * REFUND_PENDING ─► PAID   : gateway refund failed, money remains with the cafe
 */
export const PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  INITIATED: ["PENDING", "AUTHORIZED", "PAID", "FAILED"],
  PENDING: ["AUTHORIZED", "PAID", "FAILED", "REJECTED"],
  AUTHORIZED: ["PAID", "FAILED", "REFUND_PENDING", "REFUNDED"],
  PAID: ["REFUND_PENDING", "REFUNDED"],
  FAILED: ["PENDING", "PAID", "REFUND_PENDING"],
  REJECTED: [],
  REFUND_PENDING: ["REFUNDED", "PAID"],
  REFUNDED: [],
};

export function canTransition(from: PaymentStatus, to: PaymentStatus) {
  return PAYMENT_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from: PaymentStatus, to: PaymentStatus) {
  if (!canTransition(from, to)) throw new AppError("INVALID_TRANSITION", `Payment cannot move from ${from} to ${to}`, 409);
}

/** All states from which `to` may be reached — used for compare-and-swap updates. */
export function sourcesFor(to: PaymentStatus): PaymentStatus[] {
  return (Object.keys(PAYMENT_TRANSITIONS) as PaymentStatus[]).filter((s) => PAYMENT_TRANSITIONS[s].includes(to));
}

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING_PAYMENT: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export const KOT_TRANSITIONS: Record<KotStatus, KotStatus[]> = {
  NEW: ["PREPARING"],
  PREPARING: ["READY"],
  READY: ["SERVED"],
  SERVED: [],
};

export function assertKotTransition(from: KotStatus, to: KotStatus) {
  if (!KOT_TRANSITIONS[from].includes(to)) throw new AppError("INVALID_TRANSITION", `KOT cannot move from ${from} to ${to}`, 409);
}

/** Statuses that represent money actually collected by the cafe (for analytics). */
export const COLLECTED: PaymentStatus[] = ["PAID"];
