import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { prisma } from "@/lib/db";
import { placeOrder } from "@/lib/orders/order.service";
import { counterService } from "@/lib/payments";
import { audit } from "@/lib/audit";
import { clearAuditLog, exportAuditCsv, cleanupWhere } from "@/lib/audit-cleanup";
import { upiLink, upiPayDetails } from "@/lib/upi";
import { installFakeRazorpay, makeWorld, key, type World } from "./helpers";

let w: World;
beforeAll(() => {
  installFakeRazorpay();
});
beforeEach(async () => {
  w = await makeWorld();
});

describe("UPI to the cafe's own QR (manual approval)", () => {
  async function qrOrder() {
    return placeOrder(w.alice, { tableId: w.table.id, items: w.cart(1), method: "COUNTER", counterMode: "UPI", idempotencyKey: key() });
  }

  it("is refused until the owner sets a UPI ID or QR image", async () => {
    await expect(qrOrder()).rejects.toMatchObject({ code: "UPI_QR_NOT_SET" });
  });

  it("waits for the cashier, then sends the KOT once approved as UPI", async () => {
    await prisma.cafe.update({ where: { id: w.cafe.id }, data: { upiId: "testcafe@okaxis", upiPayeeName: "Test Cafe" } });
    const r = await qrOrder();
    expect(r.next).toBe("PAY_AT_COUNTER");
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: r.paymentId } });
    expect(p.status).toBe("PENDING");
    expect(p.counterMode).toBe("UPI");
    expect(await prisma.kot.count({ where: { orderId: r.orderId } })).toBe(0);

    const o = await prisma.order.findUniqueOrThrow({ where: { id: r.orderId } });
    const pay = await upiPayDetails(w.cafe.id, o);
    expect(pay?.amountIncluded).toBe(true);
    expect(pay?.link).toContain("pa=testcafe%40okaxis");
    expect(pay?.link).toContain(`am=${(o.totalPaise / 100).toFixed(2)}`);
    expect(pay?.qr).toMatch(/^data:image\/png;base64,/);

    await expect(counterService.approve(r.paymentId, w.alice, { mode: "UPI" })).rejects.toMatchObject({ status: 403 });
    await counterService.approve(r.paymentId, w.cashier, { mode: "UPI", cardReference: "412345678901" });
    const after = await prisma.payment.findUniqueOrThrow({ where: { id: r.paymentId } });
    expect(after.status).toBe("PAID");
    expect(after.counterMode).toBe("UPI");
    expect(after.cardReference).toBe("412345678901");
    expect(await prisma.kot.count({ where: { orderId: r.orderId } })).toBe(1);
  });

  it("an uploaded QR image is shown as-is (amount typed by the customer)", async () => {
    await prisma.cafe.update({ where: { id: w.cafe.id }, data: { upiQrImage: "data:image/png;base64,AAAA" } });
    const pay = await upiPayDetails(w.cafe.id, { orderNumber: 7, totalPaise: 12345 });
    expect(pay?.qr).toBe("data:image/png;base64,AAAA");
    expect(pay?.amountIncluded).toBe(false);
    expect(pay?.link).toBeNull();
  });

  it("builds a standard UPI link", () => {
    expect(upiLink({ upiId: "a@b", payeeName: "My Cafe", amountPaise: 5050, note: "Order 3" })).toBe("upi://pay?pa=a%40b&pn=My%20Cafe&am=50.50&cu=INR&tn=Order%203");
  });
});

describe("Audit log cleanup", () => {
  async function addEntries(n: number, hoursAgo: number) {
    const at = new Date(Date.now() - hoursAgo * 3600_000);
    for (let i = 0; i < n; i++) await prisma.auditLog.create({ data: { actorRole: "SYSTEM", action: "TEST_ENTRY", entityType: "Test", entityId: `e${i}`, createdAt: at } });
  }

  it("the database still blocks normal edits and deletes", async () => {
    await audit(prisma, { actor: w.owner, action: "TEST", entityType: "Test", entityId: "x" });
    await expect(prisma.auditLog.deleteMany({})).rejects.toThrow(/append-only/);
    await expect(prisma.auditLog.updateMany({ data: { action: "CHANGED" } })).rejects.toThrow(/append-only/);
  });

  it("deletes only the chosen range, only after a matching backup, and records the cleanup", async () => {
    // Start from an empty log so counts are exact.
    const base = await exportAuditCsv("all");
    await clearAuditLog(w.owner, { range: "all", until: base.until, expectedCount: base.count }, null);

    await addEntries(2, 2); // inside last 24h
    await addEntries(3, 24 * 3); // inside last 7 days
    await addEntries(4, 24 * 60); // older than 30 days

    const backup = await exportAuditCsv("week");
    expect(backup.count).toBe(5 + 1); // + the previous AUDIT_LOG_CLEARED entry
    expect(backup.csv.split("\r\n").length).toBe(backup.count + 1);

    await expect(clearAuditLog(w.cashier, { range: "week", until: backup.until, expectedCount: backup.count }, null)).rejects.toMatchObject({ status: 403 });
    await expect(clearAuditLog(w.owner, { range: "week", until: backup.until, expectedCount: backup.count - 1 }, null)).rejects.toMatchObject({ code: "BACKUP_OUT_OF_DATE" });

    const r = await clearAuditLog(w.owner, { range: "week", until: backup.until, expectedCount: backup.count }, "1.2.3.4");
    expect(r.deleted).toBe(6);
    const left = await prisma.auditLog.findMany({ orderBy: { createdAt: "asc" } });
    expect(left.filter((a) => a.action === "TEST_ENTRY")).toHaveLength(4); // the old ones survive
    const cleared = left.filter((a) => a.action === "AUDIT_LOG_CLEARED");
    expect(cleared).toHaveLength(1);
    expect(cleared[0].metadata).toMatchObject({ range: "week", deleted: 6 });

    // The flag only lasted for that transaction.
    await expect(prisma.auditLog.deleteMany({})).rejects.toThrow(/append-only/);
  });

  it("entries added after the backup are never deleted", async () => {
    const backup = await exportAuditCsv("all");
    await new Promise((res) => setTimeout(res, 20));
    await audit(prisma, { actor: w.owner, action: "AFTER_BACKUP", entityType: "Test", entityId: "y" });
    await clearAuditLog(w.owner, { range: "all", until: backup.until, expectedCount: backup.count }, null);
    expect(await prisma.auditLog.count({ where: { action: "AFTER_BACKUP" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: cleanupWhere("all", backup.until) })).toBe(0);
  });
});
