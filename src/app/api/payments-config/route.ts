import { route } from "@/lib/api";
import { activeProvider } from "@/lib/payments/gateway";
import { demoMode } from "@/lib/demo";

export const GET = route(async () => ({ provider: activeProvider(), demo: activeProvider() === "MOCK", demoMode: demoMode() }));
