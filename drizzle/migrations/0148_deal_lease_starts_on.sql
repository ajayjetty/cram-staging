-- THE DAY THE LEASE STARTS, TYPED ON THE DEAL (Flow 11, the owner's run 10-23: "Halcyon signed, the lease starts December 1" closed the
-- deal won and kept December 1 only as a note). "deals" gains "leaseStartsOn" (date): the day the lease (or the purchase) signed on the
-- deal starts, typed by Claude from what he said when the deal is won or signed (change_record kind deal op close, leaseStartsOn), or
-- stated later (op update).
-- Additive: one empty column; nothing moved or dropped; no data changed. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0148_deal_lease_starts_on
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "leaseStartsOn" date;
--> statement-breakpoint
COMMENT ON COLUMN "deals"."leaseStartsOn" IS 'The day the lease signed on the deal starts (Flow 11, 0148), typed by Claude from what he said when it was won or signed.';
