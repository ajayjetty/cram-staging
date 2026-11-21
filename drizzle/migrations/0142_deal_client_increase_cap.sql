-- THE MOST HIS CLIENT WILL TAKE ON A YEARLY RENT INCREASE, TYPED ON THE DEAL (L94, the RC gate's Flow 11 step 10, 10-23: "they want
-- a 3% cap on annual increases" was kept as words on the client talk, so no status or summary read the cap back). "deals" gains
-- "clientIncreaseCapValue" (numeric, the figure: 3) and "clientIncreaseCapUnit" (its unit: percent, or a dollar figure per SF), typed
-- by Claude from what he said; the deal's status compares it in SQL with the yearly increase of the round agreed or on the table.
-- Additive: two empty columns; nothing moved or dropped; no data changed. Safe to run twice. Run BEFORE the code that reads it.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0142_deal_client_increase_cap
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "clientIncreaseCapValue" numeric;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "clientIncreaseCapUnit" varchar(24);
--> statement-breakpoint
COMMENT ON COLUMN "deals"."clientIncreaseCapValue" IS 'The most the deal''s client will take on a yearly rent increase, the figure (L94, 0142), typed by Claude from what he said; its unit is clientIncreaseCapUnit.';
--> statement-breakpoint
COMMENT ON COLUMN "deals"."clientIncreaseCapUnit" IS 'The unit of clientIncreaseCapValue (L94, 0142): percent, usd_per_sf, usd_per_sf_month or usd_per_sf_year.';
