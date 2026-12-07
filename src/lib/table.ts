import { cookies } from "next/headers";
import { prisma } from "./db";
import { TABLE_COOKIE } from "./auth";

/** Table detected from the QR cookie (re-validated on every request). */
export async function currentTable() {
  const jar = await cookies();
  const token = jar.get(TABLE_COOKIE)?.value;
  if (!token) return null;
  const qr = await prisma.qrToken.findUnique({ where: { token }, include: { table: true } });
  if (!qr || !qr.isActive || !qr.table.isActive) return null;
  return qr.table;
}
