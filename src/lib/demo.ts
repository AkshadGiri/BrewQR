/**
 * DEMO_MODE=true marks every transaction created by this instance as simulated
 * (Payment.isDemo / WalletLedger.isDemo) and shows a DEMO ribbon in the UI.
 * UPI payments through the mock gateway are ALWAYS demo, regardless of this flag.
 */
export function demoMode() {
  return process.env.DEMO_MODE === "true";
}
