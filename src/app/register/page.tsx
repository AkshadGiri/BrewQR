"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { resetSocket } from "@/lib/client/socket";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/input";
import { Spinner } from "@/components/ui/misc";
import { AuthShell } from "@/components/auth/auth-shell";

export default function RegisterPage() {
  return (
    <React.Suspense fallback={<div className="flex min-h-dvh items-center justify-center"><Spinner /></div>}>
      <Register />
    </React.Suspense>
  );
}

function Register() {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const [f, setF] = React.useState({ name: "", phone: "", email: "", password: "" });
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <AuthShell title="Create account" sub="Takes 20 seconds. Your wallet and order history live here.">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api("/api/auth/register", { body: { ...f, phone: f.phone.replace(/\D/g, "").slice(-10) } });
            resetSocket();
            toast.success("Welcome to BrewQR!");
            router.push(next || "/menu");
            router.refresh();
          } catch (err) {
            toast.error((err as Error).message);
            setBusy(false);
          }
        }}
      >
        <Field label="Full name" htmlFor="n"><Input id="n" value={f.name} onChange={set("name")} autoComplete="name" required /></Field>
        <Field label="Mobile number" htmlFor="p"><Input id="p" type="tel" inputMode="tel" value={f.phone} onChange={set("phone")} autoComplete="tel" placeholder="98765 43210" required /></Field>
        <Field label="Email (optional)" htmlFor="e"><Input id="e" type="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={f.email} onChange={set("email")} autoComplete="email" /></Field>
        <Field label="Password" htmlFor="pw" hint="At least 6 characters"><Input id="pw" type="password" value={f.password} onChange={set("password")} autoComplete="new-password" required /></Field>
        <Button type="submit" size="lg" className="w-full" loading={busy}>Create account</Button>
      </form>
      <p className="mt-6 text-center text-sm text-ink-400">Already have an account? <Link href={`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-clay underline underline-offset-2">Sign in</Link></p>
    </AuthShell>
  );
}
