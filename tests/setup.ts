import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { beforeAll } from "vitest";

/**
 * Tests run against a SEPARATE database (TEST_DATABASE_URL). Its schema is rebuilt
 * from the real migration SQL (including CHECK constraints and ledger triggers)
 * once per test file, so the integrity rules under test are the production ones.
 */
const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) throw new Error("Set TEST_DATABASE_URL in .env (e.g. postgresql://postgres:postgres@localhost:5432/brewqr_test)");
process.env.DATABASE_URL = testUrl;
process.env.PAYMENT_GATEWAY = "razorpay";
process.env.DB_POOL_SIZE = "12";

beforeAll(async () => {
  const c = new Client({ connectionString: testUrl });
  await c.connect();
  await c.query(`DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;`);
  const sql = readFileSync(path.join(__dirname, "..", "prisma", "migrations", "0001_init", "migration.sql"), "utf8");
  await c.query(sql);
  await c.end();
});
