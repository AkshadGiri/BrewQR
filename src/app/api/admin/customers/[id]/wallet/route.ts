import { z } from "zod";
import { withTx } from "@/lib/db";
import { route, body } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { AppError } from "@/lib/errors";
import { getOrCreateWallet, postWalletEntry } from "@/lib/payments/wallet.service";
import { EventBag, Rooms } from "@/lib/realtime";

/** Owner goodwill credit / correction debit. Always an immutable ADJUSTMENT ledger entry with a reason. */
export const POST = route<{ id: string }>(async (req, { params }) => {
  const user = await requireUser(["OWNER"]);
  const input = await body(req, z.object({ direction: z.enum(["CREDIT", "DEBIT"]), amountPaise: z.number().int().positive().max(1_000_000), reason: z.string().trim().min(3).max(120), idempotencyKey: z.string().min(8).max(64) }));
  const bag = new EventBag();
  const res = await withTx(async (tx) => {
    const wallet = await getOrCreateWallet(tx, params.id);
    const r = await postWalletEntry(tx, { walletId: wallet.id, direction: input.direction, reason: "ADJUSTMENT", amountPaise: input.amountPaise, idempotencyKey: `adjust:${input.idempotencyKey}`, actorId: user.id, note: input.reason });
    if (!r.ok) throw new AppError("INSUFFICIENT_BALANCE", "Wallet balance is lower than the debit amount", 409);
    await audit(tx, { actor: user, action: `WALLET_ADJUST_${input.direction}`, entityType: "Wallet", entityId: wallet.id, metadata: { customerId: params.id, amountPaise: input.amountPaise, reason: input.reason } });
    bag.push(Rooms.user(params.id), "wallet.updated", { balancePaise: r.balanceAfterPaise });
    return r;
  });
  bag.flush();
  return { balancePaise: res.balanceAfterPaise };
});
