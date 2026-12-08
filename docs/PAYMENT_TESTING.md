# Payment testing guide

## Automated tests

```powershell
npm test
```

`tests/payments.test.ts` runs **31 tests** against a real PostgreSQL database (`TEST_DATABASE_URL`). The schema is rebuilt from the production migration, so the CHECK constraints and ledger triggers being tested are the real ones. UPI tests use the **real `RazorpayGateway` client code** (HMAC verification, Orders/Payments/Refunds API calls) pointed at an in-memory fake of `api.razorpay.com`, so no network or keys are needed.

| # | Scenario | Test | What is asserted |
|---|---|---|---|
| 1 | Successful UPI payment | `1. successful UPI payment` | Signature + server fetch → PAID, order CONFIRMED, exactly 1 KOT |
| 2 | Failed UPI payment | `2. failed UPI payment` | FAILED, no KOT, order still payable, retry creates a new gateway order |
| 3 | Pending UPI payment | `3.` and `3b.` | Authorised-only payment is captured server-side; no attempt → stays PENDING, no KOT |
| 4 | Duplicate webhook | `4. duplicate Razorpay webhook` | Same event id processed once; `order.paid` + `payment.captured` → still 1 KOT, 1 PAID transition |
| 5 | Delayed webhook | `5. delayed webhook` | Webhook after callback is a no-op |
| 6 | Browser closed after payment | `6. browser closed` | Webhook alone settles; reconciler alone settles |
| 7 | Incorrect signature | `7. incorrect payment signature` | Checkout callback and forged webhook both rejected; payment untouched |
| 8 | Amount mismatch | `8. amount mismatch` | FAILED, audit `UPI_AMOUNT_MISMATCH`, no KOT |
| 9 | Wallet top-up success | `9.` | Credited only after verified capture; duplicate webhook does not double-credit |
| 10 | Wallet top-up failure | `10.` | Nothing credited, no ledger row |
| 11 | Wallet deduction | `11.` | Balance, ledger sum and KOT consistent |
| 12 | Insufficient balance | `12.` | 402, no debit, no KOT |
| 13 | Concurrent wallet payments | `13.` | 3 parallel orders, money for 1 → exactly 1 succeeds, balance never negative |
| 14 | Duplicate wallet request | `14.` | Same idempotency key (incl. parallel) → one order, one debit |
| 15 | Wallet refund | `15.` | DEBIT then CREDIT reversal entry; second refund is a no-op |
| 16 | Cashier approval | `16.` | PAID, mode/card ref/cashier id/time recorded, audit, KOT |
| 17 | Cashier rejection | `17.` | Reason required, REJECTED, order cancelled, customer notified, no KOT |
| 18 | Unauthorised cashier action | `18.` | Customer and kitchen roles get FORBIDDEN |
| 19 | Duplicate approval | `19.` | 3 parallel approvals (cashier + owner) → exactly 1 wins, 1 KOT |
| 20 | Authorised Udhaar | `20.` | AUTHORIZED, CHARGE entry, outstanding updated, KOT |
| 21 | Unauthorised Udhaar | `21.` | Refused even when calling the service directly; customer/cashier cannot enable credit |
| 22 | Limit exceeded | `22.` | Refused; outstanding unchanged |
| 23 | Concurrent Udhaar | `23.` | 4 parallel orders, room for 2 → exactly 2 succeed; outstanding ≤ limit |
| 24 | Partial repayment | `24.` | Outstanding reduced; duplicate submit ignored; over-payment rejected |
| 25 | Full repayment | `25.` | Settles to 0; wallet-mode repayment debits wallet atomically; customer can't self-record cash |
| 26 | Revoked with debt | `26.` | Access off, debt + history preserved, new credit refused, repayment still allowed, audit logged |
| 27 | Cancelled with payment pending | `27.` | Counter approval after cancel refused; UPI captured after cancel → auto-refunded, no KOT |
| 28 | Refund & reconciliation | `28.` | UPI/Counter/Udhaar refunds; ledger sums = balances; DB blocks ledger UPDATE/DELETE and negative balances; non-owner can't refund |
| + | Gateway network failure | last test | Order stays unpaid and retryable, no KOT |

## Manual test script (local payment simulator)

With sample data loaded (`npm run db:seed`), log in as **aarav@brewqr.demo**, open `/t/demo-table-5`, add items, go to checkout.

| Scenario | Steps | Expected |
|---|---|---|
| UPI success | Choose UPI → Pay → *Approve in GPay* | "Server verified" toast, order Sent to kitchen, KOT appears on kitchen board |
| UPI failure | … → *Decline payment* | Payment FAILED, "Retry UPI payment" button on the order page |
| UPI pending | … → *Authorise only* | Server captures it during verification → PAID |
| Browser closed | … → Edge cases → *Pay, then close the browser* | Order page shows "Waiting for payment", then flips to PAID ~3 s later via webhook |
| Delayed webhook | … → *Pay with a delayed webhook* | PAID immediately; 6 s later the webhook is a no-op (Owner → Settings shows it received) |
| Tampered signature | … → *Return a tampered signature* | "Server rejected the callback"; still PENDING; attempt logged as SIGNATURE_INVALID in Owner → Payments |
| Amount mismatch | … → *Gateway reports a wrong amount* | Payment FAILED; Owner → Payments shows AMOUNT_MISMATCH attempt |
| Wallet top-up | Profile → Wallet → ₹200 → Top up → Approve | Balance increases only after server verification; ledger row marked TEST |
| Wallet / insufficient | Add items worth more than your wallet balance (shown on the Wallet option) | Option disabled with a Top up link; forcing it via the API returns 402 |
| Cash/Card | Choose Cash/Card → place → cashier approves with Card + ref | Customer sees "Pay at the counter" until approved, then kitchen gets the KOT |
| Reject | Cashier → Reject → reason | Customer notified with the reason, order cancelled |
| Udhaar | Aarav → Udhaar | Charged against limit, KOT immediately |
| Udhaar limit | **rohan** (seeded close to his ₹600 limit) → cart larger than his remaining credit | Option disabled ("Only ₹X left of ₹600") |
| Revoked | **sneha** | Udhaar option hidden; Profile → Udhaar shows debt with "Credit paused" |
| Repayment | Cashier → *Udhaar repayments* → Record, or Owner → Customers → Record repayment | Outstanding drops; ledger shows REPAYMENT with recorder name |
| Refund | Owner → Payments → open a PAID row → Refund | Status REFUNDED, ledger reversal, order cancelled if not yet served |
| Reconcile | Owner → Dashboard → *Reconcile pending UPI* | Pending UPI payments are checked against the gateway |

## Manual testing with real Razorpay (test mode)

1. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `PAYMENT_GATEWAY="razorpay"`; restart.
2. Pay by UPI with `success@razorpay` → order confirmed. With `failure@razorpay` → payment failed, retry available.
3. Close the Razorpay modal after paying (or close the tab) → the reconciler (every 60 s) or the webhook settles the order.
4. With ngrok + webhook configured, check Owner → Settings → *Webhook deliveries*.
5. Refund a PAID UPI order from Owner → Payments → it appears under *Refunds* in the Razorpay dashboard.
