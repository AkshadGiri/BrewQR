import type { PaymentMethod } from "@prisma/client";
import { prisma } from "../db";
import { Errors } from "../errors";
import type { Actor } from "../audit";
import type { PaymentMethodService, RefundInput } from "./types";
import { razorpayService } from "./razorpay.service";
import { walletService } from "./wallet.service";
import { counterService } from "./counter.service";
import { udhaarService } from "./udhaar.service";

export { razorpayService, walletService, counterService, udhaarService };

/** Registry: one independent implementation per method. */
export const paymentServices: Record<PaymentMethod, PaymentMethodService> = {
  UPI: razorpayService,
  WALLET: walletService,
  COUNTER: counterService,
  UDHAAR: udhaarService,
};

/** Owner-only full refund / reversal, routed to the method's own implementation. */
export async function refundPayment(paymentId: string, actor: Actor, input: RefundInput) {
  if (actor.role !== "OWNER") throw Errors.forbidden("Only the owner can issue refunds");
  if (!input.reason || input.reason.trim().length < 3) throw Errors.invalid("A refund reason is required");
  const p = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!p) throw Errors.notFound("Payment");
  return paymentServices[p.method].refund(paymentId, actor, { ...input, reason: input.reason.trim() });
}
