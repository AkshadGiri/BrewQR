import type { GatewayProvider } from "@prisma/client";

/** Shapes mirror Razorpay's REST API entities (amounts in paise). */
export type GatewayOrder = { id: string; amount: number; currency: string; receipt: string; status: string };

export type GatewayPaymentStatus = "created" | "authorized" | "captured" | "refunded" | "failed";

export type GatewayPayment = {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: GatewayPaymentStatus;
  method?: string;
  vpa?: string | null;
  error_code?: string | null;
  error_description?: string | null;
  captured?: boolean;
};

export type GatewayRefund = { id: string; payment_id: string; amount: number; status: "pending" | "processed" | "failed" };

export interface PaymentGateway {
  readonly provider: GatewayProvider;
  /** Public key sent to the browser checkout. */
  readonly keyId: string;
  createOrder(input: { amountPaise: number; receipt: string; notes?: Record<string, string> }): Promise<GatewayOrder>;
  fetchPayment(paymentId: string): Promise<GatewayPayment>;
  fetchOrderPayments(orderId: string): Promise<GatewayPayment[]>;
  capturePayment(paymentId: string, amountPaise: number): Promise<GatewayPayment>;
  refundPayment(paymentId: string, amountPaise: number, notes?: Record<string, string>): Promise<GatewayRefund>;
  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string): boolean;
  verifyWebhookSignature(rawBody: string, signature: string | null): boolean;
}

export class GatewayError extends Error {
  constructor(message: string, public httpStatus?: number, public body?: unknown) {
    super(message);
    this.name = "GatewayError";
  }
}
