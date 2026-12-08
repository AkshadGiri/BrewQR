"use client";
import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export function Dialog({ open, onClose, title, children, className, wide }: { open: boolean; onClose: () => void; title?: React.ReactNode; children: React.ReactNode; className?: string; wide?: boolean }) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <button className="absolute inset-0 animate-fade-in bg-black/50 backdrop-blur-[2px]" aria-label="Close" onClick={onClose} />
      <div className={cn("relative max-h-[92vh] w-full animate-slide-up overflow-y-auto rounded-t-3xl bg-cream-50 shadow-lift sm:animate-fade-in sm:rounded-3xl", wide ? "sm:max-w-3xl" : "sm:max-w-md", className)}>
        {title !== undefined && (
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-cream-200 bg-cream-50/95 px-5 py-4 backdrop-blur">
            <div className="text-base font-bold text-ink">{title}</div>
            <button onClick={onClose} className="rounded-full p-1.5 text-ink-400 hover:bg-cream-200" aria-label="Close dialog">
              <X className="h-5 w-5" />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
