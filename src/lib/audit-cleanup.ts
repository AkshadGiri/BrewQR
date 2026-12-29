import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma, withTx } from "./db";
import { AppError } from "./errors";
import { audit, type Actor } from "./audit";

export const CLEANUP_RANGES = ["day", "week", "month", "all"] as const;
export type CleanupRange = (typeof CLEANUP_RANGES)[number];
export const rangeSchema = z.enum(CLEANUP_RANGES);

const HOURS: Record<Exclude<CleanupRange, "all">, number> = { day: 24, week: 24 * 7, month: 24 * 30 };
export const RANGE_LABEL: Record<CleanupRange, string> = { day: "last 24 hours", week: "last 7 days", month: "last 30 days", all: "all time" };

/** Entries in the range, created at or before `until` (the moment the backup was made). */
export function cleanupWhere(range: CleanupRange, until: Date): Prisma.AuditLogWhereInput {
  const createdAt: Prisma.DateTimeFilter = { lte: until };
  if (range !== "all") createdAt.gte = new Date(until.getTime() - HOURS[range] * 3600_000);
  return { createdAt };
}

const esc = (v: unknown) => {
  let s = v === null || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet apps from running it as a formula
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Full backup of the entries a cleanup would delete, as CSV (opens in Excel / Google Sheets). */
export async function exportAuditCsv(range: CleanupRange) {
  const until = new Date();
  const rows = await prisma.auditLog.findMany({ where: cleanupWhere(range, until), orderBy: { createdAt: "asc" }, include: { actor: { select: { name: true, email: true } } } });
  const header = ["Id", "Time (IST)", "Time (UTC)", "Actor", "Actor email", "Actor role", "Action", "Entity type", "Entity id", "Details", "IP"];
  const lines = rows.map((r) =>
    [r.id, r.createdAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }), r.createdAt.toISOString(), r.actor?.name, r.actor?.email, r.actorRole, r.action, r.entityType, r.entityId, r.metadata, r.ip].map(esc).join(","),
  );
  const csv = "\uFEFF" + [header.join(","), ...lines].join("\r\n");
  return { csv, count: rows.length, until };
}

/**
 * Deletes exactly the entries that were in the backup: same range, created at or before the
 * backup time, and the count must still match (so an entry the backup missed is never deleted).
 * Leaves one new entry recording who cleared what.
 */
export async function clearAuditLog(actor: Actor, input: { range: CleanupRange; until: Date; expectedCount: number }, ip: string | null) {
  if (actor.role !== "OWNER") throw new AppError("FORBIDDEN", "Only the owner can delete audit logs", 403);
  if (Number.isNaN(input.until.getTime()) || input.until.getTime() > Date.now() + 5_000) throw new AppError("INVALID_INPUT", "Download the backup first", 400);
  if (Date.now() - input.until.getTime() > 30 * 60_000) throw new AppError("BACKUP_TOO_OLD", "The backup is older than 30 minutes. Please download a fresh backup.", 409);
  const where = cleanupWhere(input.range, input.until);
  return withTx(async (tx) => {
    const count = await tx.auditLog.count({ where });
    if (count !== input.expectedCount) throw new AppError("BACKUP_OUT_OF_DATE", "The log changed since your backup. Please download the backup again.", 409);
    // The database refuses audit deletes unless this flag is on for this one transaction.
    await tx.$executeRaw`SELECT set_config('brewqr.audit_cleanup', 'on', true)`;
    const { count: deleted } = await tx.auditLog.deleteMany({ where });
    await tx.$executeRaw`SELECT set_config('brewqr.audit_cleanup', 'off', true)`;
    await audit(tx, { actor, action: "AUDIT_LOG_CLEARED", entityType: "AuditLog", entityId: "-", metadata: { range: input.range, label: RANGE_LABEL[input.range], deleted, backupTakenAt: input.until.toISOString() }, ip });
    return { deleted };
  });
}
