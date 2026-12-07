import { guard } from "@/lib/guard";

export const metadata = { title: "Kitchen display" };
export default async function KitchenLayout({ children }: { children: React.ReactNode }) {
  await guard(["KITCHEN", "OWNER"], "/kitchen");
  return children;
}
