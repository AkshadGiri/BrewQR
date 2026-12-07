import { guard } from "@/lib/guard";
import { prisma } from "@/lib/db";
import { AdminSidebar } from "@/components/admin/sidebar";

export const metadata = { title: { default: "Owner console", template: "%s · Owner · BrewQR" } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await guard(["OWNER"], "/admin");
  const cafe = await prisma.cafe.findUniqueOrThrow({ where: { id: user.cafeId } });
  return (
    <div className="min-h-dvh bg-cream lg:flex">
      <AdminSidebar cafe={cafe.name} user={user.name} />
      <main className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">{children}</main>
    </div>
  );
}
