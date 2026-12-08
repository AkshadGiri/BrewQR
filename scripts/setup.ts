/**
 * First-run setup for a new BrewQR installation.
 *
 *   npm run setup
 *
 * Creates the cafe and its owner account if they do not exist yet. Safe to run
 * again: it never modifies or deletes existing data. Values come from the
 * environment, or are asked for interactively when missing:
 *
 *   SETUP_CAFE_NAME, SETUP_OWNER_NAME, SETUP_OWNER_EMAIL, SETUP_OWNER_PHONE (optional),
 *   SETUP_OWNER_PASSWORD (min 12 characters)
 *
 * Everything else (address, GST, tables, menu, staff) is managed in the owner console.
 */
import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

const rl = stdin.isTTY ? createInterface({ input: stdin, output: stdout }) : null;

async function ask(envKey: string, question: string, opts: { secret?: boolean; optional?: boolean; validate?: (v: string) => string | null } = {}) {
  let value = process.env[envKey]?.trim() ?? "";
  for (;;) {
    if (!value) {
      if (!rl) {
        if (opts.optional) return "";
        throw new Error(`${envKey} is required (no terminal available to ask for it)`);
      }
      value = (await (opts.secret ? askHidden(question) : rl.question(`${question}: `))).trim();
    }
    if (!value && opts.optional) return "";
    const problem = !value ? "This value is required" : opts.validate?.(value) ?? null;
    if (!problem) return value;
    if (!rl) throw new Error(`${envKey}: ${problem}`);
    console.log(`  ✖ ${question}: ${problem}. Please try again.`);
    value = "";
  }
}

async function askHidden(question: string) {
  const r = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
  const original = r._writeToOutput;
  // Print the label on its own line: browser-based consoles (e.g. Railway) may not
  // display a partial line, which left people answering an invisible question.
  stdout.write(`${question} (typing is hidden), then press Enter:\n`);
  r._writeToOutput = (s: string) => {
    if (s.includes("\n") || s.includes("\r")) stdout.write("\n");
  };
  try {
    return await rl!.question("");
  } finally {
    r._writeToOutput = original;
  }
}

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "cafe";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");

  let cafe = await prisma.cafe.findFirst({ orderBy: { createdAt: "asc" } });
  if (cafe) {
    console.log(`✔ Cafe already exists: ${cafe.name}`);
  } else {
    const name = await ask("SETUP_CAFE_NAME", "Cafe name", { validate: (v) => (v.length < 2 || v.length > 60 ? "2–60 characters" : null) });
    cafe = await prisma.cafe.create({ data: { name, slug: slugify(name) } });
    console.log(`✔ Created cafe: ${cafe.name}`);
  }

  const existingOwner = await prisma.user.findFirst({ where: { cafeId: cafe.id, role: "OWNER", isActive: true } });
  if (existingOwner) {
    console.log(`✔ Owner account already exists: ${existingOwner.email ?? existingOwner.phone}`);
  } else {
    const name = await ask("SETUP_OWNER_NAME", "Owner's full name", { validate: (v) => (v.length < 2 ? "Enter a name" : null) });
    const email = (await ask("SETUP_OWNER_EMAIL", "Owner's email (used to sign in)", { validate: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? null : "Enter a valid email") })).toLowerCase();
    const phone = await ask("SETUP_OWNER_PHONE", "Owner's 10-digit mobile (optional, press Enter to skip)", {
      optional: true,
      validate: (v) => (/^[6-9]\d{9}$/.test(v) ? null : "Enter a valid 10-digit mobile number"),
    });
    const password = await ask("SETUP_OWNER_PASSWORD", "Owner password (min 12 characters)", {
      secret: true,
      validate: (v) => (v.length < 12 ? "Use at least 12 characters" : v.length > 72 ? "Use at most 72 characters" : null),
    });
    const owner = await prisma.user.create({
      data: { cafeId: cafe.id, name, email, phone: phone || null, passwordHash: await bcrypt.hash(password, 12), role: "OWNER" },
    });
    await prisma.auditLog.create({ data: { actorRole: "SYSTEM", action: "OWNER_BOOTSTRAPPED", entityType: "User", entityId: owner.id, metadata: { email } } });
    console.log(`✔ Created owner account: ${email}`);
  }

  console.log("\nSetup complete. Sign in at /login, then use the owner console to add tables, the menu and staff.");
}

main()
  .catch((e) => {
    console.error(`✖ ${(e as Error).message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    rl?.close();
    await prisma.$disconnect();
  });
