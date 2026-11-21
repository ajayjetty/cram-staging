-- HIS LISTINGS ON HIS SITE, ONE BY ONE ON HIS YES (the owner, 10-24, website item 1). "deals" gains:
--  - "onSiteAt" (timestamptz) and "onSiteBy" (integer, the login): his yes to show this listing of his own on his site. None: not shown.
--    A listing leaves the site by itself when its deal is won, lost, archived, deleted, marked off market or its space gone.
--  - "showRentOnSite" (boolean, false): his per-listing switch to show the asking rent; off, the page says "Contact for rate".
-- "businesses" gains "searchPingOn" (boolean, false): his setting to tell search engines (IndexNow) when a page of his site changes.
-- That reaches outside (a request to the search engines); off until he turns it on.
-- Additive: four columns; nothing moved or dropped; no data changed (no listing is on any site until he says so). Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0164_listing_on_site
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "onSiteAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "onSiteBy" integer;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "showRentOnSite" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "searchPingOn" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
COMMENT ON COLUMN "deals"."onSiteAt" IS 'His yes to show this listing on his site (website item 1, 0164); none: not shown.';
--> statement-breakpoint
COMMENT ON COLUMN "deals"."showRentOnSite" IS 'His switch to show this listing''s asking rent on his site; off: Contact for rate (0164).';
--> statement-breakpoint
COMMENT ON COLUMN "businesses"."searchPingOn" IS 'His setting to tell search engines (IndexNow) when a page of his site changes; reaches outside (0164).';
