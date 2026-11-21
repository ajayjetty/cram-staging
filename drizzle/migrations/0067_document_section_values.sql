-- WHAT A READER READ BACK FROM A COMPOSED DOCUMENT, TYPED (step 6, 10-19; the owner's rule 14). A document's "sections" is the
-- document as it renders (the page, the PDF), and stays as it is; every figure code read back out of it has its own typed home.
-- Run with: npx tsx scripts/db-migrate.ts --only 0067_document_section_values
--
-- Added:
--   "deliverables"."heldForOwner" boolean, "heldSaid" text, "gateHeldUntilShared" boolean, "releasedById" integer,
--     "releasedAt" timestamptz        the gate's hold (deliverables/publish.ts): held for his look for a confidential file and why,
--                                     a survey held by rule until he shares it, and who released it and when
--   "deliverableLegalFlags"           the gate's legal flags, one row each: phrase, kind, why, suggestion, severity
--   "deliverableClientPageRows" (+ "deliverableClientPageChecks")
--                                     a client page's places as it shows them (the listing by a real foreign key, every figure,
--                                     what went from a newer export, what the listing broker confirmed), each with its checks
--   "deliverableCarryItems"           what a negotiation history keeps to carry into the lease, for its deal and each company's
-- And, on the tables of 0063, 0064 and 0066: an owner statement's figures as computed ("deliverableStatements"), a flyer's
-- look, headline and blurb ("deliverableFlyers"), a client page's client, look, rents' unit and day ("deliverableClientPages"),
-- an activity report's note ("deliverableDetails").
-- WHY: the code now writes these with the sections and reads only these (docWork heldBecause, onlyUntilShared, oldOpenLink,
-- public.ts, deliverablesRead; tenancyReads, tenancyViews, deliverablesRouter; flyerWork, draftChanges; brokerCheck, answerOps,
-- clientReactions, clientPageWork, clientPageRefresh; listingReport; carryList).
-- NOT MOVED, said: the rest of "sections" is the document as it renders (its prose, its layout, its tables, a page's reactions
-- and its update lines, the confidential files a hold names), read only to render it and to index its words for search.
--
-- Additive only: new NULLABLE columns and new tables. Nothing is dropped, renamed, deleted or rewritten; "sections" keeps every
-- value (rule 5). Safe to run twice: every copy fills only what is still empty.
--
-- LEFTOVERS: the last statement lists every one of these values with no typed home and stops the release unless there are none.
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "heldForOwner" boolean;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "heldSaid" text;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "gateHeldUntilShared" boolean;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "releasedById" integer;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "releasedAt" timestamp with time zone;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableLegalFlags" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "match" text NOT NULL,
  "category" text NOT NULL,
  "why" text NOT NULL,
  "suggestion" text,
  "severity" varchar(8),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_legal_flags_place_uq" ON "deliverableLegalFlags" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableLegalFlags" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableLegalFlags_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableLegalFlags" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableLegalFlags" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableLegalFlags_tenant" ON "deliverableLegalFlags";
--> statement-breakpoint
CREATE POLICY "deliverableLegalFlags_tenant" ON "deliverableLegalFlags" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableClientPageRows" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "listingId" integer REFERENCES "listings"("id"),
  "address" text NOT NULL,
  "town" text,
  "state" text,
  "zip" text,
  "spaceUse" text,
  "sfMin" double precision,
  "sfMax" double precision,
  "rentMin" double precision,
  "rentMax" double precision,
  "leaseStructure" text,
  "availability" text,
  "leaseType" text,
  "leaseTerm" text,
  "sourceFile" text,
  "floor" text,
  "clearHeightFt" double precision,
  "dockDoors" double precision,
  "gradeDoors" text,
  "yearBuilt" double precision,
  "parking" double precision,
  "buildingSf" double precision,
  "leasingCompany" text,
  "contact" text,
  "contactPhone" text,
  "lat" double precision,
  "lon" double precision,
  "gone" text,
  "confirmedAt" text,
  "confirmedLine" text,
  "confirmedGone" boolean,
  "confirmedUnsaid" boolean,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_client_page_rows_place_uq" ON "deliverableClientPageRows" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableClientPageRows" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableClientPageRows_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableClientPageRows" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableClientPageRows" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableClientPageRows_tenant" ON "deliverableClientPageRows";
--> statement-breakpoint
CREATE POLICY "deliverableClientPageRows_tenant" ON "deliverableClientPageRows" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableClientPageChecks" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "pageRowId" integer NOT NULL REFERENCES "deliverableClientPageRows"("id"),
  "position" integer NOT NULL,
  "label" text NOT NULL,
  "value" text,
  "verdict" varchar(8),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_client_page_checks_place_uq" ON "deliverableClientPageChecks" ("pageRowId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableClientPageChecks" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableClientPageChecks_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableClientPageChecks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableClientPageChecks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableClientPageChecks_tenant" ON "deliverableClientPageChecks";
--> statement-breakpoint
CREATE POLICY "deliverableClientPageChecks_tenant" ON "deliverableClientPageChecks" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableCarryItems" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "dealId" integer NOT NULL REFERENCES "deals"("id"),
  "item" text NOT NULL,
  "source" varchar(8) NOT NULL,
  "notice" boolean,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_carry_items_place_uq" ON "deliverableCarryItems" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableCarryItems" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableCarryItems_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableCarryItems" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableCarryItems" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableCarryItems_tenant" ON "deliverableCarryItems";
--> statement-breakpoint
CREATE POLICY "deliverableCarryItems_tenant" ON "deliverableCarryItems" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- ── THE COPY ──
UPDATE "deliverables" d SET "heldForOwner" = (CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'needsOwner') = 'boolean' THEN ((d."sections"->'confidentiality')->'needsOwner' #>> '{}')::boolean END) WHERE d."heldForOwner" IS NULL AND (CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'needsOwner') = 'boolean' THEN ((d."sections"->'confidentiality')->'needsOwner' #>> '{}')::boolean END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "heldSaid" = (CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'said') = 'string' THEN (d."sections"->'confidentiality')->'said' #>> '{}' END) WHERE d."heldSaid" IS NULL AND (CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'said') = 'string' THEN (d."sections"->'confidentiality')->'said' #>> '{}' END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "gateHeldUntilShared" = (CASE WHEN jsonb_typeof(d."sections"->'heldUntilShared') = 'boolean' THEN (d."sections"->'heldUntilShared' #>> '{}')::boolean END) WHERE d."gateHeldUntilShared" IS NULL AND (CASE WHEN jsonb_typeof(d."sections"->'heldUntilShared') = 'boolean' THEN (d."sections"->'heldUntilShared' #>> '{}')::boolean END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "releasedById" = (CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'releasedBy') IN ('number', 'string') AND ((d."sections"->'confidentiality')->'releasedBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN ((d."sections"->'confidentiality')->'releasedBy' #>> '{}')::int END) WHERE d."releasedById" IS NULL AND (CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'releasedBy') IN ('number', 'string') AND ((d."sections"->'confidentiality')->'releasedBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN ((d."sections"->'confidentiality')->'releasedBy' #>> '{}')::int END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "releasedAt" = (CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'releasedAt') = 'string' AND ((d."sections"->'confidentiality')->'releasedAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN ((d."sections"->'confidentiality')->'releasedAt' #>> '{}')::timestamptz END) WHERE d."releasedAt" IS NULL AND (CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'releasedAt') = 'string' AND ((d."sections"->'confidentiality')->'releasedAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN ((d."sections"->'confidentiality')->'releasedAt' #>> '{}')::timestamptz END) IS NOT NULL;
--> statement-breakpoint
INSERT INTO "deliverableLegalFlags" ("businessId", "deliverableId", "position", "match", "category", "why", "suggestion", "severity")
SELECT d."businessId", d.id, (e.n - 1)::int, e.v->>'match', e.v->>'category', e.v->>'why', (CASE WHEN jsonb_typeof((e.v->'suggestion')) = 'string' THEN (e.v->'suggestion') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'severity')) = 'string' THEN (e.v->'severity') #>> '{}' END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."sections"->'legalFlags') = 'array' THEN d."sections"->'legalFlags' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v->'match') = 'string' AND jsonb_typeof(e.v->'category') = 'string' AND jsonb_typeof(e.v->'why') = 'string'
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
UPDATE "deliverableStatements" o SET "rentDue" = (CASE WHEN jsonb_typeof((d."sections"->'financials')->'rentDue') = 'number' THEN ((d."sections"->'financials')->'rentDue' #>> '{}')::double precision END), "rentCollected" = (CASE WHEN jsonb_typeof((d."sections"->'financials')->'rentCollected') = 'number' THEN ((d."sections"->'financials')->'rentCollected' #>> '{}')::double precision END), "arrears" = (CASE WHEN jsonb_typeof((d."sections"->'financials')->'arrears') = 'number' THEN ((d."sections"->'financials')->'arrears' #>> '{}')::double precision END), "collectionRatePct" = (CASE WHEN jsonb_typeof((d."sections"->'financials')->'collectionRatePct') = 'number' THEN ((d."sections"->'financials')->'collectionRatePct' #>> '{}')::double precision END), "otherIncomeTotal" = (CASE WHEN jsonb_typeof((d."sections"->'financials')->'otherIncome') = 'number' THEN ((d."sections"->'financials')->'otherIncome' #>> '{}')::double precision END), "grossIncome" = (CASE WHEN jsonb_typeof((d."sections"->'financials')->'grossIncome') = 'number' THEN ((d."sections"->'financials')->'grossIncome' #>> '{}')::double precision END), "expensesTotal" = (CASE WHEN jsonb_typeof((d."sections"->'financials')->'expenses') = 'number' THEN ((d."sections"->'financials')->'expenses' #>> '{}')::double precision END), "repairsCost" = (CASE WHEN jsonb_typeof((d."sections"->'financials')->'repairsCost') = 'number' THEN ((d."sections"->'financials')->'repairsCost' #>> '{}')::double precision END), "managementFee" = (CASE WHEN jsonb_typeof((d."sections"->'financials')->'managementFee') = 'number' THEN ((d."sections"->'financials')->'managementFee' #>> '{}')::double precision END), "totalOut" = (CASE WHEN jsonb_typeof((d."sections"->'financials')->'totalOut') = 'number' THEN ((d."sections"->'financials')->'totalOut' #>> '{}')::double precision END), "netToOwner" = (CASE WHEN jsonb_typeof((d."sections"->'financials')->'netToOwner') = 'number' THEN ((d."sections"->'financials')->'netToOwner' #>> '{}')::double precision END), "closingBalance" = (CASE WHEN jsonb_typeof((d."sections"->'financials')->'closingBalance') = 'number' THEN ((d."sections"->'financials')->'closingBalance' #>> '{}')::double precision END)
FROM "deliverables" d WHERE o."deliverableId" = d.id AND d."kind" IN ('property_report') AND jsonb_typeof((d."sections"->'financials')) = 'object'
  AND o."rentDue" IS NULL AND o."rentCollected" IS NULL AND o."arrears" IS NULL AND o."collectionRatePct" IS NULL AND o."otherIncomeTotal" IS NULL AND o."grossIncome" IS NULL AND o."expensesTotal" IS NULL AND o."repairsCost" IS NULL AND o."managementFee" IS NULL AND o."totalOut" IS NULL AND o."netToOwner" IS NULL AND o."closingBalance" IS NULL;
--> statement-breakpoint
UPDATE "deliverableFlyers" o SET "look" = coalesce(o."look", (CASE WHEN jsonb_typeof(d."sections"->'template') = 'string' THEN d."sections"->'template' #>> '{}' END)), "headline" = coalesce(o."headline", (CASE WHEN jsonb_typeof(d."sections"->'headline') = 'string' THEN d."sections"->'headline' #>> '{}' END)),
  "blurb" = coalesce(o."blurb", (CASE WHEN jsonb_typeof(d."sections"->'blurb') = 'string' THEN d."sections"->'blurb' #>> '{}' END))
FROM "deliverables" d WHERE o."deliverableId" = d.id AND d."kind" IN ('flyer');
--> statement-breakpoint
INSERT INTO "deliverableClientPages" ("businessId", "deliverableId")
SELECT d."businessId", d.id FROM "deliverables" d WHERE d."kind" IN ('client_page') AND jsonb_typeof(d."sections") = 'object'
ON CONFLICT ("deliverableId") DO NOTHING;
--> statement-breakpoint
UPDATE "deliverableClientPages" o SET "client" = coalesce(o."client", (CASE WHEN jsonb_typeof(d."sections"->'client') = 'string' THEN d."sections"->'client' #>> '{}' END)), "look" = coalesce(o."look", (CASE WHEN jsonb_typeof(d."sections"->'template') = 'string' THEN d."sections"->'template' #>> '{}' END)),
  "rentUnit" = coalesce(o."rentUnit", (CASE WHEN (d."sections"->>'rentUnit') IN ('month', 'year') THEN d."sections"->>'rentUnit' END)),
  "sourceAt" = coalesce(o."sourceAt", (CASE WHEN jsonb_typeof(d."sections"->'sourceAt') = 'string' AND (d."sections"->'sourceAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."sections"->'sourceAt' #>> '{}')::timestamptz END))
FROM "deliverables" d WHERE o."deliverableId" = d.id AND d."kind" IN ('client_page');
--> statement-breakpoint
INSERT INTO "deliverableClientPageRows" ("businessId", "deliverableId", "position", "address", "town", "state", "zip", "spaceUse", "sfMin", "sfMax", "rentMin", "rentMax", "leaseStructure", "availability", "leaseType", "leaseTerm", "sourceFile", "floor", "clearHeightFt", "dockDoors", "gradeDoors", "yearBuilt", "parking", "buildingSf", "leasingCompany", "contact", "contactPhone", "lat", "lon", "gone", "listingId",
  "confirmedAt", "confirmedLine", "confirmedGone", "confirmedUnsaid")
SELECT d."businessId", d.id, (e.n - 1)::int, (CASE WHEN jsonb_typeof((e.v->'address')) = 'string' THEN (e.v->'address') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'town')) = 'string' THEN (e.v->'town') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'state')) = 'string' THEN (e.v->'state') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'zip')) = 'string' THEN (e.v->'zip') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'spaceUse')) = 'string' THEN (e.v->'spaceUse') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'sfMin')) = 'number' THEN ((e.v->'sfMin') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'sfMax')) = 'number' THEN ((e.v->'sfMax') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'rentMin')) = 'number' THEN ((e.v->'rentMin') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'rentMax')) = 'number' THEN ((e.v->'rentMax') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'leaseStructure')) = 'string' THEN (e.v->'leaseStructure') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'availability')) = 'string' THEN (e.v->'availability') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'leaseType')) = 'string' THEN (e.v->'leaseType') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'leaseTerm')) = 'string' THEN (e.v->'leaseTerm') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'sourceFile')) = 'string' THEN (e.v->'sourceFile') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'floor')) = 'string' THEN (e.v->'floor') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'clearHeightFt')) = 'number' THEN ((e.v->'clearHeightFt') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'dockDoors')) = 'number' THEN ((e.v->'dockDoors') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'gradeDoors')) = 'string' THEN (e.v->'gradeDoors') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'yearBuilt')) = 'number' THEN ((e.v->'yearBuilt') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'parking')) = 'number' THEN ((e.v->'parking') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'buildingSf')) = 'number' THEN ((e.v->'buildingSf') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'leasingCompany')) = 'string' THEN (e.v->'leasingCompany') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'contact')) = 'string' THEN (e.v->'contact') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'contactPhone')) = 'string' THEN (e.v->'contactPhone') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'lat')) = 'number' THEN ((e.v->'lat') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'lon')) = 'number' THEN ((e.v->'lon') #>> '{}')::double precision END), (CASE WHEN jsonb_typeof((e.v->'gone')) = 'string' THEN (e.v->'gone') #>> '{}' END),
  (CASE WHEN EXISTS (SELECT 1 FROM "listings" x WHERE x.id = (CASE WHEN jsonb_typeof((e.v->'listingId')) IN ('number', 'string') AND ((e.v->'listingId') #>> '{}') ~ '^[0-9]{1,9}$' THEN ((e.v->'listingId') #>> '{}')::int END) AND x."businessId" = d."businessId") THEN (CASE WHEN jsonb_typeof((e.v->'listingId')) IN ('number', 'string') AND ((e.v->'listingId') #>> '{}') ~ '^[0-9]{1,9}$' THEN ((e.v->'listingId') #>> '{}')::int END) END),
  (CASE WHEN jsonb_typeof((e.v->'confirmed'->'at')) = 'string' THEN (e.v->'confirmed'->'at') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'confirmed'->'line')) = 'string' THEN (e.v->'confirmed'->'line') #>> '{}' END), (CASE WHEN jsonb_typeof((e.v->'confirmed'->'gone')) = 'boolean' THEN ((e.v->'confirmed'->'gone') #>> '{}')::boolean END), (CASE WHEN jsonb_typeof((e.v->'confirmed'->'unsaid')) = 'boolean' THEN ((e.v->'confirmed'->'unsaid') #>> '{}')::boolean END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."sections"->'properties') = 'array' THEN d."sections"->'properties' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE d."kind" IN ('client_page') AND jsonb_typeof(e.v->'address') = 'string'
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableClientPageChecks" ("businessId", "pageRowId", "position", "label", "value", "verdict")
SELECT d."businessId", r.id, (x.n - 1)::int, x.v->>'label', (CASE WHEN jsonb_typeof((x.v->'value')) = 'string' THEN (x.v->'value') #>> '{}' END), (CASE WHEN (x.v->>'verdict') IN ('meets', 'misses') THEN x.v->>'verdict' END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."sections"->'properties') = 'array' THEN d."sections"->'properties' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
JOIN "deliverableClientPageRows" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'checks') = 'array' THEN e.v->'checks' ELSE '[]'::jsonb END) WITH ORDINALITY x(v, n)
WHERE d."kind" IN ('client_page') AND jsonb_typeof(x.v->'label') = 'string'
ON CONFLICT ("pageRowId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableDetails" ("businessId", "deliverableId")
SELECT d."businessId", d.id FROM "deliverables" d WHERE d."kind" IN ('listing_report') AND (CASE WHEN jsonb_typeof(d."sections"->'note') = 'string' THEN d."sections"->'note' #>> '{}' END) IS NOT NULL
ON CONFLICT ("deliverableId") DO NOTHING;
--> statement-breakpoint
UPDATE "deliverableDetails" o SET "note" = (CASE WHEN jsonb_typeof(d."sections"->'note') = 'string' THEN d."sections"->'note' #>> '{}' END)
FROM "deliverables" d WHERE o."deliverableId" = d.id AND d."kind" IN ('listing_report') AND o."note" IS NULL AND (CASE WHEN jsonb_typeof(d."sections"->'note') = 'string' THEN d."sections"->'note' #>> '{}' END) IS NOT NULL;
--> statement-breakpoint
INSERT INTO "deliverableCarryItems" ("businessId", "deliverableId", "position", "dealId", "item", "source", "notice")
SELECT b."businessId", b.id, b.position, b.deal, b.v->>'item', b.v->>'from', (CASE WHEN (b.v->'notice') = 'true'::jsonb THEN true END)
FROM (SELECT a.*, (row_number() OVER (PARTITION BY a.id ORDER BY a.part, a.n) - 1)::int AS position FROM (SELECT d.id, d."businessId", d."dealId" AS deal, 0 AS part, e.n, e.v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."sections"->'carry') = 'array' THEN d."sections"->'carry' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n) WHERE d."kind" IN ('negotiation_history')
    UNION ALL
    SELECT d.id, d."businessId", (CASE WHEN jsonb_typeof((c.v->'dealId')) IN ('number', 'string') AND ((c.v->'dealId') #>> '{}') ~ '^[0-9]{1,9}$' THEN ((c.v->'dealId') #>> '{}')::int END) AS deal, c.n AS part, x.n, x.v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."sections"->'companies') = 'array' THEN d."sections"->'companies' ELSE '[]'::jsonb END) WITH ORDINALITY c(v, n)
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.v->'carry') = 'array' THEN c.v->'carry' ELSE '[]'::jsonb END) WITH ORDINALITY x(v, n) WHERE d."kind" IN ('negotiation_history')) a) b
WHERE b.deal IS NOT NULL AND EXISTS (SELECT 1 FROM "deals" x WHERE x.id = b.deal AND x."businessId" = b."businessId")
  AND jsonb_typeof(b.v->'item') = 'string' AND (b.v->>'from') IN ('records', 'notes', 'said')
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
-- ── THE LEFTOVERS ──
DO $$
DECLARE
  lo record;
  n integer := 0;
BEGIN
  FOR lo IN
    SELECT * FROM (SELECT d.id, 'sections.confidentiality.needsOwner'::text AS part, (d."sections"->'confidentiality')->'needsOwner' AS v FROM "deliverables" d WHERE ((d."sections"->'confidentiality')->'needsOwner' IS NOT NULL AND (d."sections"->'confidentiality')->'needsOwner' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'needsOwner') = 'boolean' THEN ((d."sections"->'confidentiality')->'needsOwner' #>> '{}')::boolean END) IS NULL OR d."heldForOwner" IS DISTINCT FROM (CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'needsOwner') = 'boolean' THEN ((d."sections"->'confidentiality')->'needsOwner' #>> '{}')::boolean END))) q0
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sections.confidentiality.said'::text AS part, (d."sections"->'confidentiality')->'said' AS v FROM "deliverables" d WHERE ((d."sections"->'confidentiality')->'said' IS NOT NULL AND (d."sections"->'confidentiality')->'said' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'said') = 'string' THEN (d."sections"->'confidentiality')->'said' #>> '{}' END) IS NULL OR d."heldSaid" IS DISTINCT FROM (CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'said') = 'string' THEN (d."sections"->'confidentiality')->'said' #>> '{}' END))) q1
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sections.heldUntilShared'::text AS part, d."sections"->'heldUntilShared' AS v FROM "deliverables" d WHERE (d."sections"->'heldUntilShared' IS NOT NULL AND d."sections"->'heldUntilShared' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."sections"->'heldUntilShared') = 'boolean' THEN (d."sections"->'heldUntilShared' #>> '{}')::boolean END) IS NULL OR d."gateHeldUntilShared" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."sections"->'heldUntilShared') = 'boolean' THEN (d."sections"->'heldUntilShared' #>> '{}')::boolean END))) q2
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sections.confidentiality.releasedBy'::text AS part, (d."sections"->'confidentiality')->'releasedBy' AS v FROM "deliverables" d WHERE ((d."sections"->'confidentiality')->'releasedBy' IS NOT NULL AND (d."sections"->'confidentiality')->'releasedBy' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'releasedBy') IN ('number', 'string') AND ((d."sections"->'confidentiality')->'releasedBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN ((d."sections"->'confidentiality')->'releasedBy' #>> '{}')::int END) IS NULL OR d."releasedById" IS DISTINCT FROM (CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'releasedBy') IN ('number', 'string') AND ((d."sections"->'confidentiality')->'releasedBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN ((d."sections"->'confidentiality')->'releasedBy' #>> '{}')::int END))) q3
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sections.confidentiality.releasedAt'::text AS part, (d."sections"->'confidentiality')->'releasedAt' AS v FROM "deliverables" d WHERE ((d."sections"->'confidentiality')->'releasedAt' IS NOT NULL AND (d."sections"->'confidentiality')->'releasedAt' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'releasedAt') = 'string' AND ((d."sections"->'confidentiality')->'releasedAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN ((d."sections"->'confidentiality')->'releasedAt' #>> '{}')::timestamptz END) IS NULL OR d."releasedAt" IS DISTINCT FROM (CASE WHEN jsonb_typeof((d."sections"->'confidentiality')->'releasedAt') = 'string' AND ((d."sections"->'confidentiality')->'releasedAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN ((d."sections"->'confidentiality')->'releasedAt' #>> '{}')::timestamptz END))) q4
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sections.legalFlags[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."sections"->'legalFlags') = 'array' THEN d."sections"->'legalFlags' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableLegalFlags" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE true AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'match' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."match" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'category' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."category" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'why' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."why" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'suggestion' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."suggestion" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'severity' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."severity" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE true END))) q5
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sections.financials.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableStatements" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof((d."sections"->'financials')) = 'object' THEN (d."sections"->'financials') ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('property_report') AND k.key IN ('rentDue', 'rentCollected', 'arrears', 'collectionRatePct', 'otherIncome', 'grossIncome', 'expenses', 'repairsCost', 'managementFee', 'totalOut', 'netToOwner', 'closingBalance') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'rentDue' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."rentDue" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'rentCollected' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."rentCollected" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'arrears' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."arrears" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'collectionRatePct' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."collectionRatePct" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'otherIncome' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."otherIncomeTotal" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'grossIncome' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."grossIncome" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'expenses' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."expensesTotal" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'repairsCost' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."repairsCost" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'managementFee' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."managementFee" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'totalOut' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."totalOut" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'netToOwner' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."netToOwner" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'closingBalance' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR o."closingBalance" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        ELSE false END)) q6
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sections.flyer.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableFlyers" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."sections") = 'object' THEN d."sections" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('flyer') AND k.key IN ('template', 'headline', 'blurb') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'template' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."look" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'headline' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."headline" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'blurb' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."blurb" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        ELSE false END)) q7
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sections.client_page.' || k.key AS part, k.value AS v FROM "deliverables" d
      LEFT JOIN "deliverableClientPages" o ON o."deliverableId" = d.id
      , jsonb_each(CASE WHEN jsonb_typeof(d."sections") = 'object' THEN d."sections" ELSE '{}'::jsonb END) k
      WHERE d."kind" IN ('client_page') AND k.key IN ('client', 'template', 'rentUnit', 'sourceAt') AND (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR CASE k.key
        WHEN 'client' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."client" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'template' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."look" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'rentUnit' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR o."rentUnit" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'sourceAt' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' AND (k.value #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (k.value #>> '{}')::timestamptz END) IS NULL OR o."sourceAt" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' AND (k.value #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (k.value #>> '{}')::timestamptz END))
        ELSE false END)) q8
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sections.properties[' || (e.n - 1) || '].' || coalesce(k.key, '(item)') AS part, coalesce(k.value, e.v) AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."sections"->'properties') = 'array' THEN d."sections"->'properties' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableClientPageRows" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      LEFT JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k ON true
      WHERE d."kind" IN ('client_page') AND (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (
        r.id IS NULL OR jsonb_typeof(e.v) <> 'object' OR ((k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND CASE k.key
        WHEN 'address' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."address" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'town' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."town" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'state' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."state" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'zip' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."zip" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'spaceUse' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."spaceUse" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'sfMin' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."sfMin" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'sfMax' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."sfMax" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'rentMin' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."rentMin" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'rentMax' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."rentMax" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'leaseStructure' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."leaseStructure" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'availability' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."availability" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'leaseType' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."leaseType" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'leaseTerm' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."leaseTerm" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'sourceFile' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."sourceFile" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'floor' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."floor" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'clearHeightFt' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."clearHeightFt" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'dockDoors' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."dockDoors" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'gradeDoors' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."gradeDoors" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'yearBuilt' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."yearBuilt" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'parking' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."parking" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'buildingSf' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."buildingSf" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'leasingCompany' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."leasingCompany" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'contact' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."contact" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'contactPhone' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."contactPhone" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'lat' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."lat" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'lon' THEN ((CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END) IS NULL OR r."lon" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'number' THEN (k.value #>> '{}')::double precision END))
        WHEN 'gone' THEN ((CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END) IS NULL OR r."gone" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) = 'string' THEN k.value #>> '{}' END))
        WHEN 'listingId' THEN ((CASE WHEN jsonb_typeof(k.value) IN ('number', 'string') AND (k.value #>> '{}') ~ '^[0-9]{1,9}$' THEN (k.value #>> '{}')::int END) IS NULL OR r."listingId" IS DISTINCT FROM (CASE WHEN jsonb_typeof(k.value) IN ('number', 'string') AND (k.value #>> '{}') ~ '^[0-9]{1,9}$' THEN (k.value #>> '{}')::int END))
        WHEN 'checks' THEN false
        WHEN 'confirmed' THEN false
        ELSE true END))) q9
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sections.properties[' || (e.n - 1) || '].confirmed' AS part, e.v->'confirmed' AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."sections"->'properties') = 'array' THEN d."sections"->'properties' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableClientPageRows" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      WHERE d."kind" IN ('client_page') AND (e.v->'confirmed' IS NOT NULL AND e.v->'confirmed' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (r.id IS NULL
        OR ((CASE WHEN jsonb_typeof(e.v->'confirmed'->'at') = 'string' THEN e.v->'confirmed'->'at' #>> '{}' END) IS NULL OR r."confirmedAt" IS DISTINCT FROM (CASE WHEN jsonb_typeof(e.v->'confirmed'->'at') = 'string' THEN e.v->'confirmed'->'at' #>> '{}' END)) OR ((CASE WHEN jsonb_typeof(e.v->'confirmed'->'line') = 'string' THEN e.v->'confirmed'->'line' #>> '{}' END) IS NULL OR r."confirmedLine" IS DISTINCT FROM (CASE WHEN jsonb_typeof(e.v->'confirmed'->'line') = 'string' THEN e.v->'confirmed'->'line' #>> '{}' END))
        OR (jsonb_typeof(e.v->'confirmed'->'gone') = 'boolean' AND r."confirmedGone" IS DISTINCT FROM (e.v->'confirmed'->>'gone')::boolean)
        OR (jsonb_typeof(e.v->'confirmed'->'unsaid') = 'boolean' AND r."confirmedUnsaid" IS DISTINCT FROM (e.v->'confirmed'->>'unsaid')::boolean)
        OR EXISTS (SELECT 1 FROM jsonb_object_keys(CASE WHEN jsonb_typeof(e.v->'confirmed') = 'object' THEN e.v->'confirmed' ELSE '{}'::jsonb END) ck WHERE ck NOT IN ('at', 'line', 'gone', 'unsaid')))) q10
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sections.properties[' || (e.n - 1) || '].checks[' || (x.n - 1) || ']' AS part, x.v AS v FROM "deliverables" d
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."sections"->'properties') = 'array' THEN d."sections"->'properties' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      LEFT JOIN "deliverableClientPageRows" r ON r."deliverableId" = d.id AND r."position" = (e.n - 1)::int
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'checks') = 'array' THEN e.v->'checks' ELSE '[]'::jsonb END) WITH ORDINALITY x(v, n)
      LEFT JOIN "deliverableClientPageChecks" c ON c."pageRowId" = r.id AND c."position" = (x.n - 1)::int
      WHERE d."kind" IN ('client_page') AND (x.v IS NOT NULL AND x.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (c.id IS NULL OR c."label" IS DISTINCT FROM x.v->>'label'
        OR ((x.v->'value' IS NOT NULL AND x.v->'value' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(x.v->'value') = 'string' THEN x.v->'value' #>> '{}' END) IS NULL OR c."value" IS DISTINCT FROM (CASE WHEN jsonb_typeof(x.v->'value') = 'string' THEN x.v->'value' #>> '{}' END))) OR ((x.v->'verdict' IS NOT NULL AND x.v->'verdict' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(x.v->'verdict') = 'string' THEN x.v->'verdict' #>> '{}' END) IS NULL OR c."verdict" IS DISTINCT FROM (CASE WHEN jsonb_typeof(x.v->'verdict') = 'string' THEN x.v->'verdict' #>> '{}' END)))
        OR EXISTS (SELECT 1 FROM jsonb_object_keys(CASE WHEN jsonb_typeof(x.v) = 'object' THEN x.v ELSE '{}'::jsonb END) xk WHERE xk NOT IN ('label', 'value', 'verdict')))) q11
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sections.note'::text AS part, d."sections"->'note' AS v FROM "deliverables" d LEFT JOIN "deliverableDetails" o ON o."deliverableId" = d.id
      WHERE d."kind" IN ('listing_report') AND (d."sections"->'note' IS NOT NULL AND d."sections"->'note' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND (o.id IS NULL OR ((CASE WHEN jsonb_typeof(d."sections"->'note') = 'string' THEN d."sections"->'note' #>> '{}' END) IS NULL OR o."note" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."sections"->'note') = 'string' THEN d."sections"->'note' #>> '{}' END)))) q12
    UNION ALL
    SELECT * FROM (SELECT b.id, 'sections.carry[' || b.part || ':' || (b.n - 1) || ']' AS part, b.v FROM (SELECT a.*, (row_number() OVER (PARTITION BY a.id ORDER BY a.part, a.n) - 1)::int AS position
      FROM (SELECT d.id, d."businessId", d."dealId" AS deal, 0 AS part, e.n, e.v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."sections"->'carry') = 'array' THEN d."sections"->'carry' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n) WHERE d."kind" IN ('negotiation_history')
    UNION ALL
    SELECT d.id, d."businessId", (CASE WHEN jsonb_typeof((c.v->'dealId')) IN ('number', 'string') AND ((c.v->'dealId') #>> '{}') ~ '^[0-9]{1,9}$' THEN ((c.v->'dealId') #>> '{}')::int END) AS deal, c.n AS part, x.n, x.v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."sections"->'companies') = 'array' THEN d."sections"->'companies' ELSE '[]'::jsonb END) WITH ORDINALITY c(v, n)
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.v->'carry') = 'array' THEN c.v->'carry' ELSE '[]'::jsonb END) WITH ORDINALITY x(v, n) WHERE d."kind" IN ('negotiation_history')) a) b
      WHERE (b.v IS NOT NULL AND b.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND NOT EXISTS (SELECT 1 FROM "deliverableCarryItems" c WHERE c."deliverableId" = b.id AND c."position" = b.position AND c."dealId" = b.deal
        AND c."item" = b.v->>'item' AND c."source" = b.v->>'from' AND c."notice" IS NOT DISTINCT FROM (CASE WHEN (b.v->'notice') = 'true'::jsonb THEN true END)
        AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys(CASE WHEN jsonb_typeof(b.v) = 'object' THEN b.v ELSE '{}'::jsonb END) bk WHERE bk NOT IN ('item', 'from', 'notice')))) q13
  LOOP
    RAISE NOTICE 'leftover deliverables #%: % = %', lo.id, lo.part, left(lo.v::text, 400);
    n := n + 1;
  END LOOP;
  RAISE NOTICE '0067_document_section_values: % leftover', n;
  IF n > 0 THEN
    RAISE EXCEPTION '0067_document_section_values: % value(s) could not be typed (listed above); nothing was applied', n;
  END IF;
END $$;
