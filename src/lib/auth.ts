import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import type { Role } from "@prisma/client";
import { prisma } from "./db";
import { randomToken } from "./ids";
import { Errors } from "./errors";
import type { Actor } from "./audit";

export const SESSION_COOKIE = "brewqr_session";
export const TABLE_COOKIE = "brewqr_table";
const SESSION_DAYS = 7;

export type SessionUser = Actor & { email: string | null; phone: string | null; cafeId: string };

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 10);
}
export async function verifyPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

export async function createSession(userId: string, meta: { ua?: string | null; ip?: string | null } = {}) {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await prisma.session.create({
    data: { tokenHash: hashToken(token), userId, expiresAt, userAgent: meta.ua?.slice(0, 200), ip: meta.ip ?? null },
  });
  return { token, expiresAt };
}

export async function userFromToken(token: string | undefined | null): Promise<SessionUser | null> {
  if (!token) return null;
  const s = await prisma.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!s || s.expiresAt < new Date() || !s.user.isActive) return null;
  const u = s.user;
  return { id: u.id, role: u.role, name: u.name, email: u.email, phone: u.phone, cafeId: u.cafeId };
}

export async function currentUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  return userFromToken(jar.get(SESSION_COOKIE)?.value);
}

export async function requireUser(roles?: Role[]): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) throw Errors.unauthorized();
  if (roles && !roles.includes(u.role)) throw Errors.forbidden();
  return u;
}

export async function destroySession(token: string | undefined) {
  if (!token) return;
  await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
}

export function homeForRole(role: Role): string {
  switch (role) {
    case "OWNER":
      return "/admin";
    case "CASHIER":
      return "/cashier";
    case "KITCHEN":
      return "/kitchen";
    default:
      return "/menu";
  }
}

/** Very small in-memory login rate limiter (per process). */
const attempts = new Map<string, { n: number; until: number }>();
export function checkLoginRate(key: string) {
  const now = Date.now();
  const a = attempts.get(key);
  if (a && a.until > now && a.n >= 8) throw Errors.conflict("RATE_LIMITED", "Too many attempts. Try again in a minute.");
  if (!a || a.until < now) attempts.set(key, { n: 1, until: now + 60_000 });
  else a.n++;
}
