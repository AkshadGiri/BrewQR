/**
 * Runtime environment helpers. Production is strict: the simulated payment
 * gateway is unavailable and missing configuration stops the server at boot
 * instead of failing on the first customer's order.
 */

export const isProduction = () => process.env.NODE_ENV === "production";

/** Session cookies are Secure in production unless explicitly disabled (e.g. plain-HTTP LAN install). */
export function cookieSecure() {
  if (process.env.COOKIE_SECURE === "true") return true;
  if (process.env.COOKIE_SECURE === "false") return false;
  return isProduction();
}

/** The simulated UPI gateway exists for local development and automated tests only. */
export const mockGatewayAllowed = () => !isProduction();

/** Throws with every problem listed when the production configuration is incomplete. */
export function validateProductionEnv() {
  if (!isProduction()) return { warnings: [] as string[] };
  const env = process.env;
  const errors: string[] = [];
  const warnings: string[] = [];
  const required = ["DATABASE_URL", "PUBLIC_BASE_URL"];
  for (const k of required) if (!env[k]?.trim()) errors.push(`${k} is required`);
  // Razorpay is optional. If any of its keys is set, all three must be set.
  const rzp = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"];
  if (rzp.some((k) => env[k]?.trim())) for (const k of rzp) if (!env[k]?.trim()) errors.push(`${k} is required when Razorpay is used`);

  if ((env.PAYMENT_GATEWAY ?? "").toLowerCase() === "mock") errors.push("PAYMENT_GATEWAY=mock is not allowed in production");
  if (env.DEMO_MODE === "true") errors.push("DEMO_MODE=true is not allowed in production");
  if (env.PUBLIC_BASE_URL && !/^https:\/\//.test(env.PUBLIC_BASE_URL)) warnings.push("PUBLIC_BASE_URL is not https:// — customers' phones and Razorpay expect HTTPS");
  if (env.RAZORPAY_KEY_ID?.startsWith("rzp_test_")) warnings.push("Razorpay TEST keys are in use — no real money will be collected");
  if (env.COOKIE_SECURE === "false") warnings.push("COOKIE_SECURE=false — session cookies will be sent over plain HTTP");

  if (errors.length) {
    throw new Error(`Invalid production configuration:\n  - ${errors.join("\n  - ")}\nSee .env.example and docs/DEPLOYMENT.md.`);
  }
  return { warnings };
}
