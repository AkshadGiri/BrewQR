import { PrismaClient, Prisma } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = globalThis as unknown as { __prisma?: PrismaClient };

function createClient() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const adapter = new PrismaPg({ connectionString: url, max: Number(process.env.DB_POOL_SIZE ?? 10) });
  return new PrismaClient({ adapter, log: process.env.PRISMA_LOG === "1" ? ["query", "warn", "error"] : process.env.VITEST ? [] : ["warn", "error"] });
}

export const prisma: PrismaClient = globalForPrisma.__prisma ?? createClient();
globalForPrisma.__prisma = prisma;

export type Tx = Prisma.TransactionClient;
export type Db = PrismaClient | Tx;

/** Run work in a SERIALIZABLE-safe transaction with retry on serialization / deadlock errors. */
export async function withTx<T>(fn: (tx: Tx) => Promise<T>, opts: { retries?: number; timeoutMs?: number } = {}): Promise<T> {
  const retries = opts.retries ?? 3;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await prisma.$transaction(fn, { timeout: opts.timeoutMs ?? 15000, maxWait: 10000 });
    } catch (e) {
      lastErr = e;
      const msg = String((e as Error)?.message ?? e);
      const retryable = /40001|40P01|could not serialize|deadlock detected|P2034/.test(msg);
      if (!retryable || attempt === retries) throw e;
      await new Promise((r) => setTimeout(r, 20 * (attempt + 1) + Math.random() * 30));
    }
  }
  throw lastErr;
}

export function isUniqueViolation(e: unknown, field?: string): boolean {
  const err = e as { code?: string; meta?: { target?: unknown }; message?: string };
  const isP2002 = err?.code === "P2002" || /Unique constraint failed|23505/.test(String(err?.message ?? ""));
  if (!isP2002) return false;
  if (!field) return true;
  return JSON.stringify(err.meta?.target ?? err.message ?? "").includes(field);
}
