# Local development

How to run BrewQR on your own machine. Commands are for Windows PowerShell; on macOS/Linux use the shell equivalents. For hosting it for real customers, see [DEPLOYMENT.md](DEPLOYMENT.md).

Tested on Windows 10/11. Run PowerShell as a normal user unless a step says **(Admin)**.

## 1. Install prerequisites

```powershell
# Node.js 22 LTS and Git
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id Git.Git

# PostgreSQL 16 — the installer opens; set the superuser password (e.g. postgres) and keep port 5432
winget install -e --id PostgreSQL.PostgreSQL.16 --interactive
```

Close and reopen PowerShell, then check:

```powershell
node -v          # v22.x
npm -v
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" --version
```

> No winget? Download Node from https://nodejs.org and PostgreSQL from https://www.postgresql.org/download/windows/ and run the installers.

## 2. Get the code

```powershell
git clone https://github.com/AkshadGiri/BrewQR.git
cd BrewQR
```

## 3. Install dependencies

```powershell
npm install
```

This also runs `prisma generate` the first time you build. If PowerShell blocks `npm` scripts with an execution-policy error:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

## 4. Configure environment variables

```powershell
Copy-Item .env.example .env
notepad .env
```

Change `postgres:postgres` in **both** `DATABASE_URL` and `TEST_DATABASE_URL` to `postgres:<your-password>`. Everything else works as-is: until you add Razorpay keys, UPI payments go through the built-in simulator (development only, never available in production).

## 5. Create the PostgreSQL databases

```powershell
$env:PGPASSWORD = "postgres"      # your PostgreSQL password
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -c "CREATE DATABASE brewqr;"
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -c "CREATE DATABASE brewqr_test;"
```

## 6. Run Prisma migrations

```powershell
npx prisma generate
npx prisma migrate deploy
```

This creates all tables **plus** the CHECK constraints and the immutable-ledger triggers.

## 7. Load sample data

```powershell
npm run db:seed
```

This **erases** the local `brewqr` database and fills it with a sample cafe, menu, tables, two weeks of orders and test accounts (printed at the end). It refuses to run with `NODE_ENV=production` or against a non-local database.

To start from an empty cafe instead, the way production does, skip this step and run `npm run setup`.

## 8. Start the application

```powershell
npm run dev
```

The console prints something like:

```
BrewQR listening on 0.0.0.0:3000 (development)
   Local:   http://localhost:3000
   Network: http://192.168.1.10:3000   (phones on the same Wi-Fi)
```

> Always start with `npm run dev` (not `npx next dev`) — the custom server also runs Socket.IO and the payment reconciler.

## 9. Open it in a browser

```powershell
Start-Process "http://localhost:3000"
```

Sign in with one of the sample accounts printed by `npm run db:seed`.

## 10. Test on a mobile phone over Wi-Fi

1. Phone and laptop on the **same Wi-Fi** (not a guest network that isolates devices).
2. Find your PC's IP (also printed by `npm run dev`):
   ```powershell
   Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch "Loopback|vEthernet" } | Select-Object IPAddress, InterfaceAlias
   ```
3. **(Admin)** allow the port through Windows Firewall:
   ```powershell
   New-NetFirewallRule -DisplayName "BrewQR 3000" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow -Profile Private
   ```
   Make sure the Wi-Fi network is set to **Private** (Settings → Network & Internet → Wi-Fi → your network).
4. Make QR codes point at your LAN address — set this in `.env`, then restart `npm run dev`:
   ```
   PUBLIC_BASE_URL="http://192.168.1.10:3000"
   ```
5. Open `http://192.168.1.10:3000` on the phone, or on the laptop open **Owner → Tables & QR**, and scan a table's QR with the phone camera. The menu opens with that table detected.

Run the automated payment tests any time:

```powershell
npm test
```

## Troubleshooting

| Symptom | Fix |
|---|---|
| `P1001: Can't reach database server` | PostgreSQL service not running: `Get-Service postgresql*` then `Start-Service postgresql-x64-16`. Check host/port in `DATABASE_URL`. |
| `password authentication failed for user "postgres"` | Wrong password in `.env`. Special characters must be URL-encoded (`@` → `%40`, `#` → `%23`). |
| `database "brewqr" does not exist` | Run step 5 again. |
| `relation "…" does not exist` | Migrations not applied: `npx prisma migrate deploy`. |
| `@prisma/client did not initialize yet` | `npx prisma generate`. |
| Prisma engine download fails (corporate proxy) | Set `HTTPS_PROXY` in PowerShell (`$env:HTTPS_PROXY="http://proxy:port"`) and rerun; or try a different network. |
| Port 3000 already in use | `Get-NetTCPConnection -LocalPort 3000 \| Select OwningProcess` then `Stop-Process -Id <pid>`, or set `PORT=3001` in `.env`. |
| Phone can't open the site | Firewall rule (step 10.3), network must be *Private*, use the IP not `localhost`, same Wi-Fi, disable VPN. |
| QR opens `localhost` on the phone | Set `PUBLIC_BASE_URL` (step 10.4) or open the Tables page via the LAN IP before printing. |
| No sound on cashier/kitchen | Browsers block audio until you click — press **Enable sound** once. |
| "Polling" instead of "Live" badge | Socket.IO blocked; app still updates every 6–15 s. Ensure you started with `npm run dev`. |
| Food photos missing | They load from images.unsplash.com; without internet a styled placeholder is shown. Upload your own via Owner → Menu. |
| `npm run db:seed` says tables are immutable | Seed uses `TRUNCATE`, which is allowed. If you edited the trigger, run `npm run db:reset`. |
| Razorpay checkout doesn't open | Check `RAZORPAY_KEY_ID` starts with `rzp_test_`, `PAYMENT_GATEWAY="razorpay"`, and that the browser can reach checkout.razorpay.com. |
| Razorpay webhooks not arriving | Webhooks need a public HTTPS URL. Locally, use a tunnel (e.g. `ngrok http 3000`) and register `<https-url>/api/webhooks/razorpay`. Payments still settle via callback + reconciler meanwhile. |
| Tests fail with "Set TEST_DATABASE_URL" | Add it to `.env` and create the `brewqr_test` database (step 5). Tests wipe that database, never `brewqr`. |
