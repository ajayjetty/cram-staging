-- THE TENANCY'S RENT A SQUARE FOOT, TYPED (the owner's yes, 10-21, D11: "keep only said values, in columns"; a signing gave tenancy
-- #42 $15,300 a month, $2.55 times 6,000 SF, which nobody said). Three columns, added; nothing changed or removed:
--   tenancies."rentRateValue" (the figure), "rentRateUnit" (usd_per_sf_month | usd_per_sf_year), "rentRateBasis" (nnn, gross, ...)
-- Safe to run twice. Run BEFORE the code that writes them goes live.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0088_tenancy_rent_rate
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "rentRateValue" numeric(14, 4);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "rentRateUnit" varchar(24);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "rentRateBasis" varchar(24);
