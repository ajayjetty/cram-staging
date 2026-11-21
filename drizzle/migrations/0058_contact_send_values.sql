-- A CONTACT'S TIES AND TAGS, AN AUDIENCE'S RULES, A NOTE'S LINKS, A CAMPAIGN'S RECIPIENTS, AN APPOINTMENT'S REMINDERS, AN AD
-- PLAN'S AUDIENCE AND ADS, AND A HELD MESSAGE'S DRAFT, TYPED (step 6, 10-19; the owner's rule 14: values are typed columns).
-- Run with: npx tsx scripts/db-migrate.ts --only 0058_contact_send_values
--
-- Added:
--   "customers"."tagList" text[]                                   his labels for a contact (was the JSON list "tags")
--   "contactTies"                                                  a contact's ties, one row each (was "customers"."entities")
--   "customerSegments"."personas" text[], "tags" text[], "minVisits", "visitedWithinDays", "notVisitedForDays" integer,
--     "lapsed", "neverVisited" boolean, "customerIds" integer[]   an audience's rules (was the JSON object "criteria")
--   "noteLinks"                                                    a note's ties to a deal, search, tenant or building, one row each,
--                                                                  exactly one by a real foreign key (was "notes"."links")
--   "campaignRecipients"                                           the contacts a campaign went to (was "sentToContactIds")
--   "appointments"."rungsSent" text[], "toldStartsAt" timestamptz, "toldChanges" integer
--                                                                  the reminder ladder (was the JSON list "reminderRungs", with the
--                                                                  last time told kept in it as "told:<time>|<n>")
--   "adStrategies"."platformKeys" text[], "audienceRadiusMiles" double precision, "audienceAgeBrackets" text[],
--     "audienceGender" varchar(8), "audienceInterests" text[], "audienceKeywords" text[], "audienceNote" text
--                                                                  where a plan runs and who it reaches (was "platforms", "audience")
--   "adCreatives"                                                  a plan's ads, one row each (was "creatives")
--   "heldSends"."title", "description", "body", "subject", "replyTo", "attachmentUrl", "attachmentFilename",
--     "attachedDealId", "attachedDocumentId", "shareDocumentId", "shareBy", "afterClose", "ownWords", "restsDealId",
--     "restsStamp", "restsWinnerId", "takenVacancyId", "takenProspectId", "appointmentId", "appointmentStartsAt",
--     "appointmentWhich"                                           a held message's draft as written (was the JSON "draft")
--   "heldSendRecipients"                                           the people a held message is for (was "draft"->'recipients')
-- Each child table: its business, its parent by a real foreign key, its place ("position", unique per parent), its typed
-- parts, a removal mark where items can be taken off, when it was made; the tenant wall as every account's table has it
-- (0041 "heldSends").
--
-- WHY: the code now writes and reads only these (contacts.ts and contactEntities.ts, audiences.ts, noteLinks.ts,
-- campaignSend.ts, goalActions/noShow.ts, db.ts createAdStrategy and its readers, heldSendDoors.ts and heldSendStore.ts).
--
-- Additive only: new NULLABLE columns and new tables. Nothing is dropped, renamed, deleted or rewritten; no existing value
-- changes, and every old JSON column keeps what it has. Two old columns that were NOT NULL may now be empty, because new
-- rows keep their values in the typed columns instead ("customerSegments"."criteria", "heldSends"."draft"): their type
-- and every value on file stay as they are. Safe to run twice: every copy fills only what is still empty.
--
-- WHAT IS COPIED, typed by SQL type tests (words as words, a whole number only where it is one, a choice only from its
-- list, a moment only where it is a date and time), and a tie to another record only where that record is the same
-- account's (a real foreign key): each value where it lands is listed above.
--
-- LEFTOVERS: the last statement lists every value of these JSON columns that has no typed home after the copy (an item
-- with no row, a part with no column, a key the product does not know, a figure that was words) and stops the release
-- (nothing applied) unless there are none.
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "tagList" text[];
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "contactTies" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "customerId" integer NOT NULL REFERENCES "customers"("id"),
  "position" integer NOT NULL,
  "tiedContactId" integer NOT NULL REFERENCES "customers"("id"),
  "role" varchar(80),
  "ofCompany" boolean DEFAULT false NOT NULL,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "contact_ties_place_uq" ON "contactTies" ("customerId", "position");
--> statement-breakpoint
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "personas" text[];
--> statement-breakpoint
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "tags" text[];
--> statement-breakpoint
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "minVisits" integer;
--> statement-breakpoint
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "visitedWithinDays" integer;
--> statement-breakpoint
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "notVisitedForDays" integer;
--> statement-breakpoint
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "lapsed" boolean;
--> statement-breakpoint
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "neverVisited" boolean;
--> statement-breakpoint
ALTER TABLE "customerSegments" ADD COLUMN IF NOT EXISTS "customerIds" integer[];
--> statement-breakpoint
-- The old rules may now be empty: every new audience keeps its rules in the columns above (no type or value changes).
ALTER TABLE "customerSegments" ALTER COLUMN "criteria" DROP NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "noteLinks" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "noteId" integer NOT NULL REFERENCES "notes"("id"),
  "position" integer NOT NULL,
  "dealId" integer REFERENCES "deals"("id"),
  "searchId" integer REFERENCES "searches"("id"),
  "tenancyId" integer REFERENCES "tenancies"("id"),
  "propertyId" integer REFERENCES "properties"("id"),
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "note_links_one_record" CHECK (num_nonnulls("dealId", "searchId", "tenancyId", "propertyId") = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "note_links_place_uq" ON "noteLinks" ("noteId", "position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "note_links_deal_idx" ON "noteLinks" ("businessId", "dealId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "note_links_search_idx" ON "noteLinks" ("businessId", "searchId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "note_links_tenancy_idx" ON "noteLinks" ("businessId", "tenancyId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "note_links_property_idx" ON "noteLinks" ("businessId", "propertyId");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "campaignRecipients" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "campaignId" integer NOT NULL REFERENCES "campaigns"("id"),
  "position" integer NOT NULL,
  "customerId" integer NOT NULL REFERENCES "customers"("id"),
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "campaign_recipients_place_uq" ON "campaignRecipients" ("campaignId", "position");
--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "rungsSent" text[];
--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "toldStartsAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "appointments" ADD COLUMN IF NOT EXISTS "toldChanges" integer;
--> statement-breakpoint
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "platformKeys" text[];
--> statement-breakpoint
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "audienceRadiusMiles" double precision;
--> statement-breakpoint
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "audienceAgeBrackets" text[];
--> statement-breakpoint
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "audienceGender" varchar(8);
--> statement-breakpoint
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "audienceInterests" text[];
--> statement-breakpoint
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "audienceKeywords" text[];
--> statement-breakpoint
ALTER TABLE "adStrategies" ADD COLUMN IF NOT EXISTS "audienceNote" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "adCreatives" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "adStrategyId" integer NOT NULL REFERENCES "adStrategies"("id"),
  "position" integer NOT NULL,
  "platform" varchar(32),
  "headline" text,
  "primaryText" text,
  "description" text,
  "imageUrl" text,
  "videoUrl" text,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ad_creatives_place_uq" ON "adCreatives" ("adStrategyId", "position");
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "title" text;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "description" text;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "body" text;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "subject" text;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "replyTo" varchar(320);
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "attachmentUrl" text;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "attachmentFilename" text;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "attachedDealId" integer;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "attachedDocumentId" integer;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "shareDocumentId" integer;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "shareBy" integer;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "afterClose" boolean;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "ownWords" boolean;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "restsDealId" integer;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "restsStamp" text;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "restsWinnerId" integer;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "takenVacancyId" integer;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "takenProspectId" integer;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "appointmentId" integer;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "appointmentStartsAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "heldSends" ADD COLUMN IF NOT EXISTS "appointmentWhich" varchar(16);
--> statement-breakpoint
-- The old draft may now be empty: every new held message keeps its draft in the columns above (no type or value changes).
ALTER TABLE "heldSends" ALTER COLUMN "draft" DROP NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "heldSendRecipients" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "heldSendId" integer NOT NULL REFERENCES "heldSends"("id"),
  "position" integer NOT NULL,
  "contactId" integer REFERENCES "customers"("id"),
  "name" text NOT NULL,
  "email" text NOT NULL,
  "phone" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "held_send_recipients_place_uq" ON "heldSendRecipients" ("heldSendId", "position");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5). The tenant wall: only the account's own rows.
GRANT SELECT, INSERT, UPDATE ON "contactTies", "noteLinks", "campaignRecipients", "adCreatives", "heldSendRecipients" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "contactTies_id_seq", "noteLinks_id_seq", "campaignRecipients_id_seq", "adCreatives_id_seq", "heldSendRecipients_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "contactTies" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "contactTies" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "contactTies_tenant" ON "contactTies";
--> statement-breakpoint
CREATE POLICY "contactTies_tenant" ON "contactTies" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "noteLinks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "noteLinks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "noteLinks_tenant" ON "noteLinks";
--> statement-breakpoint
CREATE POLICY "noteLinks_tenant" ON "noteLinks" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "campaignRecipients" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "campaignRecipients" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "campaignRecipients_tenant" ON "campaignRecipients";
--> statement-breakpoint
CREATE POLICY "campaignRecipients_tenant" ON "campaignRecipients" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "adCreatives" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "adCreatives" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "adCreatives_tenant" ON "adCreatives";
--> statement-breakpoint
CREATE POLICY "adCreatives_tenant" ON "adCreatives" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "heldSendRecipients" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "heldSendRecipients" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "heldSendRecipients_tenant" ON "heldSendRecipients";
--> statement-breakpoint
CREATE POLICY "heldSendRecipients_tenant" ON "heldSendRecipients" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- ── THE COPY ──
UPDATE "customers" SET "tagList" = CASE WHEN jsonb_typeof("tags") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("tags") z WHERE jsonb_typeof(z) <> 'string') THEN ARRAY(SELECT t FROM jsonb_array_elements_text("tags") WITH ORDINALITY y(t, k) WHERE btrim(t) <> '' ORDER BY k) END
WHERE "tagList" IS NULL AND jsonb_typeof("tags") = 'array' AND jsonb_array_length("tags") > 0
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("tags") e WHERE jsonb_typeof(e) <> 'string');
--> statement-breakpoint
INSERT INTO "contactTies" ("businessId", "customerId", "position", "tiedContactId", "role", "ofCompany")
SELECT c."businessId", c."id", (e.n - 1)::int, CASE WHEN jsonb_typeof(e.v->'contactId') = 'number' AND (e.v->'contactId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'contactId' #>> '{}')::numeric <= 2147483647 AND (e.v->'contactId' #>> '{}')::numeric > 0 THEN (e.v->'contactId' #>> '{}')::int END, CASE WHEN jsonb_typeof(e.v->'role') = 'string' AND btrim(e.v->'role' #>> '{}') <> '' THEN e.v->'role' #>> '{}' END, coalesce(e.v->'of' = 'true'::jsonb, false)
FROM "customers" c, jsonb_array_elements(CASE WHEN jsonb_typeof(c."entities") = 'array' THEN c."entities" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE CASE WHEN jsonb_typeof(e.v->'contactId') = 'number' AND (e.v->'contactId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'contactId' #>> '{}')::numeric <= 2147483647 AND (e.v->'contactId' #>> '{}')::numeric > 0 THEN (e.v->'contactId' #>> '{}')::int END IS NOT NULL
  AND coalesce(jsonb_typeof(e.v->'role'), 'null') IN ('string', 'null') AND (e.v->'of' IS NULL OR e.v->'of' IN ('true'::jsonb, 'false'::jsonb, 'null'::jsonb))
  AND EXISTS (SELECT 1 FROM "customers" o WHERE o."id" = CASE WHEN jsonb_typeof(e.v->'contactId') = 'number' AND (e.v->'contactId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'contactId' #>> '{}')::numeric <= 2147483647 AND (e.v->'contactId' #>> '{}')::numeric > 0 THEN (e.v->'contactId' #>> '{}')::int END AND o."businessId" = c."businessId")
ON CONFLICT ("customerId", "position") DO NOTHING;
--> statement-breakpoint
UPDATE "customerSegments" SET "personas" = CASE WHEN jsonb_typeof("criteria"->'personas') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("criteria"->'personas') z WHERE jsonb_typeof(z) <> 'string') THEN ARRAY(SELECT t FROM jsonb_array_elements_text("criteria"->'personas') WITH ORDINALITY y(t, k) WHERE btrim(t) <> '' ORDER BY k) END
WHERE "personas" IS NULL AND jsonb_typeof("criteria") = 'object' AND "criteria"->'personas' IS NOT NULL;
--> statement-breakpoint
UPDATE "customerSegments" SET "tags" = CASE WHEN jsonb_typeof("criteria"->'tags') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("criteria"->'tags') z WHERE jsonb_typeof(z) <> 'string') THEN ARRAY(SELECT t FROM jsonb_array_elements_text("criteria"->'tags') WITH ORDINALITY y(t, k) WHERE btrim(t) <> '' ORDER BY k) END
WHERE "tags" IS NULL AND jsonb_typeof("criteria") = 'object' AND "criteria"->'tags' IS NOT NULL;
--> statement-breakpoint
UPDATE "customerSegments" SET "minVisits" = CASE WHEN jsonb_typeof("criteria"->'minVisits') = 'number' AND ("criteria"->'minVisits' #>> '{}') ~ '^[0-9]+$' AND ("criteria"->'minVisits' #>> '{}')::numeric <= 2147483647 THEN ("criteria"->'minVisits' #>> '{}')::int END
WHERE "minVisits" IS NULL AND jsonb_typeof("criteria") = 'object' AND "criteria"->'minVisits' IS NOT NULL;
--> statement-breakpoint
UPDATE "customerSegments" SET "visitedWithinDays" = CASE WHEN jsonb_typeof("criteria"->'visitedWithinDays') = 'number' AND ("criteria"->'visitedWithinDays' #>> '{}') ~ '^[0-9]+$' AND ("criteria"->'visitedWithinDays' #>> '{}')::numeric <= 2147483647 AND ("criteria"->'visitedWithinDays' #>> '{}')::numeric > 0 THEN ("criteria"->'visitedWithinDays' #>> '{}')::int END
WHERE "visitedWithinDays" IS NULL AND jsonb_typeof("criteria") = 'object' AND "criteria"->'visitedWithinDays' IS NOT NULL;
--> statement-breakpoint
UPDATE "customerSegments" SET "notVisitedForDays" = CASE WHEN jsonb_typeof("criteria"->'notVisitedForDays') = 'number' AND ("criteria"->'notVisitedForDays' #>> '{}') ~ '^[0-9]+$' AND ("criteria"->'notVisitedForDays' #>> '{}')::numeric <= 2147483647 AND ("criteria"->'notVisitedForDays' #>> '{}')::numeric > 0 THEN ("criteria"->'notVisitedForDays' #>> '{}')::int END
WHERE "notVisitedForDays" IS NULL AND jsonb_typeof("criteria") = 'object' AND "criteria"->'notVisitedForDays' IS NOT NULL;
--> statement-breakpoint
UPDATE "customerSegments" SET "lapsed" = CASE WHEN jsonb_typeof("criteria"->'lapsed') = 'boolean' THEN ("criteria"->'lapsed' #>> '{}')::boolean END
WHERE "lapsed" IS NULL AND jsonb_typeof("criteria") = 'object' AND "criteria"->'lapsed' IS NOT NULL;
--> statement-breakpoint
UPDATE "customerSegments" SET "neverVisited" = CASE WHEN jsonb_typeof("criteria"->'neverVisited') = 'boolean' THEN ("criteria"->'neverVisited' #>> '{}')::boolean END
WHERE "neverVisited" IS NULL AND jsonb_typeof("criteria") = 'object' AND "criteria"->'neverVisited' IS NOT NULL;
--> statement-breakpoint
UPDATE "customerSegments" SET "customerIds" = CASE WHEN jsonb_typeof("criteria"->'customerIds') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("criteria"->'customerIds') z WHERE jsonb_typeof(z) <> 'number' OR (z #>> '{}') !~ '^[0-9]+$' OR (z #>> '{}')::numeric > 2147483647 OR (z #>> '{}')::numeric = 0) THEN ARRAY(SELECT (t)::int FROM jsonb_array_elements_text("criteria"->'customerIds') WITH ORDINALITY y(t, k) ORDER BY k) END
WHERE "customerIds" IS NULL AND jsonb_typeof("criteria") = 'object' AND "criteria"->'customerIds' IS NOT NULL;
--> statement-breakpoint
INSERT INTO "noteLinks" ("businessId", "noteId", "position", "dealId")
SELECT n."businessId", n."id", (e.n - 1)::int, CASE WHEN jsonb_typeof(e.v->'dealId') = 'number' AND (e.v->'dealId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'dealId' #>> '{}')::numeric <= 2147483647 AND (e.v->'dealId' #>> '{}')::numeric > 0 THEN (e.v->'dealId' #>> '{}')::int END
FROM "notes" n, jsonb_array_elements(CASE WHEN jsonb_typeof(n."links") = 'array' THEN n."links" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'object' AND (SELECT count(*) FROM jsonb_object_keys(e.v)) = 1 AND CASE WHEN jsonb_typeof(e.v->'dealId') = 'number' AND (e.v->'dealId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'dealId' #>> '{}')::numeric <= 2147483647 AND (e.v->'dealId' #>> '{}')::numeric > 0 THEN (e.v->'dealId' #>> '{}')::int END IS NOT NULL
  AND EXISTS (SELECT 1 FROM "deals" t WHERE t."id" = CASE WHEN jsonb_typeof(e.v->'dealId') = 'number' AND (e.v->'dealId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'dealId' #>> '{}')::numeric <= 2147483647 AND (e.v->'dealId' #>> '{}')::numeric > 0 THEN (e.v->'dealId' #>> '{}')::int END AND t."businessId" = n."businessId")
ON CONFLICT ("noteId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "noteLinks" ("businessId", "noteId", "position", "searchId")
SELECT n."businessId", n."id", (e.n - 1)::int, CASE WHEN jsonb_typeof(e.v->'searchId') = 'number' AND (e.v->'searchId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'searchId' #>> '{}')::numeric <= 2147483647 AND (e.v->'searchId' #>> '{}')::numeric > 0 THEN (e.v->'searchId' #>> '{}')::int END
FROM "notes" n, jsonb_array_elements(CASE WHEN jsonb_typeof(n."links") = 'array' THEN n."links" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'object' AND (SELECT count(*) FROM jsonb_object_keys(e.v)) = 1 AND CASE WHEN jsonb_typeof(e.v->'searchId') = 'number' AND (e.v->'searchId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'searchId' #>> '{}')::numeric <= 2147483647 AND (e.v->'searchId' #>> '{}')::numeric > 0 THEN (e.v->'searchId' #>> '{}')::int END IS NOT NULL
  AND EXISTS (SELECT 1 FROM "searches" t WHERE t."id" = CASE WHEN jsonb_typeof(e.v->'searchId') = 'number' AND (e.v->'searchId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'searchId' #>> '{}')::numeric <= 2147483647 AND (e.v->'searchId' #>> '{}')::numeric > 0 THEN (e.v->'searchId' #>> '{}')::int END AND t."businessId" = n."businessId")
ON CONFLICT ("noteId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "noteLinks" ("businessId", "noteId", "position", "tenancyId")
SELECT n."businessId", n."id", (e.n - 1)::int, CASE WHEN jsonb_typeof(e.v->'tenancyId') = 'number' AND (e.v->'tenancyId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'tenancyId' #>> '{}')::numeric <= 2147483647 AND (e.v->'tenancyId' #>> '{}')::numeric > 0 THEN (e.v->'tenancyId' #>> '{}')::int END
FROM "notes" n, jsonb_array_elements(CASE WHEN jsonb_typeof(n."links") = 'array' THEN n."links" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'object' AND (SELECT count(*) FROM jsonb_object_keys(e.v)) = 1 AND CASE WHEN jsonb_typeof(e.v->'tenancyId') = 'number' AND (e.v->'tenancyId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'tenancyId' #>> '{}')::numeric <= 2147483647 AND (e.v->'tenancyId' #>> '{}')::numeric > 0 THEN (e.v->'tenancyId' #>> '{}')::int END IS NOT NULL
  AND EXISTS (SELECT 1 FROM "tenancies" t WHERE t."id" = CASE WHEN jsonb_typeof(e.v->'tenancyId') = 'number' AND (e.v->'tenancyId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'tenancyId' #>> '{}')::numeric <= 2147483647 AND (e.v->'tenancyId' #>> '{}')::numeric > 0 THEN (e.v->'tenancyId' #>> '{}')::int END AND t."businessId" = n."businessId")
ON CONFLICT ("noteId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "noteLinks" ("businessId", "noteId", "position", "propertyId")
SELECT n."businessId", n."id", (e.n - 1)::int, CASE WHEN jsonb_typeof(e.v->'propertyId') = 'number' AND (e.v->'propertyId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'propertyId' #>> '{}')::numeric <= 2147483647 AND (e.v->'propertyId' #>> '{}')::numeric > 0 THEN (e.v->'propertyId' #>> '{}')::int END
FROM "notes" n, jsonb_array_elements(CASE WHEN jsonb_typeof(n."links") = 'array' THEN n."links" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'object' AND (SELECT count(*) FROM jsonb_object_keys(e.v)) = 1 AND CASE WHEN jsonb_typeof(e.v->'propertyId') = 'number' AND (e.v->'propertyId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'propertyId' #>> '{}')::numeric <= 2147483647 AND (e.v->'propertyId' #>> '{}')::numeric > 0 THEN (e.v->'propertyId' #>> '{}')::int END IS NOT NULL
  AND EXISTS (SELECT 1 FROM "properties" t WHERE t."id" = CASE WHEN jsonb_typeof(e.v->'propertyId') = 'number' AND (e.v->'propertyId' #>> '{}') ~ '^[0-9]+$' AND (e.v->'propertyId' #>> '{}')::numeric <= 2147483647 AND (e.v->'propertyId' #>> '{}')::numeric > 0 THEN (e.v->'propertyId' #>> '{}')::int END AND t."businessId" = n."businessId")
ON CONFLICT ("noteId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "campaignRecipients" ("businessId", "campaignId", "position", "customerId")
SELECT c."businessId", c."id", (e.n - 1)::int, CASE WHEN jsonb_typeof(e.v) = 'number' AND (e.v #>> '{}') ~ '^[0-9]+$' AND (e.v #>> '{}')::numeric <= 2147483647 AND (e.v #>> '{}')::numeric > 0 THEN (e.v #>> '{}')::int END
FROM "campaigns" c, jsonb_array_elements(CASE WHEN jsonb_typeof(c."sentToContactIds") = 'array' THEN c."sentToContactIds" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE CASE WHEN jsonb_typeof(e.v) = 'number' AND (e.v #>> '{}') ~ '^[0-9]+$' AND (e.v #>> '{}')::numeric <= 2147483647 AND (e.v #>> '{}')::numeric > 0 THEN (e.v #>> '{}')::int END IS NOT NULL AND EXISTS (SELECT 1 FROM "customers" o WHERE o."id" = CASE WHEN jsonb_typeof(e.v) = 'number' AND (e.v #>> '{}') ~ '^[0-9]+$' AND (e.v #>> '{}')::numeric <= 2147483647 AND (e.v #>> '{}')::numeric > 0 THEN (e.v #>> '{}')::int END AND o."businessId" = c."businessId")
ON CONFLICT ("campaignId", "position") DO NOTHING;
--> statement-breakpoint
UPDATE "appointments" SET "rungsSent" = ARRAY(
    SELECT r FROM unnest(ARRAY['72h', '24h', '2h']) WITH ORDINALITY u(r, k)
    WHERE EXISTS (SELECT 1 FROM jsonb_array_elements_text("reminderRungs") w(x) WHERE w.x = u.r) ORDER BY k)
WHERE "rungsSent" IS NULL AND jsonb_typeof("reminderRungs") = 'array'
  AND EXISTS (SELECT 1 FROM jsonb_array_elements("reminderRungs") w(x) WHERE w.x IN ('"72h"'::jsonb, '"24h"'::jsonb, '"2h"'::jsonb));
--> statement-breakpoint
UPDATE "appointments" a SET "toldStartsAt" = (substring(t.x from '^told:([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2}))\|([0-9]+)$'))::timestamptz,
  "toldChanges" = (regexp_match(t.x, '^told:([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2}))\|([0-9]+)$'))[5]::int
FROM (SELECT ap."id", min(y.x) AS x FROM "appointments" ap, jsonb_array_elements_text(CASE WHEN jsonb_typeof(ap."reminderRungs") = 'array' THEN ap."reminderRungs" ELSE '[]'::jsonb END) y(x)
      WHERE y.x ~ '^told:([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2}))\|([0-9]+)$' GROUP BY ap."id" HAVING count(*) = 1) t
WHERE a."id" = t."id" AND a."toldStartsAt" IS NULL AND a."toldChanges" IS NULL;
--> statement-breakpoint
UPDATE "adStrategies" SET "platformKeys" = CASE WHEN jsonb_typeof("platforms") = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("platforms") z WHERE jsonb_typeof(z) <> 'string') THEN ARRAY(SELECT t FROM jsonb_array_elements_text("platforms") WITH ORDINALITY y(t, k) WHERE btrim(t) <> '' ORDER BY k) END
WHERE "platformKeys" IS NULL AND jsonb_typeof("platforms") = 'array' AND jsonb_array_length("platforms") > 0;
--> statement-breakpoint
UPDATE "adStrategies" SET "audienceRadiusMiles" = CASE WHEN jsonb_typeof("audience"->'radiusMiles') = 'number' THEN ("audience"->'radiusMiles' #>> '{}')::float8 END
WHERE "audienceRadiusMiles" IS NULL AND jsonb_typeof("audience") = 'object' AND "audience"->'radiusMiles' IS NOT NULL;
--> statement-breakpoint
UPDATE "adStrategies" SET "audienceAgeBrackets" = CASE WHEN jsonb_typeof("audience"->'ageBrackets') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("audience"->'ageBrackets') z WHERE jsonb_typeof(z) <> 'string') THEN ARRAY(SELECT t FROM jsonb_array_elements_text("audience"->'ageBrackets') WITH ORDINALITY y(t, k) WHERE btrim(t) <> '' ORDER BY k) END
WHERE "audienceAgeBrackets" IS NULL AND jsonb_typeof("audience") = 'object' AND "audience"->'ageBrackets' IS NOT NULL;
--> statement-breakpoint
UPDATE "adStrategies" SET "audienceGender" = CASE WHEN jsonb_typeof("audience"->'gender') = 'string' AND btrim("audience"->'gender' #>> '{}') <> '' THEN "audience"->'gender' #>> '{}' END
WHERE "audienceGender" IS NULL AND jsonb_typeof("audience") = 'object' AND "audience"->'gender' IS NOT NULL;
--> statement-breakpoint
UPDATE "adStrategies" SET "audienceInterests" = CASE WHEN jsonb_typeof("audience"->'interests') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("audience"->'interests') z WHERE jsonb_typeof(z) <> 'string') THEN ARRAY(SELECT t FROM jsonb_array_elements_text("audience"->'interests') WITH ORDINALITY y(t, k) WHERE btrim(t) <> '' ORDER BY k) END
WHERE "audienceInterests" IS NULL AND jsonb_typeof("audience") = 'object' AND "audience"->'interests' IS NOT NULL;
--> statement-breakpoint
UPDATE "adStrategies" SET "audienceKeywords" = CASE WHEN jsonb_typeof("audience"->'keywords') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("audience"->'keywords') z WHERE jsonb_typeof(z) <> 'string') THEN ARRAY(SELECT t FROM jsonb_array_elements_text("audience"->'keywords') WITH ORDINALITY y(t, k) WHERE btrim(t) <> '' ORDER BY k) END
WHERE "audienceKeywords" IS NULL AND jsonb_typeof("audience") = 'object' AND "audience"->'keywords' IS NOT NULL;
--> statement-breakpoint
UPDATE "adStrategies" SET "audienceNote" = CASE WHEN jsonb_typeof("audience"->'customNote') = 'string' AND btrim("audience"->'customNote' #>> '{}') <> '' THEN "audience"->'customNote' #>> '{}' END
WHERE "audienceNote" IS NULL AND jsonb_typeof("audience") = 'object' AND "audience"->'customNote' IS NOT NULL;
--> statement-breakpoint
INSERT INTO "adCreatives" ("businessId", "adStrategyId", "position", "platform", "headline", "primaryText", "description", "imageUrl", "videoUrl")
SELECT s."businessId", s."id", (e.n - 1)::int, e.v->>'platform', e.v->>'headline', e.v->>'primaryText', e.v->>'description', e.v->>'imageUrl', e.v->>'videoUrl'
FROM "adStrategies" s, jsonb_array_elements(CASE WHEN jsonb_typeof(s."creatives") = 'array' THEN s."creatives" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'object'
  AND NOT EXISTS (SELECT 1 FROM jsonb_each(e.v) f WHERE f.key NOT IN ('platform', 'headline', 'primaryText', 'description', 'imageUrl', 'videoUrl') OR jsonb_typeof(f.value) NOT IN ('string', 'null'))
ON CONFLICT ("adStrategyId", "position") DO NOTHING;
--> statement-breakpoint
UPDATE "heldSends" SET
  "title" = coalesce("title", CASE WHEN jsonb_typeof("draft"->'title') = 'string' AND btrim("draft"->'title' #>> '{}') <> '' THEN "draft"->'title' #>> '{}' END),
  "description" = coalesce("description", CASE WHEN jsonb_typeof("draft"->'description') = 'string' AND btrim("draft"->'description' #>> '{}') <> '' THEN "draft"->'description' #>> '{}' END),
  "body" = coalesce("body", CASE WHEN jsonb_typeof("draft"->'body') = 'string' AND btrim("draft"->'body' #>> '{}') <> '' THEN "draft"->'body' #>> '{}' END),
  "subject" = coalesce("subject", CASE WHEN jsonb_typeof("draft"->'subject') = 'string' AND btrim("draft"->'subject' #>> '{}') <> '' THEN "draft"->'subject' #>> '{}' END),
  "replyTo" = coalesce("replyTo", left(CASE WHEN jsonb_typeof("draft"->'replyTo') = 'string' AND btrim("draft"->'replyTo' #>> '{}') <> '' THEN "draft"->'replyTo' #>> '{}' END, 320)),
  "attachmentUrl" = coalesce("attachmentUrl", CASE WHEN jsonb_typeof("draft"->'attachment'->'url') = 'string' AND btrim("draft"->'attachment'->'url' #>> '{}') <> '' THEN "draft"->'attachment'->'url' #>> '{}' END),
  "attachmentFilename" = coalesce("attachmentFilename", CASE WHEN jsonb_typeof("draft"->'attachment'->'filename') = 'string' THEN "draft"->'attachment'->>'filename' END),
  "attachedDealId" = coalesce("attachedDealId", CASE WHEN jsonb_typeof("draft"->'attachedFor'->'dealId') = 'number' AND ("draft"->'attachedFor'->'dealId' #>> '{}') ~ '^[0-9]+$' AND ("draft"->'attachedFor'->'dealId' #>> '{}')::numeric <= 2147483647 AND ("draft"->'attachedFor'->'dealId' #>> '{}')::numeric > 0 THEN ("draft"->'attachedFor'->'dealId' #>> '{}')::int END),
  "attachedDocumentId" = coalesce("attachedDocumentId", CASE WHEN jsonb_typeof("draft"->'attachedFor'->'documentId') = 'number' AND ("draft"->'attachedFor'->'documentId' #>> '{}') ~ '^[0-9]+$' AND ("draft"->'attachedFor'->'documentId' #>> '{}')::numeric <= 2147483647 AND ("draft"->'attachedFor'->'documentId' #>> '{}')::numeric > 0 THEN ("draft"->'attachedFor'->'documentId' #>> '{}')::int END),
  "shareDocumentId" = coalesce("shareDocumentId", CASE WHEN jsonb_typeof("draft"->'shareOnSend'->'documentId') = 'number' AND ("draft"->'shareOnSend'->'documentId' #>> '{}') ~ '^[0-9]+$' AND ("draft"->'shareOnSend'->'documentId' #>> '{}')::numeric <= 2147483647 AND ("draft"->'shareOnSend'->'documentId' #>> '{}')::numeric > 0 THEN ("draft"->'shareOnSend'->'documentId' #>> '{}')::int END),
  "shareBy" = coalesce("shareBy", CASE WHEN jsonb_typeof("draft"->'shareOnSend'->'by') = 'number' AND ("draft"->'shareOnSend'->'by' #>> '{}') ~ '^[0-9]+$' AND ("draft"->'shareOnSend'->'by' #>> '{}')::numeric <= 2147483647 AND ("draft"->'shareOnSend'->'by' #>> '{}')::numeric > 0 THEN ("draft"->'shareOnSend'->'by' #>> '{}')::int END),
  "afterClose" = coalesce("afterClose", CASE WHEN jsonb_typeof("draft"->'afterClose') = 'boolean' THEN ("draft"->'afterClose' #>> '{}')::boolean END),
  "ownWords" = coalesce("ownWords", CASE WHEN jsonb_typeof("draft"->'ownWords') = 'boolean' THEN ("draft"->'ownWords' #>> '{}')::boolean END),
  "restsDealId" = coalesce("restsDealId", CASE WHEN jsonb_typeof("draft"->'rests'->'dealId') = 'number' AND ("draft"->'rests'->'dealId' #>> '{}') ~ '^[0-9]+$' AND ("draft"->'rests'->'dealId' #>> '{}')::numeric <= 2147483647 AND ("draft"->'rests'->'dealId' #>> '{}')::numeric > 0 THEN ("draft"->'rests'->'dealId' #>> '{}')::int END),
  "restsStamp" = coalesce("restsStamp", CASE WHEN jsonb_typeof("draft"->'rests'->'stamp') = 'string' THEN "draft"->'rests'->>'stamp' END),
  "restsWinnerId" = coalesce("restsWinnerId", CASE WHEN jsonb_typeof("draft"->'rests'->'winnerId') = 'number' AND ("draft"->'rests'->'winnerId' #>> '{}') ~ '^[0-9]+$' AND ("draft"->'rests'->'winnerId' #>> '{}')::numeric <= 2147483647 AND ("draft"->'rests'->'winnerId' #>> '{}')::numeric > 0 THEN ("draft"->'rests'->'winnerId' #>> '{}')::int END),
  "takenVacancyId" = coalesce("takenVacancyId", CASE WHEN jsonb_typeof("draft"->'taken'->'vacancyId') = 'number' AND ("draft"->'taken'->'vacancyId' #>> '{}') ~ '^[0-9]+$' AND ("draft"->'taken'->'vacancyId' #>> '{}')::numeric <= 2147483647 AND ("draft"->'taken'->'vacancyId' #>> '{}')::numeric > 0 THEN ("draft"->'taken'->'vacancyId' #>> '{}')::int END),
  "takenProspectId" = coalesce("takenProspectId", CASE WHEN jsonb_typeof("draft"->'taken'->'prospectId') = 'number' AND ("draft"->'taken'->'prospectId' #>> '{}') ~ '^[0-9]+$' AND ("draft"->'taken'->'prospectId' #>> '{}')::numeric <= 2147483647 AND ("draft"->'taken'->'prospectId' #>> '{}')::numeric > 0 THEN ("draft"->'taken'->'prospectId' #>> '{}')::int END),
  "appointmentId" = coalesce("appointmentId", CASE WHEN jsonb_typeof("draft"->'appointment'->'id') = 'number' AND ("draft"->'appointment'->'id' #>> '{}') ~ '^[0-9]+$' AND ("draft"->'appointment'->'id' #>> '{}')::numeric <= 2147483647 AND ("draft"->'appointment'->'id' #>> '{}')::numeric > 0 THEN ("draft"->'appointment'->'id' #>> '{}')::int END),
  "appointmentStartsAt" = coalesce("appointmentStartsAt", CASE WHEN jsonb_typeof("draft"->'appointment'->'startsAt') = 'string' AND ("draft"->'appointment'->>'startsAt') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN ("draft"->'appointment'->>'startsAt')::timestamptz END),
  "appointmentWhich" = coalesce("appointmentWhich", CASE WHEN ("draft"->'appointment'->>'which') IN ('confirmation', 'reminder') THEN "draft"->'appointment'->>'which' END)
WHERE jsonb_typeof("draft") = 'object';
--> statement-breakpoint
INSERT INTO "heldSendRecipients" ("businessId", "heldSendId", "position", "contactId", "name", "email", "phone")
SELECT h."businessId", h."id", (e.n - 1)::int, CASE WHEN jsonb_typeof(e.v->'id') = 'number' AND (e.v->'id' #>> '{}') ~ '^[0-9]+$' AND (e.v->'id' #>> '{}')::numeric <= 2147483647 AND (e.v->'id' #>> '{}')::numeric > 0 THEN (e.v->'id' #>> '{}')::int END, e.v->>'name', coalesce(e.v->>'email', ''), e.v->>'phone'
FROM "heldSends" h, jsonb_array_elements(CASE WHEN jsonb_typeof(h."draft"->'recipients') = 'array' THEN h."draft"->'recipients' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'object' AND jsonb_typeof(e.v->'name') = 'string'
  AND coalesce(jsonb_typeof(e.v->'email'), 'null') IN ('string', 'null') AND coalesce(jsonb_typeof(e.v->'phone'), 'null') IN ('string', 'null')
  AND (e.v->'id' IN ('0'::jsonb, 'null'::jsonb) OR e.v->'id' IS NULL
    OR EXISTS (SELECT 1 FROM "customers" o WHERE o."id" = CASE WHEN jsonb_typeof(e.v->'id') = 'number' AND (e.v->'id' #>> '{}') ~ '^[0-9]+$' AND (e.v->'id' #>> '{}')::numeric <= 2147483647 AND (e.v->'id' #>> '{}')::numeric > 0 THEN (e.v->'id' #>> '{}')::int END AND o."businessId" = h."businessId"))
  AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys(e.v) f WHERE f NOT IN ('id', 'name', 'email', 'phone'))
ON CONFLICT ("heldSendId", "position") DO NOTHING;
--> statement-breakpoint
-- ── THE LEFTOVERS: every value of these JSON columns with no typed home, listed; the release stops unless there are none ──
DO $$
DECLARE
  r record;
  n_ctags int := 0; n_ent int := 0; n_crit int := 0; n_links int := 0; n_sent int := 0; n_rungs int := 0; n_plat int := 0; n_aud int := 0; n_cre int := 0; n_draft int := 0;
  total int;
BEGIN
  FOR r IN SELECT m."id", m."tags" AS v FROM "customers" m
    WHERE m."tags" IS NOT NULL AND m."tags" NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
      AND (jsonb_typeof(m."tags") <> 'array'
        OR (m."tagList" IS NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(m."tags") e WHERE e NOT IN ('null'::jsonb, '""'::jsonb)))
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(m."tags") e WHERE jsonb_typeof(e) = 'string' AND btrim(e #>> '{}') <> '' AND NOT ((e #>> '{}') = ANY (coalesce(m."tagList", '{}'::text[])))))
  LOOP RAISE NOTICE 'leftover customers.tags #%: %', r."id", r.v; n_ctags := n_ctags + 1; END LOOP;
  RAISE NOTICE 'customers.tags: % leftover', n_ctags;
  FOR r IN SELECT p."id", e.v FROM "customers" p, jsonb_array_elements(CASE WHEN jsonb_typeof(p."entities") = 'array' THEN p."entities" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE e.v NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND NOT EXISTS (SELECT 1 FROM "contactTies" x WHERE x."customerId" = p."id" AND x."position" = e.n - 1)
  LOOP RAISE NOTICE 'leftover customers.entities #%: %', r."id", r.v; n_ent := n_ent + 1; END LOOP;
  FOR r IN SELECT p."id", p."entities" AS v FROM "customers" p
    WHERE p."entities" IS NOT NULL AND jsonb_typeof(p."entities") NOT IN ('array', 'null') AND p."entities" NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
  LOOP RAISE NOTICE 'leftover customers.entities #%: %', r."id", r.v; n_ent := n_ent + 1; END LOOP;
  RAISE NOTICE 'customers.entities: % leftover', n_ent;
  FOR r IN SELECT p."id", f.key AS k, f.value AS v FROM "customerSegments" p, jsonb_each(CASE WHEN jsonb_typeof(p."criteria") = 'object' THEN p."criteria" ELSE '{}'::jsonb END) f
    WHERE f.value NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND (f.key NOT IN ('personas', 'tags', 'minVisits', 'visitedWithinDays', 'notVisitedForDays', 'lapsed', 'neverVisited', 'customerIds')
      OR (f.key = 'personas' AND p."personas" IS NULL) OR (f.key = 'tags' AND p."tags" IS NULL) OR (f.key = 'minVisits' AND p."minVisits" IS NULL) OR (f.key = 'visitedWithinDays' AND p."visitedWithinDays" IS NULL) OR (f.key = 'notVisitedForDays' AND p."notVisitedForDays" IS NULL) OR (f.key = 'lapsed' AND p."lapsed" IS NULL) OR (f.key = 'neverVisited' AND p."neverVisited" IS NULL) OR (f.key = 'customerIds' AND p."customerIds" IS NULL))
  LOOP RAISE NOTICE 'leftover customerSegments.criteria (a part) #%: %', r."id", r.k || ': ' || r.v::text; n_crit := n_crit + 1; END LOOP;
  FOR r IN SELECT p."id", p."criteria" AS v FROM "customerSegments" p
    WHERE p."criteria" IS NOT NULL AND jsonb_typeof(p."criteria") NOT IN ('object', 'null') AND p."criteria" NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
  LOOP RAISE NOTICE 'leftover customerSegments.criteria #%: %', r."id", r.v; n_crit := n_crit + 1; END LOOP;
  RAISE NOTICE 'customerSegments.criteria: % leftover', n_crit;
  FOR r IN SELECT p."id", e.v FROM "notes" p, jsonb_array_elements(CASE WHEN jsonb_typeof(p."links") = 'array' THEN p."links" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE e.v NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND NOT EXISTS (SELECT 1 FROM "noteLinks" x WHERE x."noteId" = p."id" AND x."position" = e.n - 1)
  LOOP RAISE NOTICE 'leftover notes.links #%: %', r."id", r.v; n_links := n_links + 1; END LOOP;
  FOR r IN SELECT p."id", p."links" AS v FROM "notes" p
    WHERE p."links" IS NOT NULL AND jsonb_typeof(p."links") NOT IN ('array', 'null') AND p."links" NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
  LOOP RAISE NOTICE 'leftover notes.links #%: %', r."id", r.v; n_links := n_links + 1; END LOOP;
  RAISE NOTICE 'notes.links: % leftover', n_links;
  FOR r IN SELECT p."id", e.v FROM "campaigns" p, jsonb_array_elements(CASE WHEN jsonb_typeof(p."sentToContactIds") = 'array' THEN p."sentToContactIds" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE e.v NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND NOT EXISTS (SELECT 1 FROM "campaignRecipients" x WHERE x."campaignId" = p."id" AND x."position" = e.n - 1)
  LOOP RAISE NOTICE 'leftover campaigns.sentToContactIds #%: %', r."id", r.v; n_sent := n_sent + 1; END LOOP;
  FOR r IN SELECT p."id", p."sentToContactIds" AS v FROM "campaigns" p
    WHERE p."sentToContactIds" IS NOT NULL AND jsonb_typeof(p."sentToContactIds") NOT IN ('array', 'null') AND p."sentToContactIds" NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
  LOOP RAISE NOTICE 'leftover campaigns.sentToContactIds #%: %', r."id", r.v; n_sent := n_sent + 1; END LOOP;
  RAISE NOTICE 'campaigns.sentToContactIds: % leftover', n_sent;
  FOR r IN SELECT a."id", z.x AS v FROM "appointments" a, jsonb_array_elements(CASE WHEN jsonb_typeof(a."reminderRungs") = 'array' THEN a."reminderRungs" ELSE '[]'::jsonb END) z(x)
    WHERE z.x NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
      AND NOT (z.x IN ('"72h"'::jsonb, '"24h"'::jsonb, '"2h"'::jsonb) AND (z.x #>> '{}') = ANY (coalesce(a."rungsSent", '{}'::text[])))
      AND NOT (jsonb_typeof(z.x) = 'string' AND (z.x #>> '{}') ~ '^told:([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2}))\|([0-9]+)$' AND a."toldStartsAt" = (substring(z.x #>> '{}' from '^told:([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2}))\|([0-9]+)$'))::timestamptz
               AND a."toldChanges" = (regexp_match(z.x #>> '{}', '^told:([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2}))\|([0-9]+)$'))[5]::int)
  LOOP RAISE NOTICE 'leftover appointments.reminderRungs #%: %', r."id", r.v; n_rungs := n_rungs + 1; END LOOP;
  FOR r IN SELECT a."id", a."reminderRungs" AS v FROM "appointments" a
    WHERE a."reminderRungs" IS NOT NULL AND jsonb_typeof(a."reminderRungs") NOT IN ('array', 'null') AND a."reminderRungs" NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
  LOOP RAISE NOTICE 'leftover appointments.reminderRungs #%: %', r."id", r.v; n_rungs := n_rungs + 1; END LOOP;
  RAISE NOTICE 'appointments.reminderRungs: % leftover', n_rungs;
  FOR r IN SELECT s."id", s."platforms" AS v FROM "adStrategies" s
    WHERE s."platforms" IS NOT NULL AND s."platforms" NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
      AND (jsonb_typeof(s."platforms") <> 'array' OR s."platformKeys" IS NULL
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(s."platforms") e WHERE jsonb_typeof(e) = 'string' AND btrim(e #>> '{}') <> '' AND NOT ((e #>> '{}') = ANY (s."platformKeys"))))
  LOOP RAISE NOTICE 'leftover adStrategies.platforms #%: %', r."id", r.v; n_plat := n_plat + 1; END LOOP;
  RAISE NOTICE 'adStrategies.platforms: % leftover', n_plat;
  FOR r IN SELECT p."id", f.key AS k, f.value AS v FROM "adStrategies" p, jsonb_each(CASE WHEN jsonb_typeof(p."audience") = 'object' THEN p."audience" ELSE '{}'::jsonb END) f
    WHERE f.value NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND (f.key NOT IN ('radiusMiles', 'ageBrackets', 'gender', 'interests', 'keywords', 'customNote')
      OR (f.key = 'radiusMiles' AND p."audienceRadiusMiles" IS NULL) OR (f.key = 'ageBrackets' AND p."audienceAgeBrackets" IS NULL) OR (f.key = 'gender' AND p."audienceGender" IS NULL) OR (f.key = 'interests' AND p."audienceInterests" IS NULL) OR (f.key = 'keywords' AND p."audienceKeywords" IS NULL) OR (f.key = 'customNote' AND p."audienceNote" IS NULL))
  LOOP RAISE NOTICE 'leftover adStrategies.audience (a part) #%: %', r."id", r.k || ': ' || r.v::text; n_aud := n_aud + 1; END LOOP;
  FOR r IN SELECT p."id", p."audience" AS v FROM "adStrategies" p
    WHERE p."audience" IS NOT NULL AND jsonb_typeof(p."audience") NOT IN ('object', 'null') AND p."audience" NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
  LOOP RAISE NOTICE 'leftover adStrategies.audience #%: %', r."id", r.v; n_aud := n_aud + 1; END LOOP;
  RAISE NOTICE 'adStrategies.audience: % leftover', n_aud;
  FOR r IN SELECT p."id", e.v FROM "adStrategies" p, jsonb_array_elements(CASE WHEN jsonb_typeof(p."creatives") = 'array' THEN p."creatives" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE e.v NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND NOT EXISTS (SELECT 1 FROM "adCreatives" x WHERE x."adStrategyId" = p."id" AND x."position" = e.n - 1)
  LOOP RAISE NOTICE 'leftover adStrategies.creatives #%: %', r."id", r.v; n_cre := n_cre + 1; END LOOP;
  FOR r IN SELECT p."id", p."creatives" AS v FROM "adStrategies" p
    WHERE p."creatives" IS NOT NULL AND jsonb_typeof(p."creatives") NOT IN ('array', 'null') AND p."creatives" NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb)
  LOOP RAISE NOTICE 'leftover adStrategies.creatives #%: %', r."id", r.v; n_cre := n_cre + 1; END LOOP;
  RAISE NOTICE 'adStrategies.creatives: % leftover', n_cre;
  FOR r IN SELECT h."id", f.key AS k, f.value AS v FROM "heldSends" h, jsonb_each(CASE WHEN jsonb_typeof(h."draft") = 'object' THEN h."draft" ELSE '{}'::jsonb END) f
    WHERE f.value NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND (f.key NOT IN ('title', 'description', 'body', 'subject', 'replyTo', 'afterClose', 'ownWords', 'attachment', 'attachedFor', 'shareOnSend', 'rests', 'taken', 'appointment', 'id', 'kind', 'channel', 'to', 'recipients', 'held') OR (f.key = 'title' AND h."title" IS NULL) OR (f.key = 'description' AND h."description" IS NULL) OR (f.key = 'body' AND h."body" IS NULL) OR (f.key = 'subject' AND h."subject" IS NULL) OR (f.key = 'replyTo' AND h."replyTo" IS NULL) OR (f.key = 'afterClose' AND h."afterClose" IS NULL) OR (f.key = 'ownWords' AND h."ownWords" IS NULL) OR (f.key = 'attachment' AND (h."attachmentUrl" IS NULL)) OR (f.key = 'attachedFor' AND (jsonb_typeof(f.value) <> 'object' OR (coalesce(jsonb_typeof(f.value->'dealId'), 'null') <> 'null' AND h."attachedDealId" IS NULL) OR (coalesce(jsonb_typeof(f.value->'documentId'), 'null') <> 'null' AND h."attachedDocumentId" IS NULL))) OR (f.key = 'shareOnSend' AND (jsonb_typeof(f.value) <> 'object' OR (coalesce(jsonb_typeof(f.value->'documentId'), 'null') <> 'null' AND h."shareDocumentId" IS NULL) OR (coalesce(jsonb_typeof(f.value->'by'), 'null') <> 'null' AND h."shareBy" IS NULL))) OR (f.key = 'rests' AND (jsonb_typeof(f.value) <> 'object' OR (coalesce(jsonb_typeof(f.value->'dealId'), 'null') <> 'null' AND h."restsDealId" IS NULL) OR (coalesce(jsonb_typeof(f.value->'stamp'), 'null') <> 'null' AND h."restsStamp" IS NULL) OR (coalesce(jsonb_typeof(f.value->'winnerId'), 'null') <> 'null' AND h."restsWinnerId" IS NULL))) OR (f.key = 'taken' AND (jsonb_typeof(f.value) <> 'object' OR (coalesce(jsonb_typeof(f.value->'vacancyId'), 'null') <> 'null' AND h."takenVacancyId" IS NULL) OR (coalesce(jsonb_typeof(f.value->'prospectId'), 'null') <> 'null' AND h."takenProspectId" IS NULL))) OR (f.key = 'appointment' AND (jsonb_typeof(f.value) <> 'object' OR (coalesce(jsonb_typeof(f.value->'id'), 'null') <> 'null' AND h."appointmentId" IS NULL) OR (coalesce(jsonb_typeof(f.value->'startsAt'), 'null') <> 'null' AND h."appointmentStartsAt" IS NULL) OR (coalesce(jsonb_typeof(f.value->'which'), 'null') <> 'null' AND h."appointmentWhich" IS NULL)))
      OR (f.key = 'held' AND f.value <> 'true'::jsonb)
      OR (f.key = 'id' AND (f.value #>> '{}') IS DISTINCT FROM h."draftId")
      OR (f.key = 'kind' AND (f.value #>> '{}') IS DISTINCT FROM h."kind")
      OR (f.key = 'channel' AND (f.value #>> '{}') IS DISTINCT FROM h."channel")
      OR (f.key = 'to' AND btrim(f.value #>> '{}') IS DISTINCT FROM h."recipient"))
  LOOP RAISE NOTICE 'leftover heldSends.draft (a part) #%: %', r."id", r.k || ': ' || r.v::text; n_draft := n_draft + 1; END LOOP;
  FOR r IN SELECT h."id", g.key AS k, g.value AS v FROM "heldSends" h, jsonb_each(CASE WHEN jsonb_typeof(h."draft"->'attachment') = 'object' THEN h."draft"->'attachment' ELSE '{}'::jsonb END) g
    WHERE g.value NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND g.key NOT IN ('url', 'filename')
  LOOP RAISE NOTICE 'leftover heldSends.draft attachment #%: %', r."id", r.k || ': ' || r.v::text; n_draft := n_draft + 1; END LOOP;
  FOR r IN SELECT h."id", g.key AS k, g.value AS v FROM "heldSends" h, jsonb_each(CASE WHEN jsonb_typeof(h."draft"->'attachedFor') = 'object' THEN h."draft"->'attachedFor' ELSE '{}'::jsonb END) g
    WHERE g.value NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND g.key NOT IN ('dealId', 'documentId')
  LOOP RAISE NOTICE 'leftover heldSends.draft attachedFor #%: %', r."id", r.k || ': ' || r.v::text; n_draft := n_draft + 1; END LOOP;
  FOR r IN SELECT h."id", g.key AS k, g.value AS v FROM "heldSends" h, jsonb_each(CASE WHEN jsonb_typeof(h."draft"->'shareOnSend') = 'object' THEN h."draft"->'shareOnSend' ELSE '{}'::jsonb END) g
    WHERE g.value NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND g.key NOT IN ('documentId', 'by')
  LOOP RAISE NOTICE 'leftover heldSends.draft shareOnSend #%: %', r."id", r.k || ': ' || r.v::text; n_draft := n_draft + 1; END LOOP;
  FOR r IN SELECT h."id", g.key AS k, g.value AS v FROM "heldSends" h, jsonb_each(CASE WHEN jsonb_typeof(h."draft"->'rests') = 'object' THEN h."draft"->'rests' ELSE '{}'::jsonb END) g
    WHERE g.value NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND g.key NOT IN ('dealId', 'stamp', 'winnerId')
  LOOP RAISE NOTICE 'leftover heldSends.draft rests #%: %', r."id", r.k || ': ' || r.v::text; n_draft := n_draft + 1; END LOOP;
  FOR r IN SELECT h."id", g.key AS k, g.value AS v FROM "heldSends" h, jsonb_each(CASE WHEN jsonb_typeof(h."draft"->'taken') = 'object' THEN h."draft"->'taken' ELSE '{}'::jsonb END) g
    WHERE g.value NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND g.key NOT IN ('vacancyId', 'prospectId')
  LOOP RAISE NOTICE 'leftover heldSends.draft taken #%: %', r."id", r.k || ': ' || r.v::text; n_draft := n_draft + 1; END LOOP;
  FOR r IN SELECT h."id", g.key AS k, g.value AS v FROM "heldSends" h, jsonb_each(CASE WHEN jsonb_typeof(h."draft"->'appointment') = 'object' THEN h."draft"->'appointment' ELSE '{}'::jsonb END) g
    WHERE g.value NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND g.key NOT IN ('id', 'startsAt', 'which')
  LOOP RAISE NOTICE 'leftover heldSends.draft appointment #%: %', r."id", r.k || ': ' || r.v::text; n_draft := n_draft + 1; END LOOP;
  FOR r IN SELECT h."id", h."draft" AS v FROM "heldSends" h WHERE h."draft" IS NOT NULL AND jsonb_typeof(h."draft") NOT IN ('object', 'null')
  LOOP RAISE NOTICE 'leftover heldSends.draft #%: %', r."id", r.v; n_draft := n_draft + 1; END LOOP;
  FOR r IN SELECT h."id", e.v FROM "heldSends" h, jsonb_array_elements(CASE WHEN jsonb_typeof(h."draft"->'recipients') = 'array' THEN h."draft"->'recipients' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE e.v NOT IN ('null'::jsonb, '""'::jsonb, '{}'::jsonb, '[]'::jsonb) AND NOT EXISTS (SELECT 1 FROM "heldSendRecipients" x WHERE x."heldSendId" = h."id" AND x."position" = e.n - 1)
  LOOP RAISE NOTICE 'leftover heldSends.draft recipients #%: %', r."id", r.v; n_draft := n_draft + 1; END LOOP;
  RAISE NOTICE 'heldSends.draft: % leftover', n_draft;
  total := n_ctags + n_ent + n_crit + n_links + n_sent + n_rungs + n_plat + n_aud + n_cre + n_draft;
  IF total > 0 THEN RAISE EXCEPTION '0058_contact_send_values: % value(s) could not be typed (listed above); nothing was applied', total; END IF;
END $$;
