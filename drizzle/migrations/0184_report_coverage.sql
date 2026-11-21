-- LISTING FRESHNESS (the owner and Paul, 10-24, plan item a). A report's coverage is typed on its upload, and a listing a newer report
-- covering it does not list is marked, never leased.
--  "businessDocuments" gains "reportDate" (date: the day the report says it is as of, else the upload's day), "coverageTowns" (text[]),
--   "coverageTypes" (text[]: the space uses), "coverageSfMin" / "coverageSfMax" (integer) and "coverageFrom" (varchar: printed, the
--   filters the export prints, read by the model; rows, worked out in SQL from the report's own rows).
--  "listings" gains "notInLatestDocId" (integer: the newer report covering it that does not list it) and "notInLatestSince" (date).
--  "businesses" gains "staleListingWeeks" (integer, 4: the owner's word): a listing not seen in that many weeks is stale.
-- Backfill: every market export already read gets its coverage from its own rows, its report date from its readings. No listing is
-- marked by this migration; the marks come with the next report saved. Additive. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0184_report_coverage
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "reportDate" date;
--> statement-breakpoint
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "coverageTowns" text[];
--> statement-breakpoint
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "coverageTypes" text[];
--> statement-breakpoint
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "coverageSfMin" integer;
--> statement-breakpoint
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "coverageSfMax" integer;
--> statement-breakpoint
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "coverageFrom" varchar(12);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "notInLatestDocId" integer;
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "notInLatestSince" date;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "staleListingWeeks" integer NOT NULL DEFAULT 4;
--> statement-breakpoint
UPDATE "businessDocuments" d SET
  "reportDate" = c.day, "coverageTowns" = c.towns, "coverageTypes" = c.types, "coverageSfMin" = c.smin, "coverageSfMax" = c.smax, "coverageFrom" = 'rows'
FROM (
  SELECT h."documentId" AS doc, min(h."observedAt")::date AS day,
    array_remove(array_agg(DISTINCT l.town), NULL) AS towns, array_remove(array_agg(DISTINCT coalesce(l."spaceUse", p."propertyType")), NULL) AS types,
    min(coalesce(h."sfMin", h."sfMax"))::int AS smin, max(coalesce(h."sfMax", h."sfMin"))::int AS smax
  FROM "listingHistory" h JOIN listings l ON l.id = h."listingId" AND l."businessId" = h."businessId"
  LEFT JOIN properties p ON p.id = l."propertyId" AND p."businessId" = l."businessId"
  WHERE h."documentId" IS NOT NULL AND h."removedAt" IS NULL
  GROUP BY h."documentId"
) c
WHERE d.id = c.doc AND d."coverageFrom" IS NULL;
--> statement-breakpoint
COMMENT ON COLUMN "listings"."notInLatestSince" IS 'A newer report covering it does not list it, since this day; unconfirmed, never leased (plan item a, 0184).';
