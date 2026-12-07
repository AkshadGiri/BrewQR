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

export default function LoginPage() {
  return (
    <React.Suspense fallback={<div className="flex min-h-dvh items-center justify-center"><Spinner /></div>}>
      <Login />
    </React.Suspense>
  );
}

function Login() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = sp.get("next");
  const [identifier, setId] = React.useState("");
  const [password, setPw] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ redirect: string; role: string }>("/api/auth/login", { body: { identifier, password } });
      resetSocket();
      router.push(next && r.role === "CUSTOMER" ? next : r.redirect);
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Welcome back" sub="Sign in to order, pay and track — or to open your staff console.">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email or mobile" htmlFor="id"><Input id="id" autoComplete="username" value={identifier} onChange={(e) => setId(e.target.value)} placeholder="you@example.com or 98765 43210" required /></Field>
        <Field label="Password" htmlFor="pw"><Input id="pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPw(e.target.value)} required /></Field>
        <Button type="submit" size="lg" className="w-full" loading={busy}>Sign in</Button>
      </form>
      <p className="mt-6 text-center text-sm text-ink-400">New here? <Link href={`/register${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-clay underline underline-offset-2">Create a customer account</Link></p>
      <p className="mt-2 text-center text-xs text-ink-300">Demo accounts are listed on the <Link href="/" className="underline">home page</Link>.</p>
    </AuthShell>
  );
}
