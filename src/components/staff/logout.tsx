"use client";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { api } from "@/lib/client/api";
import { resetSocket } from "@/lib/client/socket";
import { cn } from "@/lib/utils";

export function LogoutButton({ className, label = true }: { className?: string; label?: boolean }) {
  const router = useRouter();
  return (
    <button
      className={cn("inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition hover:bg-black/5", className)}
      onClick={async () => {
        await api("/api/auth/logout", { body: {} }).catch(() => {});
        resetSocket();
        router.replace("/login");
        router.refresh();
      }}
    >
      <LogOut className="h-4 w-4" /> {label && "Sign out"}
    </button>
  );
}

export function LiveDot({ on }: { on: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold" title={on ? "Real-time connected" : "Reconnecting… (polling fallback active)"}>
      <span className={cn("h-2 w-2 rounded-full", on ? "bg-[#4CC26A] shadow-[0_0_0_3px_rgba(76,194,106,0.25)]" : "bg-saffron")} />
      {on ? "Live" : "Polling"}
    </span>
  );
}
