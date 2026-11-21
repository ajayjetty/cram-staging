-- HIS ANSWER ON OUTSIDE SOURCES FOR HIS WEBSITE (tracker 21-25 W1; DECISIONS 1ck 1): the addresses he says are his own, his yes to web
-- content and to found photos, when and by whom. Additive: older rows read as not said, so nothing outside reaches his site (rule 18).
-- Numbered at merge, after the branches before it. Run by the owner: npx tsx scripts/db-migrate.ts --only 0231_site_sources_his
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteSourcesHis" text[];
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteWebContentYes" boolean;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteFoundPhotosYes" boolean;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteSourcesSaidAt" timestamp with time zone;
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteSourcesSaidBy" integer;
