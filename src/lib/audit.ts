import type { Prisma } from "@prisma/client";
import type { Db } from "./db";

export type Actor = { id: string; role: "OWNER" | "CASHIER" | "KITCHEN" | "CUSTOMER"; name: string };
export const SYSTEM_ACTOR = { id: null, role: "SYSTEM" } as const;

export async function audit(
  db: Db,
  input: {
    actor: Actor | null;
    actorRole?: string;
    action: string;
    entityType: string;
    entityId: string;
    metadata?: Record<string, unknown>;
    ip?: string | null;
  },
) {
  await db.auditLog.create({
    data: {
      actorId: input.actor?.id ?? null,
      actorRole: input.actor?.role ?? input.actorRole ?? "SYSTEM",
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
      ip: input.ip ?? null,
    },
  });
}
