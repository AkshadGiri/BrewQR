import { randomBytes } from "node:crypto";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

export function shortCode(len = 6): string {
  const bytes = randomBytes(len);
  let out = "";
  for (let i = 0; i < len; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

/** Calendar date in India Standard Time (refs should match the cafe's business day). */
function ymd(d = new Date()): string {
  return new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10).replace(/-/g, "");
}

/** Human-readable unique transaction references. Uniqueness is enforced by DB constraints. */
export const ref = {
  payment: () => `PAY-${ymd()}-${shortCode(8)}`,
  wallet: () => `WLT-${ymd()}-${shortCode(8)}`,
  credit: () => `UDH-${ymd()}-${shortCode(8)}`,
  refund: () => `RFD-${ymd()}-${shortCode(8)}`,
};

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}
