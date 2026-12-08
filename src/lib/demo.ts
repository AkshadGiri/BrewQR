import { isProduction } from "./env";

/**
 * Development only: DEMO_MODE=true marks transactions created by this instance as
 * simulated (Payment.isDemo / WalletLedger.isDemo). Always off in production.
 */
export function demoMode() {
  return !isProduction() && process.env.DEMO_MODE === "true";
}
