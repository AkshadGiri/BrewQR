import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-cream px-6 text-center">
      <p className="font-display text-6xl font-semibold text-clay">404</p>
      <p className="mt-2 text-lg font-semibold">This page wandered off for a coffee.</p>
      <Link href="/" className="mt-6 rounded-xl bg-ink px-5 py-3 text-sm font-semibold text-cream-50">Back home</Link>
    </div>
  );
}
