"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/client/api";
import { resetSocket } from "@/lib/client/socket";
import { cn } from "@/lib/utils";

export function DemoLoginButton({ email, password, children, className, next }: { email: string; password: string; children: React.ReactNode; className?: string; next?: string }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  return (
    <button
      disabled={busy}
      className={cn("disabled:opacity-60", className)}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await api<{ redirect: string }>("/api/auth/login", { body: { identifier: email, password } });
          resetSocket();
          router.push(next ?? r.redirect);
          router.refresh();
        } catch (e) {
          toast.error((e as Error).message);
          setBusy(false);
        }
      }}
    >
      {children}
    </button>
  );
}
