# Deployment

How to run BrewQR in production for a real cafe. For running it on your own machine, see [DEVELOPMENT.md](DEVELOPMENT.md).

## What you need

| | Notes |
|---|---|
| A host that runs a long-lived Node process | Railway, Render, Fly.io or any VPS with Docker. Serverless platforms (e.g. Vercel) cannot run the real-time server. |
| PostgreSQL 14+ | Managed is recommended (Railway Postgres, Neon, Supabase, RDS). Turn on automated daily backups. |
| A domain with HTTPS | Table QR codes point at it, so pick one you will keep. Changing it later means reprinting every QR code. |
| UPI ID or QR (default) | The cafe's own UPI ID or QR image, entered in Owner → Settings → UPI QR payments. Customers pay it directly and the cashier confirms. |
| Razorpay account (optional) | Only for automatic online UPI. Test keys for staging, live keys (after KYC/activation) for real payments. |
| Cloudinary account | Optional, for uploading menu photos. |

The app ships as a Docker image (`Dockerfile`). It serves web pages, the API and live updates on a single port and runs the payment reconciler in the background.

> **Run exactly one instance.** Live updates, the login rate limiter and the payment reconciler run inside the process. Scale vertically (more CPU/RAM), not horizontally, until those move to a shared store such as Redis.

## Environment variables

Set these on the hosting platform. The server refuses to start in production if a required value is missing or unsafe, and prints exactly which one.

| Variable | Required | Value |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `PUBLIC_BASE_URL` | yes | `https://order.yourcafe.in` (no trailing slash) |
| `RAZORPAY_KEY_ID` | optional (all three or none) | `rzp_live_…` (or `rzp_test_…` for staging) |
| `RAZORPAY_KEY_SECRET` | optional (all three or none) | From the Razorpay dashboard |
| `RAZORPAY_WEBHOOK_SECRET` | optional (all three or none) | The secret you enter when creating the webhook (see below) |
| `PORT` | no | Set by most platforms automatically; defaults to 3000 |
| `RAZORPAY_AUTO_CAPTURE` | no | `true` (default) |
| `UPI_EXPIRY_MINUTES` | no | `20` (default) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | no | Enables photo uploads in the menu editor |
| `COOKIE_SECURE` | no | Secure by default in production; set `false` only for a plain-HTTP private-network install |

Generate the webhook secret with a password manager or:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## First deployment (Railway)

The repository includes `railway.json`, which builds the Dockerfile, runs database migrations before each release and health-checks `/api/health`.

1. **Create the project.** Railway → New Project → Deploy from GitHub repo → select the repository.
2. **Add PostgreSQL.** In the project: New → Database → PostgreSQL.
3. **Set variables** on the app service (Variables tab):
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (reference variable)
   - `PUBLIC_BASE_URL` as above, plus the three `RAZORPAY_*` keys only if you use Razorpay
4. **Add a domain.** Settings → Networking → Generate Domain, or add your own custom domain and create the DNS record Railway shows. Put the final `https://` URL in `PUBLIC_BASE_URL`.
5. **Deploy.** Railway builds the image, runs `prisma migrate deploy`, starts the server and waits for `/api/health` to return 200.
6. **Create the cafe and owner account** (once), from your machine with the [Railway CLI](https://docs.railway.com/guides/cli):
   ```bash
   railway link              # pick the project and the app service
   railway ssh               # opens a shell inside the running container
   npm run setup             # run this inside that shell
   ```
   It asks for the cafe name, owner name, email and a password (minimum 12 characters). Running it again changes nothing.
7. **(Razorpay only) Configure the Razorpay webhook.** Razorpay dashboard → Webhooks → Add:
   - URL: `<PUBLIC_BASE_URL>/api/webhooks/razorpay`
   - Secret: the same value as `RAZORPAY_WEBHOOK_SECRET`
   - Events: `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed`
8. **Set up the cafe.** Sign in at `<PUBLIC_BASE_URL>/login` as the owner, then in the owner console:
   - **Settings**: address, phone, GST and service charge. The Integrations card should show Razorpay and the webhook as configured.
   - **Menu**: categories, items, add-ons, photos.
   - **Tables & QR**: add tables, then print the QR cards.
   - **Staff**: create cashier and kitchen accounts.

### Other platforms

Any Docker host works. For each release:

```bash
docker build -t brewqr .
docker run --rm --env-file prod.env brewqr npx prisma migrate deploy   # apply migrations
docker run -d --restart unless-stopped --env-file prod.env -p 3000:3000 brewqr
docker exec -it <container> npm run setup                              # first deployment only
```

Put a reverse proxy with TLS in front (Caddy, nginx, or the platform's load balancer) and make sure it passes WebSocket upgrades on `/socket.io`.

## Before going live: checklist

- [ ] Owner → Settings → UPI QR payments has the cafe UPI ID (or QR image), and a test order shows the right QR.
- [ ] (Razorpay only) Live Razorpay keys (`rzp_live_…`) are set and the account is activated. The server logs a warning on boot while test keys are in use.
- [ ] (Razorpay only) Razorpay webhook created with the six events above. After a first payment, Owner → Settings → Webhook deliveries shows events arriving.
- [ ] A real test order paid with UPI and refunded from Owner → Payments.
- [ ] Database backups enabled, and one restore tested.
- [ ] `PUBLIC_BASE_URL` is the final domain; QR codes printed from Owner → Tables & QR open the menu on a phone.
- [ ] The owner password is unique and stored in a password manager. `SETUP_*` variables, if used, are removed from the environment.
- [ ] Cashier and kitchen staff each have their own account.
- [ ] An uptime monitor checks `<PUBLIC_BASE_URL>/api/health`.

## Releases

Every push to `main` runs CI (typecheck, payment tests, production build). With Railway connected to the repository, a green push to `main` deploys automatically:

1. Pre-deploy: `prisma migrate deploy` applies any new migrations. If it fails, the release is stopped and the previous version keeps running.
2. The new container starts and must pass `/api/health`.
3. Traffic switches over; the old container receives `SIGTERM` and finishes in-flight requests before exiting.

Migrations must stay backward compatible with the previous release (add columns, don't rename or drop in the same release), because the old version keeps serving traffic until the new one is healthy.

**Rollback:** redeploy the previous deployment from the Railway dashboard. Roll back the database only by restoring a backup, and only if a migration damaged data.

## Operations

| Task | How |
|---|---|
| Health | `GET /api/health` → `{"status":"ok"}` (checks the database too) |
| Logs | Platform log viewer. Payment problems are logged with `[reconcile]`, `[api]` and webhook prefixes. |
| Stuck UPI payment | Reconciled automatically every minute. Owner → Payments → open the payment → Reconcile to force it. |
| Failed webhooks | Owner → Settings → Webhook deliveries. Razorpay retries failed deliveries automatically. |
| Payment audit | Owner → Audit log, and Owner → Payments → Export CSV |
| Reset a staff password | Owner → Staff |
| Database GUI | `railway connect Postgres`, or `npx prisma studio` with `DATABASE_URL` pointed at production (read carefully, write rarely) |

**Never run `npm run db:seed` or `npm run db:reset` against production.** Both erase data. The seed refuses to run with `NODE_ENV=production` or against a non-local database host.

## Keeping data safe across deploys

All cafe data lives in the Postgres database, which is a separate service from the app. Redeploying the app never touches it.

- Each deploy runs `prisma migrate deploy` first. It only applies migrations that have not run yet, and every migration in this repo only adds tables, columns or rules. None deletes data.
- `npm run db:seed` (sample data) refuses to run in production and against any non-local database.
- Turn on Railway's Postgres backups so you can recover from mistakes outside the app.
- Do not move the app to a serverless host such as Vercel: BrewQR needs a long-running server for live updates (Socket.IO) and its background payment checks.
