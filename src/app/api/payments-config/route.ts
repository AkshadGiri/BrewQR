import { route } from "@/lib/api";
import { prisma } from "@/lib/db";
import { activeProvider } from "@/lib/payments/gateway";
import { demoMode } from "@/lib/demo";

export const GET = route(async () => {
  const provider = activeProvider();
  const cafe = await prisma.cafe.findFirst({ select: { upiId: true, upiQrImage: true } });
  return {
    provider,
    onlineUpi: provider !== null,
    upiQr: !!(cafe?.upiId || cafe?.upiQrImage),
    demo: provider === "MOCK",
    demoMode: demoMode(),
  };
});
