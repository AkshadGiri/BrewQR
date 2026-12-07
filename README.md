# BrewQR — QR-Based Cafe Ordering, Payment & Kitchen Management System

A full-stack, production-style web application for cafes. Customers scan the QR code on their table, browse the menu, customise items, and pay with **UPI (Razorpay)**, **Wallet**, **Cash/Card at the counter**, or **Udhaar** (owner-approved credit). Cashiers approve counter payments in real time, the kitchen works from a live KOT board, and the owner gets analytics, menu/QR/staff management, refunds and a tamper-proof audit trail.

> Final-year engineering project · Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS · PostgreSQL · Prisma 6 · Socket.IO · Razorpay (test mode) · Cloudinary · Vitest

---

## 1. Quick start (Windows)

Full step-by-step PowerShell guide with troubleshooting: **[docs/WINDOWS_SETUP.md](docs/WINDOWS_SETUP.md)**. The short version:

```powershell
cd C:\Projects\brewqr
npm install
Copy-Item .env.example .env          # then edit DATABASE_URL password
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -c "CREATE DATABASE brewqr;" -c "CREATE DATABASE brewqr_test;"
npx prisma migrate deploy
npm run db:seed
npm run dev                           # → http://localhost:3000
```

### Demo accounts

| Role | Email | Password | What to try |
|---|---|---|---|
| Owner | `owner@brewqr.demo` | `Owner@123` | Dashboard, payments + CSV, refunds, Udhaar control, menu, QR, staff, audit |
| Cashier | `cashier@brewqr.demo` | `Cashier@123` | Approve / reject cash & card, record Udhaar repayments |
| Kitchen | `kitchen@brewqr.demo` | `Kitchen@123` | KOT board, item status, sold-out toggles, reprint |
| Customer | `aarav@brewqr.demo` | `Customer@123` | Wallet balance + Udhaar (₹2,000 limit) |
| Customer | `priya@brewqr.demo` | `Customer@123` | Wallet, no Udhaar (option hidden) |
| Customer | `rohan@brewqr.demo` | `Customer@123` | Udhaar almost at its ₹600 limit → "limit exceeded" |
| Customer | `sneha@brewqr.demo` | `Customer@123` | Udhaar **revoked** with debt still outstanding |

Customers can also log in with their phone number (e.g. `9876500001`). The home page has one-click demo logins and links that simulate scanning each table's QR code (`/t/demo-table-5` is Table 5).

**Best demo:** open Customer on your phone, Cashier and Kitchen in two browser windows on the laptop, and place a Cash/Card order — watch it pop up on the cashier screen, approve it, and see the KOT land on the kitchen board with a chime.

---

## 2. What's inside

### Customer (mobile-first) — wireframe pages 1 & 2
- `/t/<token>` QR landing validates an unguessable per-table token, remembers the table, opens the menu.
- Menu with search, category chips, "Today's picks", veg/non-veg marks, sold-out state, live availability updates.
- Item sheet with single-choice groups (Size, Milk), multi-select extras, quantity and cooking instructions.
- Checkout with **server-calculated** bill (GST), note to kitchen, and four payment options. Udhaar is shown **only** to authorised customers, with "limit left".
- Order tracking: Placed › Paid › Accepted › Preparing › Ready, item-level kitchen status, payment timeline, retry/cancel.
- Profile: order history, wallet (top-up via UPI, ledger), Udhaar (outstanding, history, repay from wallet), notifications.

### Cashier — wireframe page 3
Pending cash/card requests with table, customer, items, amount and waiting time · approve with Cash/Card + optional card reference · reject with mandatory reason (quick chips) · sound alerts + tab badge · "recently handled" with cashier name and time · Udhaar repayment desk.

### Kitchen display — wireframe page 4
Three-column Kanban (New / Preparing / Ready) · KOT #, order #, table, elapsed timer (amber at 10 min, red at 15) · add-ons and instructions highlighted · tap an item to cycle Pending → Preparing → Ready · Accept / Mark ready / Mark served · KOT reprint (thermal-printer layout) · mark items sold out (menu updates live) · WebAudio chime on new KOT.

### Owner console — wireframe page 5
Dashboard (sales, orders, pending payments, active kitchen; UPI/Cash/Card/Wallet used/Top-ups/Udhaar outstanding/Udhaar repaid/Refunds; stacked sales chart; alerts; top items) · Orders · KOTs · Payments (filters, search, detail drawer with status history, gateway attempts, ledger entries, audit; refunds; CSV export) · Customers (wallet adjustments, Udhaar enable/limit/revoke, repayments, ledgers) · Menu (items, add-ons, categories, Cloudinary upload) · Tables & QR (print cards, download PNG, regenerate token) · Staff (roles, disable, reset password) · Audit log · Settings (GST, service charge, global Udhaar switch, integration status).

---

## 3. Architecture

```
server.ts                 Custom Node server: Next.js + Socket.IO on one port + UPI reconciler loop
prisma/
  schema.prisma           24 models, normalised, money as integer paise
  migrations/0001_init    DDL + CHECK constraints + immutable-ledger triggers
  seed.ts                 Demo cafe, menu, tables, users, 2 weeks of consistent history
src/lib/
  payments/
    state.ts              Payment state machine (invalid transitions rejected)
    core.ts               CAS status transitions, history, KOT creation after authorisation
    types.ts              PaymentMethodService interface
    razorpay.service.ts   RazorpayPaymentService  (UPI + wallet top-ups, webhooks, reconcile, refunds)
    wallet.service.ts     WalletPaymentService    (atomic debit/credit ledger)
    counter.service.ts    CounterPaymentService   (cashier approve / reject)
    udhaar.service.ts     UdhaarPaymentService    (row-locked credit ledger, repayments, settings)
    gateway/razorpay.ts   Real Razorpay Orders/Payments/Refunds API client + HMAC verification
    gateway/mock.ts       DEMO gateway (provider = MOCK, never touches Razorpay)
  orders/                 Server-side pricing + order placement / cancellation
  kitchen.service.ts      KOT lifecycle, item status, availability
  analytics.ts            Dashboard maths (collections vs sales vs liabilities)
  auth.ts                 bcrypt + DB sessions (httpOnly cookie, sha256-hashed tokens), RBAC
src/app/                  Pages (customer, cashier, kitchen, admin) + REST API route handlers
tests/payments.test.ts    31 automated payment tests against a real PostgreSQL database
```

It is a **modular monolith**: one deployable, with each domain (orders, payments-per-method, kitchen, analytics) in its own module and communicating through service functions — not through shared UI state.

### Statuses are kept separate
- **Order**: `PENDING_PAYMENT → CONFIRMED → COMPLETED` (or `CANCELLED`)
- **Payment**: `INITIATED, PENDING, AUTHORIZED, PAID, FAILED, REJECTED, REFUND_PENDING, REFUNDED`
- **Preparation (KOT)**: `NEW → PREPARING → READY → SERVED`, plus per-item `PENDING/PREPARING/READY`

---

## 4. Payment engine — how the financial guarantees are enforced

| Requirement | How |
|---|---|
| Integer money | Every amount is `Int` paise; `src/lib/money.ts` is the only place rupees appear. |
| Prices from the server | `priceCart()` reloads items/add-ons from the DB; client prices are never read. DB CHECK enforces `total = subtotal + tax + service` and `line = (unit + addOns) × qty`. |
| Atomicity | Wallet debit + ledger + payment PAID + order CONFIRMED + KOT happen in **one** PostgreSQL transaction. Same for Udhaar charge and cashier approval. |
| No negative balance / overspend | `UPDATE "Wallet" … WHERE "balancePaise" >= amount RETURNING …` (atomic, row-locked) **plus** `CHECK (balancePaise >= 0)`. |
| Credit limit under concurrency | `SELECT … FOR UPDATE` on the customer's credit row + conditional `UPDATE … WHERE outstanding + amt <= limit`. |
| Idempotency | Unique `(customerId, idempotencyKey)` on orders; unique idempotency keys on payments, wallet/credit ledger rows and refunds; webhook events unique by `(provider, eventId)`. |
| No duplicate KOT | `Kot.orderId` is UNIQUE; KOT is created only inside the transaction that authorises payment. |
| No duplicate approval / race | Every status change is a compare-and-swap (`UPDATE … WHERE status = expected`); losers get HTTP 409. |
| Immutable ledgers | DB triggers reject `UPDATE`/`DELETE` on WalletLedger, CreditLedger, PaymentStatusHistory, PaymentAttempt, AuditLog. Payment amount/method/customer cannot change. |
| Never trust the browser | Checkout callback → HMAC signature check → server-to-server fetch of the payment → order id, amount, currency, capture status verified. |
| Webhooks | Raw body HMAC with webhook secret, stored once, re-processed if a previous attempt crashed. |
| Closed browser / lost callback | Webhook alone settles it; a reconciler also polls the gateway for stale PENDING/AUTHORIZED UPI payments every minute. |
| Late capture after cancel | Payment moves to `REFUND_PENDING` and is refunded automatically; no KOT. |
| Self-authorisation | Only OWNER can enable Udhaar or refund; only CASHIER/OWNER can approve counter payments; owner cannot authorise credit for themself. |
| Top-ups ≠ sales | Dashboard separates *Sales*, *Order collections*, *Cash-in*, *Top-ups (liability)* and *Udhaar outstanding*. |

Full scenario guide (28 cases + how to run each manually): **[docs/PAYMENT_TESTING.md](docs/PAYMENT_TESTING.md)**.

---

## 5. Razorpay (real test mode) vs the DEMO gateway

Without keys, UPI runs through a **DEMO gateway** that implements the same contract as Razorpay (orders, payments, HMAC-signed callbacks and webhooks). Everything it touches is stored with `provider = MOCK` and `isDemo = true` and shown with a **DEMO** badge. It can never produce a Razorpay-provider payment. Its simulator page lets you trigger success, failure, pending (authorised), closed browser, delayed webhook, tampered signature and amount mismatch.

To use **real Razorpay Checkout in test mode**:
1. Create a Razorpay account → switch to **Test Mode** → *Account & Settings → API Keys* → generate keys.
2. Put them in `.env` (`RAZORPAY_KEY_ID=rzp_test_…`, `RAZORPAY_KEY_SECRET=…`) and set `PAYMENT_GATEWAY="razorpay"`.
3. Webhooks need a public HTTPS URL. Run `ngrok http 3000`, then in Razorpay *Webhooks* add `https://<ngrok-id>.ngrok-free.app/api/webhooks/razorpay` with a secret, and events `payment.authorized, payment.captured, payment.failed, order.paid, refund.processed, refund.failed`. Put the secret in `RAZORPAY_WEBHOOK_SECRET`.
4. Restart `npm run dev`. In test checkout, pay by UPI with VPA `success@razorpay` (or `failure@razorpay` to test failures).

Even without webhooks configured, payments still settle through the verified checkout callback and the reconciler.

**Cloudinary (optional):** add `CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET` → menu editor's *Upload* button signs uploads on the server. Without it, paste any image URL.

---

## 6. Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server (Next.js + Socket.IO) on port 3000, reachable on your LAN |
| `npm run build` / `npm start` | Production build / server |
| `npx prisma migrate deploy` | Apply migrations (incl. constraints and triggers) |
| `npm run db:seed` | Reset demo data (wipes the `brewqr` database tables) |
| `npm run db:reset` | Drop, re-migrate and re-seed |
| `npm test` | Run the 31 automated payment tests against `TEST_DATABASE_URL` |
| `npm run typecheck` | TypeScript check |

---

## 7. Production notes

- Serve over HTTPS and set `COOKIE_SECURE="true"`, `DEMO_MODE="false"`, `PUBLIC_BASE_URL` to your domain.
- Use live Razorpay keys only after activation/KYC; switch `PAYMENT_GATEWAY="razorpay"` so a missing key fails loudly instead of falling back to DEMO.
- Socket.IO needs a host that runs a long-lived Node process (a VPS, Railway, Render, Fly.io). Serverless platforms (e.g. Vercel) will not run `server.ts`; there, the app still works using its built-in polling fallback, but real-time pushes need a separate socket service.
- Use a managed PostgreSQL (Neon, Supabase, RDS) and run `npx prisma migrate deploy` on each release.
- Put the login rate limiter and the reconciler behind a shared store (Redis / a job runner) if you run more than one instance.
