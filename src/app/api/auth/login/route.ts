import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { route, body, clientIp } from "@/lib/api";
import { checkLoginRate, createSession, homeForRole, SESSION_COOKIE, verifyPassword } from "@/lib/auth";
import { cookieSecure } from "@/lib/env";
import { audit } from "@/lib/audit";
import { AppError } from "@/lib/errors";

const schema = z.object({ identifier: z.string().trim().min(3, "Enter your email or phone"), password: z.string().min(1, "Enter your password") });

export const POST = route(async (req) => {
  const { identifier, password } = await body(req, schema);
  const ip = clientIp(req);
  checkLoginRate(`${ip}:${identifier.toLowerCase()}`);
  const id = identifier.toLowerCase();
  const user = await prisma.user.findFirst({ where: { OR: [{ email: id }, { phone: identifier.replace(/\D/g, "").slice(-10) || "__none__" }] } });
  if (!user || !(await verifyPassword(password, user.passwordHash))) throw new AppError("INVALID_CREDENTIALS", "Incorrect email/phone or password", 401);
  if (!user.isActive) throw new AppError("ACCOUNT_DISABLED", "This account has been disabled. Contact the cafe owner.", 403);
  const { token, expiresAt } = await createSession(user.id, { ua: req.headers.get("user-agent"), ip });
  await audit(prisma, { actor: { id: user.id, role: user.role, name: user.name }, action: "LOGIN", entityType: "User", entityId: user.id, ip });
  const res = NextResponse.json({ ok: true, role: user.role, redirect: homeForRole(user.role), user: { id: user.id, name: user.name, role: user.role } });
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: cookieSecure(), path: "/", expires: expiresAt });
  return res;
});
