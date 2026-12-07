import type { Metadata, Viewport } from "next";
import { Toaster } from "sonner";
import "./globals.css";
import { demoMode } from "@/lib/demo";
import { activeProvider } from "@/lib/payments/gateway";

export const metadata: Metadata = {
  title: { default: "BrewQR — QR ordering for cafes", template: "%s · BrewQR" },
  description: "Scan, order and pay from your table. Kitchen display, cashier approvals and owner analytics in one system.",
};

export const viewport: Viewport = { themeColor: "#F6F1EA", width: "device-width", initialScale: 1, maximumScale: 1 };

export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        {(demoMode() || activeProvider() === "MOCK") && (
          <div className="no-print border-b border-dashed border-saffron/60 bg-[#FFF7E6] px-3 py-1 text-center font-mono text-[10px] font-bold tracking-wider text-[#8a5a07]">
            DEMO MODE · simulated transactions{activeProvider() === "MOCK" ? " · UPI via demo gateway" : ""}
          </div>
        )}
        {children}
        <Toaster position="top-center" richColors closeButton toastOptions={{ style: { fontFamily: "inherit" } }} />
      </body>
    </html>
  );
}
