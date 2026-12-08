import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { TABLE_COOKIE } from "@/lib/auth";
import { cookieSecure } from "@/lib/env";

/** QR target: /t/<token>. Validates the token, remembers the table, opens the menu. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const qr = await prisma.qrToken.findUnique({ where: { token }, include: { table: true } });
  const base = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  const origin = `${proto}://${base}`;
  if (!qr || !qr.isActive || !qr.table.isActive) return NextResponse.redirect(new URL("/menu?qr=invalid", origin));
  await prisma.qrToken.update({ where: { id: qr.id }, data: { scanCount: { increment: 1 } } });
  const res = NextResponse.redirect(new URL("/menu", origin));
  res.cookies.set(TABLE_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: cookieSecure(), path: "/", maxAge: 60 * 60 * 6 });
  return res;
}
