import type { GatewayProvider, PaymentMethod, PaymentStatus } from "@prisma/client";
import type { Actor } from "../audit";

export type CheckoutPayload = {
  provider: GatewayProvider;
  isDemo: boolean;
  keyId: string;
  providerOrderId: string;
  amountPaise: number;
  currency: string;
  paymentId: string; // internal
  txnRef: string;
  name: string;
  description: string;
  prefill: { name?: string; email?: string; contact?: string };
};

export type InitiateResult = {
  status: PaymentStatus;
  /** What the customer UI should do next. */
  next: "DONE" | "PAY_AT_COUNTER" | "GATEWAY_CHECKOUT";
  checkout?: CheckoutPayload;
};

export type RefundInput = { reason: string; idempotencyKey: string };
export type RefundResult = { refundId: string; status: "PENDING" | "PROCESSED" | "FAILED"; paymentStatus: PaymentStatus };

/**
 * Common contract implemented by each payment method. Each implementation owns
 * its own validation, transaction lifecycle and ledger — nothing is shared except
 * the payment record/state machine in ./core.ts.
 */
export interface PaymentMethodService {
  readonly method: PaymentMethod;
  /** Start the method's workflow for a freshly created ORDER payment (status INITIATED). */
  initiate(paymentId: string, actor: Actor): Promise<InitiateResult>;
  /** Fully refund / reverse a completed payment. Owner only (enforced by caller + refund service). */
  refund(paymentId: string, actor: Actor, input: RefundInput): Promise<RefundResult>;
}
