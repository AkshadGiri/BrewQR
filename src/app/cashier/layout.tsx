import { guard } from "@/lib/guard";

export const metadata = { title: "Cashier" };
export default async function CashierLayout({ children }: { children: React.ReactNode }) {
  await guard(["CASHIER", "OWNER"], "/cashier");
  return children;
}
