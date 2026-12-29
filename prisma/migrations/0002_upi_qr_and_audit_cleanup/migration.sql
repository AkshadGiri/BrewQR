-- Additive only: no existing row is changed or removed by this migration.

-- Pay to the cafe's own UPI QR, confirmed manually by the cashier or owner.
ALTER TYPE "CounterMode" ADD VALUE IF NOT EXISTS 'UPI';

ALTER TABLE "Cafe" ADD COLUMN IF NOT EXISTS "upiId" TEXT;
ALTER TABLE "Cafe" ADD COLUMN IF NOT EXISTS "upiPayeeName" TEXT;
ALTER TABLE "Cafe" ADD COLUMN IF NOT EXISTS "upiQrImage" TEXT;

-- Audit log: still never editable. Deleting is allowed only inside a transaction
-- that has explicitly turned on brewqr.audit_cleanup (the owner's cleanup action).
CREATE OR REPLACE FUNCTION brewqr_audit_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('brewqr.audit_cleanup', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Table % is append-only (immutable ledger). % is not allowed.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_log_immutable ON "AuditLog";
CREATE TRIGGER audit_log_immutable BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION brewqr_audit_guard();
