-- THE LEASE KIND AND THE SUBLEASE'S END, TYPED (the owner's FIX2 rule 1 and the desk's yes, 10-31: "Matching judges every requirement on
-- file, including lease type and sublease end date (Albrae's Dec 2028 fails the Feb 2029 must)"; rule 14: a new kind of value is a new
-- typed column). A listing and each file's reading of it: leaseKind, direct or sublease, and subleaseEndsOn, the first day of the month
-- (or the day) a sublease runs through. A client search's named need tied to a field (its says, its needs, and the document a need was made
-- for): valueDate, the day the need is checked against (the test lease_through). Additive: columns only, all nullable, no row changed.
-- Safe to run twice. Run BEFORE the code.
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "leaseKind" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "subleaseEndsOn" date;
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "leaseKind" text;
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "subleaseEndsOn" date;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_lease_kind_known') THEN
    ALTER TABLE "listings" ADD CONSTRAINT "listings_lease_kind_known" CHECK ("leaseKind" IS NULL OR "leaseKind" IN ('direct', 'sublease'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listing_history_lease_kind_known') THEN
    ALTER TABLE "listingHistory" ADD CONSTRAINT "listing_history_lease_kind_known" CHECK ("leaseKind" IS NULL OR "leaseKind" IN ('direct', 'sublease'));
  END IF;
END $$;
ALTER TABLE "searchFeatureNeeds" ADD COLUMN IF NOT EXISTS "valueDate" date;
ALTER TABLE "searchSayFeatures" ADD COLUMN IF NOT EXISTS "valueDate" date;
ALTER TABLE "deliverableRequirementFeatures" ADD COLUMN IF NOT EXISTS "valueDate" date;
