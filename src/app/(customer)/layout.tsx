import { CartProvider } from "@/components/customer/cart";

export default function CustomerLayout({ children }: { children: React.ReactNode }) {
  return (
    <CartProvider>
      <div className="min-h-dvh bg-cream">{children}</div>
    </CartProvider>
  );
}
