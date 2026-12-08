"use client";
import * as React from "react";
import Link from "next/link";
import { Search, ChevronRight } from "lucide-react";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { formatINR } from "@/lib/money";
import { PageHeader } from "@/components/admin/sidebar";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState, Spinner } from "@/components/ui/misc";

type C = { id: string; name: string; phone: string | null; email: string | null; walletPaise: number; orders: number; spentPaise: number; credit: { isEnabled: boolean; limitPaise: number; outstandingPaise: number } | null };

export default function CustomersPage() {
  const [q, setQ] = React.useState("");
  const [list, setList] = React.useState<C[] | null>(null);
  React.useEffect(() => {
    const t = setTimeout(() => api<{ customers: C[] }>(`/api/admin/customers?q=${encodeURIComponent(q)}`).then((r) => setList(r.customers)), 200);
    return () => clearTimeout(t);
  }, [q]);
  const totals = list?.reduce((a, c) => ({ wallet: a.wallet + c.walletPaise, out: a.out + (c.credit?.outstandingPaise ?? 0) }), { wallet: 0, out: 0 });
  return (
    <div>
      <PageHeader title="Customers" sub={totals ? `Wallet liability ${formatINR(totals.wallet)} · Udhaar outstanding ${formatINR(totals.out)}` : "Wallets and Udhaar credit"} />
      <Card className="mb-4 p-4"><label className="relative block"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" /><Input className="pl-9" placeholder="Search name, phone, email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search customers" /></label></Card>
      <Card className="overflow-hidden">
        {!list ? <div className="flex justify-center py-16"><Spinner /></div> : list.length === 0 ? <EmptyState title="No customers found" /> : (
          <ul className="divide-y divide-cream-200">
            {list.map((c) => (
              <li key={c.id}>
                <Link href={`/admin/customers/${c.id}`} className="grid grid-cols-2 items-center gap-3 px-5 py-4 hover:bg-cream-50 md:grid-cols-[1.4fr_1fr_1fr_1.4fr_24px]">
                  <div className="min-w-0"><p className="truncate font-bold">{c.name}</p><p className="truncate text-xs text-ink-400">{c.phone} · {c.email}</p></div>
                  <div className="text-right md:text-left"><p className="text-xs text-ink-400">{c.orders} orders</p><p className="font-semibold tabular-nums">{formatINR(c.spentPaise)}</p></div>
                  <div><p className="text-xs text-ink-400">Wallet</p><p className="font-semibold tabular-nums">{formatINR(c.walletPaise)}</p></div>
                  <div className="text-right md:text-left">
                    {c.credit ? (
                      <>
                        <p className="flex items-center gap-1.5 text-xs text-ink-400 md:justify-start">Udhaar <Badge tone={c.credit.isEnabled ? "sage" : "berry"}>{c.credit.isEnabled ? "on" : "off"}</Badge></p>
                        <p className={cn("font-semibold tabular-nums", c.credit.outstandingPaise > 0 && "text-saffron-700")}>{formatINR(c.credit.outstandingPaise)} <span className="text-xs font-normal text-ink-400">/ {formatINR(c.credit.limitPaise)}</span></p>
                      </>
                    ) : <p className="text-xs text-ink-300">No credit account</p>}
                  </div>
                  <ChevronRight className="hidden h-4 w-4 text-ink-300 md:block" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
