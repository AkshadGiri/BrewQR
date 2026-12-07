import { randomBytes } from "node:crypto";
import { withTx } from "@/lib/db";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";

/** Revoke the current QR token and issue a new one (old printed QR stops working). */
export const POST = route<{ id: string }>(async (_req, { params }) => {
  const user = await requireUser(["OWNER"]);
  const token = await withTx(async (tx) => {
    await tx.qrToken.updateMany({ where: { tableId: params.id, isActive: true }, data: { isActive: false, revokedAt: new Date() } });
    const t = await tx.qrToken.create({ data: { tableId: params.id, token: randomBytes(12).toString("base64url") } });
    await audit(tx, { actor: user, action: "QR_ROTATED", entityType: "CafeTable", entityId: params.id, metadata: {} });
    return t;
  });
  return { token: token.token };
});
