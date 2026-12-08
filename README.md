# BrewQR

Table ordering, payments and kitchen management for cafes.

**Live:** https://brewqr-production.up.railway.app

Customers scan the QR code on their table, order from their phone and pay by **UPI**, **wallet**, **cash/card at the counter**, or **Udhaar** (credit the owner has approved). Cashiers approve counter payments in real time, the kitchen works from a live KOT board, and the owner gets sales analytics, menu, QR, staff and payment management with a complete audit trail.

## Features

**Customers** (mobile web, no app install)
- Scan a table's QR code to open the menu with the table already selected
- Search, categories, veg/non-veg marks, live sold-out status
- Sizes, milk options, extras, quantity and cooking notes
- Server-calculated bill with GST and service charge
- Live order tracking: placed → paid → accepted → preparing → ready
- Order history, wallet with UPI top-up, Udhaar balance and repayment

**Cashier**
- Pending cash/card payments with table, items, amount and waiting time
- Approve (cash or card + reference) or reject with a reason
- Sound alerts, recent activity, Udhaar repayment desk

**Kitchen display**
- New / Preparing / Ready board with elapsed-time warnings
- Per-item status, add-ons and instructions highlighted
- Thermal-printer KOT reprint, mark items sold out (menu updates live)

**Owner console**
- Dashboard: sales, collections by method, top-ups, Udhaar outstanding, refunds, top items
- Orders, KOTs and payments with filters, detail view, refunds and CSV export
- Customers: wallet adjustments, Udhaar limits, revocation and repayments
- Menu editor with photo upload, tables with printable QR codes, staff accounts
- Tamper-proof audit log, tax and payment settings

## Getting started

- **Run it locally:** [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- **Deploy it for a cafe:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- **Payment test scenarios:** [docs/PAYMENT_TESTING.md](docs/PAYMENT_TESTING.md)

Quick start for developers (Node 22, PostgreSQL 14+):

```bash
npm install
cp .env.example .env        # set DATABASE_URL
npx prisma migrate deploy
npm run db:seed             # sample cafe + test accounts, local only
npm run dev                 # http://localhost:3000
```

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server with live reload |
| `npm run build` | Production build |
| `npm start` | Production server |
| `npm run setup` | Create the cafe and owner account on a new installation (safe to re-run) |
| `npm run db:migrate` | Apply database migrations |
| `npm run db:seed` | Replace the local database with sample data (refuses to run in production) |
| `npm test` | Payment and ledger test suite (uses `TEST_DATABASE_URL`) |
| `npm run typecheck` | TypeScript check |

## Architecture

A modular monolith: one deployable, with each domain in its own module.

```
server.ts                  HTTP server: web app + real-time updates on one port, UPI reconciler
prisma/
  schema.prisma            Data model; all money is integer paise
  migrations/              Schema, CHECK constraints and immutable-ledger triggers
  seed.ts                  Local sample data (development only)
scripts/setup.ts           First-run cafe + owner bootstrap
src/lib/
  payments/
    state.ts               Payment state machine (invalid transitions rejected)
    core.ts                Compare-and-swap status transitions, history, KOT creation
    razorpay.service.ts    UPI and wallet top-ups: checkout, webhooks, reconciliation, refunds
    wallet.service.ts      Atomic wallet debit/credit ledger
    counter.service.ts     Cashier approve / reject
    udhaar.service.ts      Row-locked credit ledger and repayments
    gateway/               Razorpay API client, HMAC verification, local simulator
  orders/                  Server-side pricing, order placement and cancellation
  kitchen.service.ts       KOT lifecycle, item status, availability
  analytics.ts             Dashboard calculations
  auth.ts                  Password hashing, database sessions, role-based access
  env.ts                   Production configuration checks
src/app/                   Pages (customer, cashier, kitchen, owner) and API routes
tests/                     Integration tests against a real PostgreSQL database
```

Order, payment and preparation statuses are tracked separately:

- **Order:** `PENDING_PAYMENT → CONFIRMED → COMPLETED` (or `CANCELLED`)
- **Payment:** `INITIATED, PENDING, AUTHORIZED, PAID, FAILED, REJECTED, REFUND_PENDING, REFUNDED`
- **Kitchen (KOT):** `NEW → PREPARING → READY → SERVED`, plus per-item status

## Payment guarantees

| Requirement | How it is enforced |
|---|---|
| Exact money | Every amount is an integer number of paise. |
| Prices come from the server | The cart is re-priced from the database; client prices are ignored. CHECK constraints enforce `total = subtotal + tax + service`. |
| Atomicity | Wallet debit, ledger entry, payment PAID, order CONFIRMED and KOT creation happen in one transaction. |
| No negative balances | Conditional atomic `UPDATE … WHERE balance >= amount` plus a `CHECK (balance >= 0)`. |
| Credit limits under concurrency | Row lock on the customer's credit row plus a conditional limit check. |
| Idempotency | Unique idempotency keys on orders, payments, ledger rows and refunds; webhooks deduplicated by provider event id. |
| No duplicate KOT | One KOT per order (unique), created only by the transaction that authorises payment. |
| No double approval | Every status change is compare-and-swap; the losing request gets HTTP 409. |
| Immutable records | Database triggers block `UPDATE`/`DELETE` on wallet and credit ledgers, payment history, payment attempts and the audit log. |
| Browser is never trusted | Checkout callback signature is verified, then the payment is fetched server-to-server and its order id, amount, currency and capture status are checked. |
| Lost callbacks | Signed webhooks settle the payment; a reconciler also polls Razorpay for stale UPI payments every minute. |
| Late capture after cancel | Payment moves to `REFUND_PENDING` and is refunded automatically; no KOT is created. |
| Separation of duties | Only the owner can grant Udhaar or refund; only cashier/owner can approve counter payments. |

## Tech stack

TypeScript · Next.js 15 · React 19 · PostgreSQL · Prisma · Socket.IO · Tailwind CSS · Razorpay · Cloudinary · Vitest

## License

Proprietary. All rights reserved.
