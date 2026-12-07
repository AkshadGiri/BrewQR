/**
 * Real-time fan-out via Socket.IO. The Socket.IO server is created in server.ts and
 * stored on globalThis so API route handlers (same Node process) can emit.
 * Events are queued during a DB transaction and only flushed AFTER commit, so clients
 * never see state that might still roll back.
 */
import type { Server } from "socket.io";

export type RealtimeEvent = { room: string; event: string; payload: unknown };

export const Rooms = {
  role: (r: string) => `role:${r}`,
  user: (id: string) => `user:${id}`,
  order: (id: string) => `order:${id}`,
  menu: "menu",
};

type G = { __brewqrIO?: Server };

export function getIO(): Server | undefined {
  return (globalThis as G).__brewqrIO;
}

export function setIO(io: Server) {
  (globalThis as G).__brewqrIO = io;
}

export function flush(events: RealtimeEvent[]) {
  const io = getIO();
  if (!io) return;
  for (const e of events) io.to(e.room).emit(e.event, e.payload);
}

export class EventBag {
  readonly events: RealtimeEvent[] = [];
  push(room: string, event: string, payload: unknown) {
    this.events.push({ room, event, payload });
  }
  orderChanged(order: { id: string; customerId: string; orderNumber?: number }, extra: Record<string, unknown> = {}) {
    const p = { orderId: order.id, orderNumber: order.orderNumber, ...extra };
    this.push(Rooms.order(order.id), "order.updated", p);
    this.push(Rooms.user(order.customerId), "order.updated", p);
    this.push(Rooms.role("OWNER"), "order.updated", p);
    this.push(Rooms.role("CASHIER"), "order.updated", p);
  }
  flush() {
    flush(this.events);
  }
}
