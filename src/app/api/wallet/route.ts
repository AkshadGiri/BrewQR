import { prisma } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { getOrCreateWallet } from "@/lib/payments/wallet.service";

export const GET = route(async () => {
  const user = await requireUser(["CUSTOMER"]);
  const wallet = await getOrCreateWallet(prisma, user.id);
  const entries = await prisma.walletLedger.findMany({ where: { walletId: wallet.id }, orderBy: { createdAt: "desc" }, take: 50 });
  return { balancePaise: wallet.balancePaise, entries };
});
