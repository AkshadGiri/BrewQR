/** All money in BrewQR is integer paise. These helpers are the ONLY place rupees appear. */

export function assertPaise(n: number, label = "amount"): number {
  if (!Number.isSafeInteger(n)) throw new Error(`${label} must be an integer number of paise`);
  return n;
}

export function rupeesToPaise(rupees: number | string): number {
  const s = String(rupees).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error("Invalid rupee amount");
  const [whole, frac = ""] = s.split(".");
  return Number(whole) * 100 + Number((frac + "00").slice(0, 2));
}

export function formatINR(paise: number, opts: { decimals?: boolean } = {}): string {
  const neg = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const p = abs % 100;
  const showDec = opts.decimals ?? p !== 0;
  const r = rupees.toLocaleString("en-IN");
  return `${neg ? "−" : ""}₹${r}${showDec ? "." + String(p).padStart(2, "0") : ""}`;
}

/** Tax in basis points, rounded half-up to the nearest paisa. */
export function percentOf(paise: number, bps: number): number {
  return Math.floor((paise * bps + 5000) / 10000);
}
