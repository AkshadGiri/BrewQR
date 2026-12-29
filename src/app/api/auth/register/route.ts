import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma, isUniqueViolation } from "@/lib/db";
import { route, body, clientIp } from "@/lib/api";
import { createSession, hashPassword, SESSION_COOKIE } from "@/lib/auth";
import { cookieSecure } from "@/lib/env";
import { AppError } from "@/lib/errors";

const schema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(60),
  // Accept what phones autofill: "+91 98765 43210", "098765-43210", "9876543210".
  phone: z.preprocess((v) => (typeof v === "string" ? v.replace(/\D/g, "").replace(/^(?:91|0)(?=\d{10}$)/, "") : v), z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number")),
  email: z.string().trim().toLowerCase().email().optional().or(z.literal("")),
  password: z.string().min(6, "Password must be at least 6 characters").max(72),
});

export const POST = route(async (req) => {
  const input = await body(req, schema);
  const cafe = await prisma.cafe.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
  let user;
  try {
    user = await prisma.user.create({
      data: { cafeId: cafe.id, name: input.name, phone: input.phone, email: input.email || null, passwordHash: await hashPassword(input.password), role: "CUSTOMER", wallet: { create: {} } },
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError("ALREADY_REGISTERED", "An account with this phone or email already exists. Please sign in.", 409);
    throw e;
  }
  const { token, expiresAt } = await createSession(user.id, { ua: req.headers.get("user-agent"), ip: clientIp(req) });
  const res = NextResponse.json({ ok: true, redirect: "/menu" });
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: cookieSecure(), path: "/", expires: expiresAt });
  return res;
});
