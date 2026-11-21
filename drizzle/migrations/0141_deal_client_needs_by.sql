-- THE DAY HIS CLIENT NEEDS THE SPACE BY, TYPED ON THE DEAL (L91, the RC gate's Flow 11 step 7, 10-23: "they need the space by
-- December 1" was kept as words on the client talk, so no risk was said against a space listed for Jan 2027). "deals" gains
-- "clientNeedsBy" (date): the day the client of a tenant rep, buyer rep or management deal needs its space by, typed by Claude from
-- what he said; the deal's status compares it in SQL with the day the deal's space is available.
-- Additive: one empty column; nothing moved or dropped; no data changed. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0141_deal_client_needs_by
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "clientNeedsBy" date;
--> statement-breakpoint
COMMENT ON COLUMN "deals"."clientNeedsBy" IS 'The day the deal''s client needs its space by (L91, 0141), typed by Claude from what he said; compared with the space''s available day in the deal''s status.';
