import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import "./globals.css";
import { demoMode } from "@/lib/demo";
import { isProduction } from "@/lib/env";
import { activeProvider } from "@/lib/payments/gateway";
import { themeInitScript } from "@/lib/theme";

export const metadata: Metadata = {
  title: { default: "BrewQR", template: "%s · BrewQR" },
  description: "Order and pay from your table.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#EEF2F6" },
    { media: "(prefers-color-scheme: dark)", color: "#0A1221" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const simulated = !isProduction() && (demoMode() || activeProvider() === "MOCK");
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        {simulated && (
          <div className="no-print border-b border-dashed border-saffron/60 bg-saffron-50 px-3 py-1 text-center font-mono text-[10px] font-bold tracking-wider text-saffron-700">
            DEVELOPMENT · payments are simulated
          </div>
        )}
        {children}
        <Toaster position="top-center" richColors closeButton toastOptions={{ style: { fontFamily: "inherit" } }} />
      </body>
    </html>
  );
}
