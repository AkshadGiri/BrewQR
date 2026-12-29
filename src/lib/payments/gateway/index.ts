import type { GatewayProvider } from "@prisma/client";
import { RazorpayGateway } from "./razorpay";
import { MockGateway } from "./mock";
import type { PaymentGateway } from "./types";
import { isProduction, mockGatewayAllowed } from "../../env";

export * from "./types";

type Overrides = { razorpay?: PaymentGateway; mock?: PaymentGateway };
const g = globalThis as unknown as { __brewqrGateways?: Overrides };

/** Tests may inject gateways (e.g. RazorpayGateway with a stubbed HTTP layer). */
export function setGatewayOverrides(o: Overrides | undefined) {
  g.__brewqrGateways = o;
}

export function razorpayConfigured() {
  return !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

/**
 * Which provider NEW online (gateway) UPI payments use, or null when online UPI is off.
 * PAYMENT_GATEWAY = razorpay | mock | auto (default).
 * Production uses Razorpay only when its keys are set. Without them the cafe takes UPI
 * through its own QR code, confirmed by the cashier (see counter.service.ts).
 */
export function activeProvider(): GatewayProvider | null {
  if (isProduction()) return razorpayConfigured() ? "RAZORPAY" : null;
  const mode = (process.env.PAYMENT_GATEWAY ?? "auto").toLowerCase();
  if (mode === "razorpay") return "RAZORPAY";
  if (mode === "mock") return "MOCK";
  if (mode === "off" || mode === "none") return null;
  return razorpayConfigured() || g.__brewqrGateways?.razorpay ? "RAZORPAY" : "MOCK";
}

/** Online UPI through a payment gateway is available. */
export const onlineUpiEnabled = () => activeProvider() !== null;

let rzp: RazorpayGateway | undefined;
let mock: MockGateway | undefined;

export function getGateway(provider: GatewayProvider): PaymentGateway {
  if (provider === "RAZORPAY") {
    if (g.__brewqrGateways?.razorpay) return g.__brewqrGateways.razorpay;
    rzp ??= new RazorpayGateway(process.env.RAZORPAY_KEY_ID ?? "", process.env.RAZORPAY_KEY_SECRET ?? "", process.env.RAZORPAY_WEBHOOK_SECRET ?? "");
    return rzp;
  }
  if (!mockGatewayAllowed()) throw new Error("The simulated payment gateway is disabled in production");
  if (g.__brewqrGateways?.mock) return g.__brewqrGateways.mock;
  mock ??= new MockGateway();
  return mock;
}

export function getMockGateway(): MockGateway {
  const m = getGateway("MOCK");
  if (!(m instanceof MockGateway)) throw new Error("Mock gateway overridden");
  return m;
}
