/**
 * BrewQR server: Next.js + Socket.IO on one port, plus a background UPI
 * reconciler. `npm run dev` for development, `npm start` for production.
 */
import "dotenv/config";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import next from "next";
import { Server } from "socket.io";
import { parse as parseCookie } from "./src/lib/cookie-parse";
import { validateProductionEnv } from "./src/lib/env";

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? "0.0.0.0";

try {
  const { warnings } = validateProductionEnv();
  for (const w of warnings) console.warn(`[config] ${w}`);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}

const app = next({ dev, hostname: "localhost", port });
const handle = app.getRequestHandler();

app.prepare().then(async () => {
  // Import after Next is ready so the same module instances are shared.
  const { setIO, Rooms } = await import("./src/lib/realtime");
  const { userFromToken, SESSION_COOKIE } = await import("./src/lib/auth");
  const { prisma } = await import("./src/lib/db");
  const { razorpayService } = await import("./src/lib/payments");

  const httpServer = createServer((req, res) => handle(req, res));
  const io = new Server(httpServer, { path: "/socket.io", cors: { origin: false } });
  setIO(io);

  io.use(async (socket, nextFn) => {
    try {
      const cookies = parseCookie(socket.handshake.headers.cookie ?? "");
      const user = await userFromToken(cookies[SESSION_COOKIE]);
      socket.data.user = user;
      nextFn();
    } catch (e) {
      nextFn(e as Error);
    }
  });

  io.on("connection", (socket) => {
    const user = socket.data.user as { id: string; role: string } | null;
    socket.join(Rooms.menu); // everyone gets live menu availability
    if (user) {
      socket.join(Rooms.user(user.id));
      socket.join(Rooms.role(user.role));
    }
    // Customers may only follow their own orders; staff may follow any.
    socket.on("order:join", async (orderId: string) => {
      if (!user || typeof orderId !== "string") return;
      if (user.role !== "CUSTOMER") return socket.join(Rooms.order(orderId));
      const o = await prisma.order.findUnique({ where: { id: orderId }, select: { customerId: true } });
      if (o?.customerId === user.id) socket.join(Rooms.order(orderId));
    });
  });

  // Background reconciliation of UPI payments whose callback/webhook never arrived.
  const sweep = async () => {
    try {
      const r = await razorpayService.reconcileStale(60);
      const changed = r.filter((x) => "changed" in x && x.changed);
      if (changed.length) console.log(`[reconcile] settled ${changed.length} UPI payment(s)`);
    } catch (e) {
      console.error("[reconcile] sweep failed", (e as Error).message);
    }
  };
  const sweeper = setInterval(sweep, Number(process.env.RECONCILE_INTERVAL_MS ?? 60_000));
  sweeper.unref();

  httpServer.listen(port, hostname, () => {
    console.log(`BrewQR listening on ${hostname}:${port} (${dev ? "development" : "production"})`);
    if (dev) {
      console.log(`   Local:   http://localhost:${port}`);
      const lan = Object.values(networkInterfaces())
        .flat()
        .filter((n) => n && n.family === "IPv4" && !n.internal)
        .map((n) => n!.address);
      for (const ip of lan) console.log(`   Network: http://${ip}:${port}   (phones on the same Wi-Fi)`);
    }
  });

  // Graceful shutdown: stop accepting connections, let in-flight requests finish,
  // then close the DB pool. Hosting platforms send SIGTERM before replacing a container.
  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    console.log(`[server] ${signal} received, shutting down`);
    clearInterval(sweeper);
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    io.close();
    httpServer.close(async () => {
      await prisma.$disconnect().catch(() => {});
      process.exit(0);
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
});
