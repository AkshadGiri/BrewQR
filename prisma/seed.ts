/* eslint-disable no-console */
import "dotenv/config";
import { PrismaClient, type PaymentMethod, type CounterMode } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

const img = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&q=70`;
const code = (n = 8) => randomBytes(n).toString("hex").slice(0, n).toUpperCase();
const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, "");
let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}${code(4)}`;

type Seeded = { id: string; pricePaise: number; name: string; addOns: { id: string; name: string; groupName: string; pricePaise: number }[] };

const MENU: Record<string, { icon: string; items: { name: string; desc: string; price: number; img: string; veg?: boolean; tags?: string[]; featured?: boolean; prep?: number; addOns?: [string, string, number][] }[] }> = {
  Coffee: {
    icon: "coffee",
    items: [
      { name: "Filter Kaapi", desc: "South-Indian decoction with frothy hot milk, served in a dabarah.", price: 9000, img: "photo-1509042239860-f550ce710b93", featured: true, tags: ["Bestseller"], prep: 4, addOns: [["Size", "Regular", 0], ["Size", "Large", 3000], ["Extras", "Extra shot", 4000], ["Extras", "Jaggery instead of sugar", 1000]] },
      { name: "Cappuccino", desc: "Double espresso, steamed milk and a thick velvety foam cap.", price: 16000, img: "photo-1572442388796-11668a67e53d", prep: 5, addOns: [["Size", "Regular", 0], ["Size", "Large", 4000], ["Milk", "Whole milk", 0], ["Milk", "Oat milk", 5000], ["Milk", "Almond milk", 5000], ["Extras", "Extra shot", 4000], ["Extras", "Hazelnut syrup", 3000]] },
      { name: "Café Latte", desc: "Smooth espresso with silky steamed milk and light microfoam.", price: 17000, img: "photo-1561882468-9110e03e0f78", prep: 5, addOns: [["Size", "Regular", 0], ["Size", "Large", 4000], ["Milk", "Whole milk", 0], ["Milk", "Oat milk", 5000], ["Extras", "Vanilla syrup", 3000], ["Extras", "Caramel drizzle", 3000]] },
      { name: "Cold Brew", desc: "Steeped for 16 hours. Bold, smooth, low acidity, over ice.", price: 19000, img: "photo-1461023058943-07fcbe16d735", featured: true, tags: ["New"], prep: 3, addOns: [["Extras", "Sweet cream", 4000], ["Extras", "Tonic water", 3000]] },
      { name: "Americano", desc: "Espresso lengthened with hot water. Clean and bright.", price: 13000, img: "photo-1495474472287-4d71bcdd2085", prep: 3, addOns: [["Size", "Regular", 0], ["Size", "Large", 3000], ["Extras", "Extra shot", 4000]] },
    ],
  },
  Tea: {
    icon: "leaf",
    items: [
      { name: "Masala Chai", desc: "Assam tea simmered with ginger, cardamom and fresh spices.", price: 7000, img: "photo-1561336313-0bd5e0b27ec8", tags: ["Bestseller"], prep: 5, addOns: [["Size", "Cutting", 0], ["Size", "Full", 2000], ["Extras", "Extra ginger", 500]] },
      { name: "Matcha Latte", desc: "Ceremonial-grade matcha whisked into steamed milk.", price: 22000, img: "photo-1515823064-d6e0c04616a7", prep: 5, addOns: [["Milk", "Whole milk", 0], ["Milk", "Oat milk", 5000], ["Extras", "Honey", 2000]] },
      { name: "Lemon Iced Tea", desc: "Black tea brewed fresh, lemon, mint and a hint of honey.", price: 12000, img: "photo-1556679343-c7306c1976bc", prep: 3 },
    ],
  },
  Breakfast: {
    icon: "egg",
    items: [
      { name: "Avocado Toast", desc: "Sourdough, smashed avocado, chilli flakes, lime and microgreens.", price: 28000, img: "photo-1541519227354-08fa5d50c44d", featured: true, prep: 10, addOns: [["Extras", "Poached egg", 5000], ["Extras", "Feta crumble", 4000]], veg: true },
      { name: "Masala Omelette", desc: "Three-egg omelette with onion, tomato, chilli and coriander, toast on the side.", price: 18000, img: "photo-1525351484163-7529414344d8", veg: false, prep: 10, addOns: [["Extras", "Cheese", 3000], ["Extras", "Extra toast", 2000]] },
      { name: "French Toast", desc: "Brioche soaked in cinnamon custard, maple syrup and berries.", price: 24000, img: "photo-1484723091739-30a097e8f929", prep: 12 },
    ],
  },
  Snacks: {
    icon: "sandwich",
    items: [
      { name: "Bombay Masala Sandwich", desc: "Grilled with spiced potato, green chutney, cucumber and cheese.", price: 16000, img: "photo-1528735602780-2552fd46c7af", tags: ["Bestseller"], prep: 8, addOns: [["Extras", "Extra cheese", 3000]] },
      { name: "Peri Peri Fries", desc: "Crisp fries tossed in house peri peri, garlic aioli dip.", price: 14000, img: "photo-1573080496219-bb080dd4f877", prep: 7, addOns: [["Extras", "Cheese sauce", 4000]] },
      { name: "Chicken Tikka Wrap", desc: "Charred tikka, pickled onions and mint mayo in a soft tortilla.", price: 24000, img: "photo-1626700051175-6818013e1d4f", veg: false, prep: 10 },
    ],
  },
  Meals: {
    icon: "utensils",
    items: [
      { name: "Classic Smash Burger", desc: "Double smashed patty, cheddar, caramelised onion, house sauce.", price: 34000, img: "photo-1568901346375-23c9450c58cd", veg: false, featured: true, prep: 14, addOns: [["Extras", "Extra patty", 9000], ["Extras", "Fries on side", 6000]] },
      { name: "Margherita Pizza", desc: "San Marzano tomato, fresh mozzarella, basil, wood-fired.", price: 38000, img: "photo-1565299624946-b28f40a0ae38", prep: 16, addOns: [["Extras", "Jalapeños", 3000], ["Extras", "Olives", 3000]] },
      { name: "Pesto Penne", desc: "Basil-cashew pesto, roasted cherry tomatoes and parmesan.", price: 32000, img: "photo-1621996346565-e3dbc646d9a9", prep: 14 },
      { name: "Buddha Bowl", desc: "Quinoa, roasted veggies, chickpeas, hummus and tahini dressing.", price: 30000, img: "photo-1512621776951-a57141f2eefd", prep: 10, tags: ["Healthy"] },
    ],
  },
  Desserts: {
    icon: "cake",
    items: [
      { name: "Belgian Chocolate Brownie", desc: "Fudgy brownie, warm, with a scoop of vanilla bean ice cream.", price: 18000, img: "photo-1606313564200-e75d5e30476c", featured: true, prep: 5 },
      { name: "Blueberry Cheesecake", desc: "Baked New-York style cheesecake with blueberry compote.", price: 22000, img: "photo-1533134242443-d4fd215305ad", prep: 3 },
      { name: "Tiramisu", desc: "Espresso-soaked ladyfingers and mascarpone cream.", price: 24000, img: "photo-1571877227200-a0d98ea607e9", prep: 3, tags: ["Chef's pick"] },
    ],
  },
  Shakes: {
    icon: "cup",
    items: [
      { name: "Cold Coffee Frappé", desc: "Blended coffee, milk and ice cream, topped with cocoa.", price: 18000, img: "photo-1572490122747-3968b75cc699", tags: ["Bestseller"], prep: 5, addOns: [["Extras", "Whipped cream", 3000], ["Extras", "Extra shot", 4000]] },
      { name: "Mango Lassi", desc: "Alphonso mango, thick curd and a pinch of cardamom.", price: 14000, img: "photo-1527661591475-527312dd65f5", prep: 4 },
    ],
  },
};

async function main() {
  // This script ERASES every table and creates sample accounts with known passwords.
  // It is for local development only. Production uses `npm run setup` instead.
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to load sample data with NODE_ENV=production. Use `npm run setup` to create the cafe and owner account.");
  }
  const dbHost = (() => {
    try {
      return new URL(process.env.DATABASE_URL ?? "").hostname;
    } catch {
      return "";
    }
  })();
  if (!["localhost", "127.0.0.1", "::1", "postgres", "db"].includes(dbHost) && process.env.SEED_ALLOW_REMOTE !== "true") {
    throw new Error(`Refusing to wipe a non-local database (${dbHost || "unknown host"}). Set SEED_ALLOW_REMOTE=true if you really mean it.`);
  }
  console.log("⏳ Resetting data…");
  // TRUNCATE bypasses the row-level immutability triggers (they only block UPDATE/DELETE).
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE
    "AuditLog","Notification","Refund","Kot","CreditLedger","CustomerCredit","WalletLedger","MockGatewayPayment","MockGatewayOrder",
    "WebhookEvent","PaymentStatusHistory","PaymentAttempt","Payment","Wallet","OrderItem","Order","AddOn","MenuItem","Category",
    "QrToken","CafeTable","Session","User","Cafe" RESTART IDENTITY CASCADE`);
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE "Order_orderNumber_seq" RESTART WITH 1001`);
  await prisma.$executeRawUnsafe(`ALTER SEQUENCE "Kot_kotNumber_seq" RESTART WITH 201`);

  const cafe = await prisma.cafe.create({
    data: { name: "Kaapi House", slug: "kaapi-house", tagline: "Slow coffee · fast service", address: "12, Church Street, Bengaluru 560001", phone: "+91 80 4000 1234", taxBps: 500 },
  });

  const pw = (p: string) => bcrypt.hashSync(p, 10);
  const owner = await prisma.user.create({ data: { cafeId: cafe.id, name: "Meera Iyer", email: "owner@brewqr.demo", phone: "9000000001", passwordHash: pw("Owner@123"), role: "OWNER" } });
  const cashier = await prisma.user.create({ data: { cafeId: cafe.id, name: "Ravi Kumar", email: "cashier@brewqr.demo", phone: "9000000002", passwordHash: pw("Cashier@123"), role: "CASHIER" } });
  await prisma.user.create({ data: { cafeId: cafe.id, name: "Chef Arjun", email: "kitchen@brewqr.demo", phone: "9000000003", passwordHash: pw("Kitchen@123"), role: "KITCHEN" } });
  const customers = await Promise.all(
    [
      { name: "Aarav Sharma", email: "aarav@brewqr.demo", phone: "9876500001" },
      { name: "Priya Nair", email: "priya@brewqr.demo", phone: "9876500002" },
      { name: "Rohan Mehta", email: "rohan@brewqr.demo", phone: "9876500003" },
      { name: "Sneha Reddy", email: "sneha@brewqr.demo", phone: "9876500004" },
    ].map((c) => prisma.user.create({ data: { ...c, cafeId: cafe.id, passwordHash: pw("Customer@123"), role: "CUSTOMER" } })),
  );
  const [aarav, priya, rohan, sneha] = customers;

  console.log("🪑 Tables & QR tokens…");
  const tables: { id: string }[] = [];
  for (let n = 1; n <= 10; n++) {
    const t = await prisma.cafeTable.create({
      data: { cafeId: cafe.id, number: n, label: `T${n}`, seats: n <= 4 ? 2 : n <= 8 ? 4 : 6, zone: n <= 4 ? "Window" : n <= 8 ? "Main hall" : "Patio" },
    });
    await prisma.qrToken.create({ data: { tableId: t.id, token: n === 5 ? "demo-table-5" : randomBytes(12).toString("base64url") } });
    tables.push(t);
  }

  console.log("☕ Menu…");
  const all: Seeded[] = [];
  let cs = 0;
  for (const [cat, def] of Object.entries(MENU)) {
    const c = await prisma.category.create({ data: { cafeId: cafe.id, name: cat, slug: cat.toLowerCase(), icon: def.icon, sortOrder: cs++ } });
    let is = 0;
    for (const it of def.items) {
      const m = await prisma.menuItem.create({
        data: {
          categoryId: c.id,
          name: it.name,
          description: it.desc,
          pricePaise: it.price,
          imageUrl: img(it.img),
          isVeg: it.veg ?? true,
          isFeatured: it.featured ?? false,
          tags: it.tags ?? [],
          prepMinutes: it.prep ?? 10,
          sortOrder: is++,
          isAvailable: it.name !== "Tiramisu", // one sold-out item to show the state
          addOns: { create: (it.addOns ?? []).map(([groupName, name, pricePaise]) => ({ groupName, name, pricePaise })) },
        },
        include: { addOns: true },
      });
      all.push({ id: m.id, pricePaise: m.pricePaise, name: m.name, addOns: m.addOns.map((a) => ({ id: a.id, name: a.name, groupName: a.groupName, pricePaise: a.pricePaise })) });
    }
  }

  console.log("👛 Wallets & Udhaar…");
  const wallets = new Map<string, { id: string; bal: number }>();
  for (const c of customers) {
    const w = await prisma.wallet.create({ data: { userId: c.id } });
    wallets.set(c.id, { id: w.id, bal: 0 });
  }
  const credits = new Map<string, { id: string; out: number }>();
  for (const [c, limit] of [
    [aarav, 200000],
    [rohan, 60000],
  ] as const) {
    const cr = await prisma.customerCredit.create({ data: { userId: c.id, isEnabled: true, limitPaise: limit, authorizedById: owner.id, authorizedAt: new Date(Date.now() - 20 * 86400_000) } });
    credits.set(c.id, { id: cr.id, out: 0 });
    await prisma.auditLog.create({ data: { actorId: owner.id, actorRole: "OWNER", action: "UDHAAR_ENABLED", entityType: "CustomerCredit", entityId: cr.id, metadata: { customerId: c.id, after: { isEnabled: true, limitPaise: limit } }, createdAt: new Date(Date.now() - 20 * 86400_000) } });
  }
  // Sneha had credit but it was revoked with debt outstanding — shows "ledger kept even if revoked".
  const snehaCredit = await prisma.customerCredit.create({ data: { userId: sneha.id, isEnabled: true, limitPaise: 50000, authorizedById: owner.id, authorizedAt: new Date(Date.now() - 25 * 86400_000) } });
  credits.set(sneha.id, { id: snehaCredit.id, out: 0 });

  async function topup(userId: string, amount: number, at: Date) {
    const w = wallets.get(userId)!;
    const p = await prisma.payment.create({
      data: {
        txnRef: `PAY-${ymd(at)}-${code(8)}`, purpose: "WALLET_TOPUP", walletId: w.id, customerId: userId, method: "UPI", provider: "MOCK", isDemo: true,
        amountPaise: amount, status: "PAID", idempotencyKey: `seed-topup:${uniq()}`, providerOrderId: `order_DEMO_${code(14)}`, providerPaymentId: `pay_DEMO_${code(14)}`, paidAt: at, createdAt: at,
      },
    });
    await prisma.paymentStatusHistory.createMany({ data: [
      { paymentId: p.id, toStatus: "INITIATED", source: "CUSTOMER", createdAt: at },
      { paymentId: p.id, fromStatus: "INITIATED", toStatus: "PENDING", source: "CUSTOMER", createdAt: at },
      { paymentId: p.id, fromStatus: "PENDING", toStatus: "PAID", source: "WEBHOOK", note: "DEMO capture", createdAt: at },
    ] });
    w.bal += amount;
    await prisma.walletLedger.create({ data: { entryRef: `WLT-${ymd(at)}-${code(8)}`, walletId: w.id, direction: "CREDIT", reason: "TOPUP", amountPaise: amount, balanceAfterPaise: w.bal, paymentId: p.id, idempotencyKey: `topup:${p.id}`, isDemo: true, note: "DEMO top-up (simulated UPI)", createdAt: at } });
  }

  const rand = (n: number) => Math.floor(Math.random() * n);
  const pick = <T,>(a: T[]) => a[rand(a.length)];
  let kotSeq = 0;

  async function pastOrder(customer: { id: string }, method: PaymentMethod, at: Date, opts: { mode?: CounterMode; status?: "COMPLETED" | "CANCELLED_REJECTED" | "REFUNDED"; } = {}) {
    const lines = Array.from({ length: 1 + rand(3) }, () => {
      const it = pick(all);
      const ad = it.addOns.filter((a) => a.groupName === "Extras").slice(0, rand(2));
      const qty = 1 + rand(2);
      const addOnsPaise = ad.reduce((s, a) => s + a.pricePaise, 0);
      return { it, ad, qty, addOnsPaise, line: (it.pricePaise + addOnsPaise) * qty };
    });
    const subtotal = lines.reduce((s, l) => s + l.line, 0);
    const tax = Math.floor((subtotal * 500 + 5000) / 10000);
    const total = subtotal + tax;

    if (method === "WALLET" && wallets.get(customer.id)!.bal < total) await topup(customer.id, Math.ceil((total + 50000) / 10000) * 10000, new Date(at.getTime() - 3600_000));
    if (method === "UDHAAR") {
      const cr = credits.get(customer.id)!;
      const lim = customer.id === aarav.id ? 200000 : customer.id === rohan.id ? 60000 : 50000;
      if (cr.out + total > lim) method = "COUNTER";
    }

    const rejected = opts.status === "CANCELLED_REJECTED";
    const refunded = opts.status === "REFUNDED";
    const finalPay = rejected ? "REJECTED" : refunded ? "REFUNDED" : method === "UDHAAR" ? "AUTHORIZED" : "PAID";
    const order = await prisma.order.create({
      data: {
        cafeId: cafe.id, tableId: pick(tables).id, customerId: customer.id, paymentMethod: method, paymentStatus: finalPay,
        status: rejected || refunded ? "CANCELLED" : "COMPLETED", subtotalPaise: subtotal, taxPaise: tax, totalPaise: total,
        idempotencyKey: `seed-${uniq()}`, createdAt: at, confirmedAt: rejected ? null : at, completedAt: rejected || refunded ? null : new Date(at.getTime() + 18 * 60000),
        cancelledAt: rejected || refunded ? new Date(at.getTime() + 5 * 60000) : null,
        cancelReason: rejected ? "Payment rejected: Customer left without paying" : refunded ? "Refunded: Wrong item served" : null,
        items: { create: lines.map((l) => ({ menuItemId: l.it.id, nameSnapshot: l.it.name, unitPricePaise: l.it.pricePaise, addOnsSnapshot: l.ad, addOnsPaise: l.addOnsPaise, quantity: l.qty, lineTotalPaise: l.line, prepStatus: "READY" })) },
      },
    });
    const isUpi = method === "UPI";
    const payment = await prisma.payment.create({
      data: {
        txnRef: `PAY-${ymd(at)}-${code(8)}`, purpose: "ORDER", orderId: order.id, customerId: customer.id, method, amountPaise: total, status: finalPay,
        idempotencyKey: `order:${order.id}`, provider: isUpi ? "MOCK" : null, isDemo: true,
        providerOrderId: isUpi ? `order_DEMO_${code(14)}` : null, providerPaymentId: isUpi ? `pay_DEMO_${code(14)}` : null,
        counterMode: method === "COUNTER" && !rejected ? opts.mode ?? pick(["CASH", "CARD"] as CounterMode[]) : null,
        cardReference: method === "COUNTER" && opts.mode === "CARD" ? `XX${1000 + rand(8999)}` : null,
        decidedById: method === "COUNTER" ? cashier.id : null, decidedAt: method === "COUNTER" ? new Date(at.getTime() + 2 * 60000) : null,
        rejectionReason: rejected ? "Customer left without paying" : null,
        paidAt: finalPay === "PAID" || refunded ? at : null, createdAt: at,
      },
    });
    const hist: { from?: string; to: string; src: string; note?: string }[] = [{ to: "INITIATED", src: "CUSTOMER" }];
    if (method === "COUNTER") hist.push({ from: "INITIATED", to: "PENDING", src: "CUSTOMER" }, { from: "PENDING", to: rejected ? "REJECTED" : "PAID", src: "CASHIER", note: rejected ? "Customer left without paying" : "Received at counter" });
    if (isUpi) hist.push({ from: "INITIATED", to: "PENDING", src: "CUSTOMER" }, { from: "PENDING", to: "PAID", src: "WEBHOOK", note: "DEMO capture" });
    if (method === "WALLET") hist.push({ from: "INITIATED", to: "PAID", src: "CUSTOMER", note: "Wallet debited" });
    if (method === "UDHAAR") hist.push({ from: "INITIATED", to: "AUTHORIZED", src: "CUSTOMER", note: "Credit authorized" });
    if (refunded) hist.push({ from: "PAID", to: "REFUNDED", src: "OWNER", note: "Wrong item served" });
    await prisma.paymentStatusHistory.createMany({ data: hist.map((h, i) => ({ paymentId: payment.id, fromStatus: (h.from as never) ?? null, toStatus: h.to as never, source: h.src, note: h.note, actorId: h.src === "CASHIER" ? cashier.id : h.src === "OWNER" ? owner.id : h.src === "CUSTOMER" ? customer.id : null, createdAt: new Date(at.getTime() + i * 30000) })) });

    if (method === "WALLET" && !rejected) {
      const w = wallets.get(customer.id)!;
      w.bal -= total;
      await prisma.walletLedger.create({ data: { entryRef: `WLT-${ymd(at)}-${code(8)}`, walletId: w.id, direction: "DEBIT", reason: "ORDER_PAYMENT", amountPaise: total, balanceAfterPaise: w.bal, paymentId: payment.id, orderId: order.id, idempotencyKey: `order-pay:${payment.id}`, actorId: customer.id, note: "Order payment", createdAt: at } });
      if (refunded) {
        w.bal += total;
        await prisma.walletLedger.create({ data: { entryRef: `WLT-${ymd(at)}-${code(8)}`, walletId: w.id, direction: "CREDIT", reason: "REFUND", amountPaise: total, balanceAfterPaise: w.bal, paymentId: payment.id, orderId: order.id, idempotencyKey: `refund:${payment.id}`, actorId: owner.id, note: "Refund: Wrong item served", createdAt: new Date(at.getTime() + 5 * 60000) } });
      }
    }
    if (refunded) await prisma.refund.create({ data: { refundRef: `RFD-${ymd(at)}-${code(8)}`, paymentId: payment.id, amountPaise: total, status: "PROCESSED", reason: "Wrong item served", initiatedById: owner.id, idempotencyKey: `refund:${payment.id}`, processedAt: at, createdAt: at } });
    if (method === "UDHAAR" && !rejected) {
      const cr = credits.get(customer.id)!;
      cr.out += total;
      await prisma.creditLedger.create({ data: { entryRef: `UDH-${ymd(at)}-${code(8)}`, creditId: cr.id, type: "CHARGE", amountPaise: total, outstandingAfterPaise: cr.out, orderId: order.id, paymentId: payment.id, recordedById: customer.id, idempotencyKey: `udhaar-charge:${payment.id}`, note: "Order on credit", createdAt: at } });
    }
    if (!rejected) {
      kotSeq++;
      await prisma.kot.create({ data: { orderId: order.id, status: "SERVED", acceptedAt: new Date(at.getTime() + 3 * 60000), readyAt: new Date(at.getTime() + 15 * 60000), servedAt: new Date(at.getTime() + 18 * 60000), createdAt: at } });
    }
    await prisma.auditLog.create({ data: { actorId: customer.id, actorRole: "CUSTOMER", action: "ORDER_PLACED", entityType: "Order", entityId: order.id, metadata: { orderNumber: order.orderNumber, totalPaise: total, method }, createdAt: at } });
    if (method === "COUNTER") await prisma.auditLog.create({ data: { actorId: cashier.id, actorRole: "CASHIER", action: rejected ? "COUNTER_PAYMENT_REJECTED" : "COUNTER_PAYMENT_APPROVED", entityType: "Payment", entityId: payment.id, metadata: { orderNumber: order.orderNumber, mode: payment.counterMode }, createdAt: new Date(at.getTime() + 2 * 60000) } });
    return order;
  }

  async function repay(customer: { id: string }, amount: number, mode: "CASH" | "UPI" | "CARD", at: Date) {
    const cr = credits.get(customer.id)!;
    const amt = Math.min(amount, cr.out);
    if (amt <= 0) return;
    cr.out -= amt;
    await prisma.creditLedger.create({ data: { entryRef: `UDH-${ymd(at)}-${code(8)}`, creditId: cr.id, type: "REPAYMENT", amountPaise: amt, outstandingAfterPaise: cr.out, repaymentMode: mode, recordedById: owner.id, idempotencyKey: `repay:seed-${uniq()}`, note: cr.out === 0 ? "Full repayment — account settled" : "Partial repayment", createdAt: at } });
  }

  console.log("🧾 Two weeks of order history…");
  await topup(aarav.id, 100000, new Date(Date.now() - 14 * 86400_000));
  await topup(priya.id, 50000, new Date(Date.now() - 13 * 86400_000));
  const methods: PaymentMethod[] = ["UPI", "UPI", "UPI", "COUNTER", "COUNTER", "COUNTER", "WALLET", "WALLET", "UDHAAR"];
  for (let d = 13; d >= 1; d--) {
    const perDay = 4 + rand(5);
    for (let k = 0; k < perDay; k++) {
      const at = new Date(Date.now() - d * 86400_000);
      at.setHours(8 + rand(13), rand(60), 0, 0);
      const cust = pick(customers);
      let m = pick(methods);
      if (m === "UDHAAR" && !credits.has(cust.id)) m = "UPI";
      if (cust.id === sneha.id && m === "UDHAAR" && d < 6) m = "UPI";
      const special = rand(40) === 0 ? "CANCELLED_REJECTED" : rand(45) === 0 ? "REFUNDED" : undefined;
      await pastOrder(cust, special === "CANCELLED_REJECTED" ? "COUNTER" : special === "REFUNDED" ? "WALLET" : m, at, { status: special });
    }
    if (d === 9) await repay(aarav, 40000, "UPI", new Date(Date.now() - d * 86400_000));
    if (d === 4) await repay(rohan, 1000000, "CASH", new Date(Date.now() - d * 86400_000));
  }
  // Guarantee Sneha has debt, then revoke.
  if (credits.get(sneha.id)!.out === 0) await pastOrder(sneha, "UDHAAR", new Date(Date.now() - 7 * 86400_000));
  await prisma.customerCredit.update({ where: { id: snehaCredit.id }, data: { isEnabled: false, revokedAt: new Date(Date.now() - 5 * 86400_000) } });
  await prisma.auditLog.create({ data: { actorId: owner.id, actorRole: "OWNER", action: "UDHAAR_REVOKED", entityType: "CustomerCredit", entityId: snehaCredit.id, metadata: { customerId: sneha.id, outstandingPaise: credits.get(sneha.id)!.out }, createdAt: new Date(Date.now() - 5 * 86400_000) } });
  // Give Aarav some open Udhaar so repayments can be demoed.
  for (let i = 0; i < 2; i++) await pastOrder(aarav, "UDHAAR", new Date(Date.now() - (5 - i) * 3600_000));
  // Rohan close to his limit to demonstrate "limit exceeded".
  for (let i = 0; i < 4 && credits.get(rohan.id)!.out < 45000; i++) await pastOrder(rohan, "UDHAAR", new Date(Date.now() - 2 * 86400_000 + i * 3600_000));
  // Make sure Aarav has a healthy wallet for live demo.
  if (wallets.get(aarav.id)!.bal < 80000) await topup(aarav.id, 100000, new Date(Date.now() - 86400_000));

  for (const [uid, w] of wallets) await prisma.wallet.update({ where: { id: w.id }, data: { balancePaise: w.bal } }).then(() => uid);
  for (const [, c] of credits) await prisma.customerCredit.update({ where: { id: c.id }, data: { outstandingPaise: c.out } });

  console.log("📟 A few live orders for the cashier + kitchen boards…");
  const today = (minsAgo: number) => new Date(Date.now() - minsAgo * 60000);
  // Pending counter payments (cashier screen)
  for (const [cust, mins] of [[priya, 6], [sneha, 3]] as const) {
    const it = pick(all);
    const sub = it.pricePaise * 2;
    const tax = Math.floor((sub * 500 + 5000) / 10000);
    const o = await prisma.order.create({
      data: { cafeId: cafe.id, tableId: pick(tables).id, customerId: cust.id, paymentMethod: "COUNTER", paymentStatus: "PENDING", status: "PENDING_PAYMENT", subtotalPaise: sub, taxPaise: tax, totalPaise: sub + tax, idempotencyKey: `seed-${uniq()}`, createdAt: today(mins), items: { create: [{ menuItemId: it.id, nameSnapshot: it.name, unitPricePaise: it.pricePaise, quantity: 2, lineTotalPaise: sub }] } },
    });
    const p = await prisma.payment.create({ data: { txnRef: `PAY-${ymd(new Date())}-${code(8)}`, purpose: "ORDER", orderId: o.id, customerId: cust.id, method: "COUNTER", amountPaise: sub + tax, status: "PENDING", idempotencyKey: `order:${o.id}`, createdAt: today(mins) } });
    await prisma.paymentStatusHistory.createMany({ data: [{ paymentId: p.id, toStatus: "INITIATED", source: "CUSTOMER", actorId: cust.id, createdAt: today(mins) }, { paymentId: p.id, fromStatus: "INITIATED", toStatus: "PENDING", source: "CUSTOMER", actorId: cust.id, createdAt: today(mins) }] });
  }
  // Kitchen board: one NEW, one PREPARING, one READY (all paid)
  for (const [status, mins] of [["READY", 22], ["PREPARING", 12], ["NEW", 2]] as const) {
    const cust = pick([aarav, priya, rohan]);
    const a = pick(all), b = pick(all);
    const sub = a.pricePaise + b.pricePaise * 2;
    const tax = Math.floor((sub * 500 + 5000) / 10000);
    const o = await prisma.order.create({
      data: {
        cafeId: cafe.id, tableId: pick(tables).id, customerId: cust.id, paymentMethod: "UPI", paymentStatus: "PAID", status: "CONFIRMED", subtotalPaise: sub, taxPaise: tax, totalPaise: sub + tax, idempotencyKey: `seed-${uniq()}`, createdAt: today(mins), confirmedAt: today(mins), notes: status === "NEW" ? "Less spicy please" : null,
        items: { create: [
          { menuItemId: a.id, nameSnapshot: a.name, unitPricePaise: a.pricePaise, quantity: 1, lineTotalPaise: a.pricePaise, prepStatus: status === "READY" ? "READY" : status === "PREPARING" ? "READY" : "PENDING", instructions: status === "NEW" ? "Extra hot" : null },
          { menuItemId: b.id, nameSnapshot: b.name, unitPricePaise: b.pricePaise, quantity: 2, lineTotalPaise: b.pricePaise * 2, prepStatus: status === "READY" ? "READY" : status === "PREPARING" ? "PREPARING" : "PENDING" },
        ] },
      },
    });
    const p = await prisma.payment.create({ data: { txnRef: `PAY-${ymd(new Date())}-${code(8)}`, purpose: "ORDER", orderId: o.id, customerId: cust.id, method: "UPI", provider: "MOCK", isDemo: true, amountPaise: sub + tax, status: "PAID", idempotencyKey: `order:${o.id}`, providerOrderId: `order_DEMO_${code(14)}`, providerPaymentId: `pay_DEMO_${code(14)}`, paidAt: today(mins), createdAt: today(mins) } });
    await prisma.paymentStatusHistory.createMany({ data: [{ paymentId: p.id, toStatus: "INITIATED", source: "CUSTOMER", createdAt: today(mins) }, { paymentId: p.id, fromStatus: "INITIATED", toStatus: "PENDING", source: "CUSTOMER", createdAt: today(mins) }, { paymentId: p.id, fromStatus: "PENDING", toStatus: "PAID", source: "WEBHOOK", note: "DEMO capture", createdAt: today(mins) }] });
    await prisma.kot.create({ data: { orderId: o.id, status, createdAt: today(mins), acceptedAt: status !== "NEW" ? today(mins - 1) : null, readyAt: status === "READY" ? today(mins - 10) : null } });
  }

  const tokens = await prisma.qrToken.findMany({ include: { table: true }, orderBy: { table: { number: "asc" } } });
  console.log("\n✅ Seed complete.\n");
  console.log("Sample logins for local development (password in brackets):");
  console.log("  Owner    owner@brewqr.demo   (Owner@123)");
  console.log("  Cashier  cashier@brewqr.demo (Cashier@123)");
  console.log("  Kitchen  kitchen@brewqr.demo (Kitchen@123)");
  console.log("  Customer aarav@brewqr.demo   (Customer@123)  wallet + Udhaar ₹2,000 limit");
  console.log("  Customer priya@brewqr.demo   (Customer@123)  wallet, no Udhaar");
  console.log("  Customer rohan@brewqr.demo   (Customer@123)  Udhaar near its ₹600 limit");
  console.log("  Customer sneha@brewqr.demo   (Customer@123)  Udhaar REVOKED with debt outstanding");
  console.log(`\nTable QR example: /t/${tokens[4].token}  (${tokens[4].table.label})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
