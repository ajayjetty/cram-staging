-- WHAT A DOCUMENT WAS BUILT FROM, AND WHERE IT STANDS, TYPED (step 6, 10-19; the owner's rule 14: values are typed columns).
-- Run with: npx tsx scripts/db-migrate.ts --only 0061_document_links_and_states
--
-- Until now these lived in one JSON column of the document's row, "deliverables"."inputs". Added:
--   "deliverables"."fileKey" text, "fileName" text                    its stored file (a letter, a form, a packet, a PDF)
--   "deliverables"."searchId", "tenancyId", "templateId", "fromUploadId" integer, each a real foreign key
--                                                                       the client search, tenancy, form and upload it was made from
--   "deliverables"."clientName" text                                    who it was made for, as printed on it
--   "deliverables"."withdrawnFrom" varchar(16), "withdrawnAt" timestamptz, "replacedAt" timestamptz
--   "deliverables"."supersededById" integer (a real foreign key), "supersededFrom" varchar(16), "supersededAt" timestamptz
--   "deliverables"."heldUntilShared" boolean, "sharedAt" timestamptz, "sharedById" integer, "offMarket" boolean
--   "deliverableLinks"           a list of records it is linked to, one row each, exactly one real foreign key per row, by role:
--                                put_on (another deal it was put on), company (a company's deal a listing's history covers),
--                                template (a form in a packet, in order), listing (a listing chosen for a client page),
--                                replaced_by (the newer document that replaced it)
--   "deliverableAcknowledgments" a name typed at an off-market document's link, and when
-- The deal and the building it was made on were already columns (0041); a value of them still only in the JSON is copied.
-- Each child table: its business, its document by a real foreign key, its place ("position"), its typed parts, a removal
-- mark, when it was made; the tenant wall as every account's table has it (0041 "heldSends").
--
-- WHY: the code now writes and reads only these (verticals/realestate/documentValues.ts and every reader of a document).
--
-- Additive only: new NULLABLE columns and new tables. Nothing is dropped, renamed, deleted or rewritten; "inputs" keeps every
-- value it has (rule 5). Safe to run twice: every copy fills only what is still empty.
--
-- WHAT IS COPIED, typed by SQL type tests (words as words, a yes or no only where it is one, a moment only where it is a
-- date and time, a record only where it is a whole number and that record is the same account's):
--   inputs.fileKey, fileName -> "fileKey", "fileName"; dealId -> "dealId"; propertyId -> "propertyId"; searchId -> "searchId";
--   tenancyId -> "tenancyId"; templateId -> "templateId"; fromFileId -> "fromUploadId"; clientName (and the older client) ->
--   "clientName"; withdrawnFrom, withdrawnAt; replacedOn -> "replacedAt"; supersededBy -> "supersededById", supersededFrom,
--   supersededAt; heldUntilShared; sharedAt; sharedBy -> "sharedById"; offMarket; links [{dealId}] -> put_on rows; dealIds ->
--   company rows; templateIds -> template rows; listings -> listing rows; replacedBy (one id or a list) -> replaced_by rows;
--   ndaAcknowledgments [{name, at}] -> "deliverableAcknowledgments".
--
-- LEFTOVERS: the last statement lists every one of these values that has no typed home after the copy and stops the
-- release (nothing applied) unless there are none.
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "fileKey" text;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "fileName" text;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "searchId" integer REFERENCES "searches"("id");
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "tenancyId" integer REFERENCES "tenancies"("id");
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "templateId" integer REFERENCES "documentTemplates"("id");
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "fromUploadId" integer REFERENCES "businessDocuments"("id");
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "clientName" text;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "withdrawnFrom" varchar(16);
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "withdrawnAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "replacedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "supersededById" integer REFERENCES "deliverables"("id");
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "supersededFrom" varchar(16);
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "supersededAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "heldUntilShared" boolean;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "sharedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "sharedById" integer;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "offMarket" boolean;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliverables_business_search_idx" ON "deliverables" ("businessId", "searchId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliverables_business_tenancy_idx" ON "deliverables" ("businessId", "tenancyId");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableLinks" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "role" varchar(16) NOT NULL,
  "dealId" integer REFERENCES "deals"("id"),
  "templateId" integer REFERENCES "documentTemplates"("id"),
  "listingId" integer REFERENCES "listings"("id"),
  "linkedDeliverableId" integer REFERENCES "deliverables"("id"),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone,
  CONSTRAINT "deliverable_links_one_record" CHECK (num_nonnulls("dealId", "templateId", "listingId", "linkedDeliverableId") = 1),
  CONSTRAINT "deliverable_links_role" CHECK ("role" IN ('put_on', 'company', 'template', 'listing', 'replaced_by'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_links_place_uq" ON "deliverableLinks" ("deliverableId", "role", "position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliverable_links_business_deal_idx" ON "deliverableLinks" ("businessId", "dealId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableLinks" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableLinks_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableLinks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableLinks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableLinks_tenant" ON "deliverableLinks";
--> statement-breakpoint
CREATE POLICY "deliverableLinks_tenant" ON "deliverableLinks" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deliverableAcknowledgments" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "deliverableId" integer NOT NULL REFERENCES "deliverables"("id"),
  "position" integer NOT NULL,
  "name" text NOT NULL,
  "acknowledgedAt" timestamp with time zone NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "removedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliverable_acknowledgments_place_uq" ON "deliverableAcknowledgments" ("deliverableId", "position");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "deliverableAcknowledgments" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "deliverableAcknowledgments_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "deliverableAcknowledgments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "deliverableAcknowledgments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deliverableAcknowledgments_tenant" ON "deliverableAcknowledgments";
--> statement-breakpoint
CREATE POLICY "deliverableAcknowledgments_tenant" ON "deliverableAcknowledgments" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- ── THE COPY ──
UPDATE "deliverables" d SET "fileKey" = (CASE WHEN jsonb_typeof(d."inputs"->'fileKey') = 'string' THEN d."inputs"->'fileKey' #>> '{}' END) WHERE d."fileKey" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'fileKey') = 'string' THEN d."inputs"->'fileKey' #>> '{}' END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "fileName" = (CASE WHEN jsonb_typeof(d."inputs"->'fileName') = 'string' THEN d."inputs"->'fileName' #>> '{}' END) WHERE d."fileName" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'fileName') = 'string' THEN d."inputs"->'fileName' #>> '{}' END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "dealId" = (CASE WHEN jsonb_typeof(d."inputs"->'dealId') IN ('number', 'string') AND (d."inputs"->'dealId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'dealId' #>> '{}')::int END) WHERE d."dealId" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'dealId') IN ('number', 'string') AND (d."inputs"->'dealId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'dealId' #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "deals" x WHERE x.id = (CASE WHEN jsonb_typeof(d."inputs"->'dealId') IN ('number', 'string') AND (d."inputs"->'dealId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'dealId' #>> '{}')::int END) AND x."businessId" = d."businessId");
--> statement-breakpoint
UPDATE "deliverables" d SET "propertyId" = (CASE WHEN jsonb_typeof(d."inputs"->'propertyId') IN ('number', 'string') AND (d."inputs"->'propertyId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'propertyId' #>> '{}')::int END) WHERE d."propertyId" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'propertyId') IN ('number', 'string') AND (d."inputs"->'propertyId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'propertyId' #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "properties" x WHERE x.id = (CASE WHEN jsonb_typeof(d."inputs"->'propertyId') IN ('number', 'string') AND (d."inputs"->'propertyId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'propertyId' #>> '{}')::int END) AND x."businessId" = d."businessId");
--> statement-breakpoint
UPDATE "deliverables" d SET "searchId" = (CASE WHEN jsonb_typeof(d."inputs"->'searchId') IN ('number', 'string') AND (d."inputs"->'searchId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'searchId' #>> '{}')::int END) WHERE d."searchId" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'searchId') IN ('number', 'string') AND (d."inputs"->'searchId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'searchId' #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "searches" x WHERE x.id = (CASE WHEN jsonb_typeof(d."inputs"->'searchId') IN ('number', 'string') AND (d."inputs"->'searchId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'searchId' #>> '{}')::int END) AND x."businessId" = d."businessId");
--> statement-breakpoint
UPDATE "deliverables" d SET "tenancyId" = (CASE WHEN jsonb_typeof(d."inputs"->'tenancyId') IN ('number', 'string') AND (d."inputs"->'tenancyId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'tenancyId' #>> '{}')::int END) WHERE d."tenancyId" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'tenancyId') IN ('number', 'string') AND (d."inputs"->'tenancyId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'tenancyId' #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "tenancies" x WHERE x.id = (CASE WHEN jsonb_typeof(d."inputs"->'tenancyId') IN ('number', 'string') AND (d."inputs"->'tenancyId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'tenancyId' #>> '{}')::int END) AND x."businessId" = d."businessId");
--> statement-breakpoint
UPDATE "deliverables" d SET "templateId" = (CASE WHEN jsonb_typeof(d."inputs"->'templateId') IN ('number', 'string') AND (d."inputs"->'templateId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'templateId' #>> '{}')::int END) WHERE d."templateId" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'templateId') IN ('number', 'string') AND (d."inputs"->'templateId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'templateId' #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "documentTemplates" x WHERE x.id = (CASE WHEN jsonb_typeof(d."inputs"->'templateId') IN ('number', 'string') AND (d."inputs"->'templateId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'templateId' #>> '{}')::int END) AND x."businessId" = d."businessId");
--> statement-breakpoint
UPDATE "deliverables" d SET "fromUploadId" = (CASE WHEN jsonb_typeof(d."inputs"->'fromFileId') IN ('number', 'string') AND (d."inputs"->'fromFileId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'fromFileId' #>> '{}')::int END) WHERE d."fromUploadId" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'fromFileId') IN ('number', 'string') AND (d."inputs"->'fromFileId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'fromFileId' #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "businessDocuments" x WHERE x.id = (CASE WHEN jsonb_typeof(d."inputs"->'fromFileId') IN ('number', 'string') AND (d."inputs"->'fromFileId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'fromFileId' #>> '{}')::int END) AND x."businessId" = d."businessId");
--> statement-breakpoint
UPDATE "deliverables" d SET "clientName" = (CASE WHEN jsonb_typeof(d."inputs"->'clientName') = 'string' THEN d."inputs"->'clientName' #>> '{}' END) WHERE d."clientName" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'clientName') = 'string' THEN d."inputs"->'clientName' #>> '{}' END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "clientName" = (CASE WHEN jsonb_typeof(d."inputs"->'client') = 'string' THEN d."inputs"->'client' #>> '{}' END) WHERE d."clientName" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'client') = 'string' THEN d."inputs"->'client' #>> '{}' END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "withdrawnFrom" = (CASE WHEN jsonb_typeof(d."inputs"->'withdrawnFrom') = 'string' THEN d."inputs"->'withdrawnFrom' #>> '{}' END) WHERE d."withdrawnFrom" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'withdrawnFrom') = 'string' THEN d."inputs"->'withdrawnFrom' #>> '{}' END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "withdrawnAt" = (CASE WHEN jsonb_typeof(d."inputs"->'withdrawnAt') = 'string' AND (d."inputs"->'withdrawnAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'withdrawnAt' #>> '{}')::timestamptz END) WHERE d."withdrawnAt" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'withdrawnAt') = 'string' AND (d."inputs"->'withdrawnAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'withdrawnAt' #>> '{}')::timestamptz END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "replacedAt" = (CASE WHEN jsonb_typeof(d."inputs"->'replacedOn') = 'string' AND (d."inputs"->'replacedOn' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'replacedOn' #>> '{}')::timestamptz END) WHERE d."replacedAt" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'replacedOn') = 'string' AND (d."inputs"->'replacedOn' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'replacedOn' #>> '{}')::timestamptz END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "supersededById" = (CASE WHEN jsonb_typeof(d."inputs"->'supersededBy') IN ('number', 'string') AND (d."inputs"->'supersededBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'supersededBy' #>> '{}')::int END) WHERE d."supersededById" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'supersededBy') IN ('number', 'string') AND (d."inputs"->'supersededBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'supersededBy' #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "deliverables" x WHERE x.id = (CASE WHEN jsonb_typeof(d."inputs"->'supersededBy') IN ('number', 'string') AND (d."inputs"->'supersededBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'supersededBy' #>> '{}')::int END) AND x."businessId" = d."businessId");
--> statement-breakpoint
UPDATE "deliverables" d SET "supersededFrom" = (CASE WHEN jsonb_typeof(d."inputs"->'supersededFrom') = 'string' THEN d."inputs"->'supersededFrom' #>> '{}' END) WHERE d."supersededFrom" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'supersededFrom') = 'string' THEN d."inputs"->'supersededFrom' #>> '{}' END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "supersededAt" = (CASE WHEN jsonb_typeof(d."inputs"->'supersededAt') = 'string' AND (d."inputs"->'supersededAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'supersededAt' #>> '{}')::timestamptz END) WHERE d."supersededAt" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'supersededAt') = 'string' AND (d."inputs"->'supersededAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'supersededAt' #>> '{}')::timestamptz END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "heldUntilShared" = (CASE WHEN jsonb_typeof(d."inputs"->'heldUntilShared') = 'boolean' THEN (d."inputs"->'heldUntilShared' #>> '{}')::boolean END) WHERE d."heldUntilShared" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'heldUntilShared') = 'boolean' THEN (d."inputs"->'heldUntilShared' #>> '{}')::boolean END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "sharedAt" = (CASE WHEN jsonb_typeof(d."inputs"->'sharedAt') = 'string' AND (d."inputs"->'sharedAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'sharedAt' #>> '{}')::timestamptz END) WHERE d."sharedAt" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'sharedAt') = 'string' AND (d."inputs"->'sharedAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'sharedAt' #>> '{}')::timestamptz END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "sharedById" = (CASE WHEN jsonb_typeof(d."inputs"->'sharedBy') IN ('number', 'string') AND (d."inputs"->'sharedBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'sharedBy' #>> '{}')::int END) WHERE d."sharedById" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'sharedBy') IN ('number', 'string') AND (d."inputs"->'sharedBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'sharedBy' #>> '{}')::int END) IS NOT NULL;
--> statement-breakpoint
UPDATE "deliverables" d SET "offMarket" = (CASE WHEN jsonb_typeof(d."inputs"->'offMarket') = 'boolean' THEN (d."inputs"->'offMarket' #>> '{}')::boolean END) WHERE d."offMarket" IS NULL AND (CASE WHEN jsonb_typeof(d."inputs"->'offMarket') = 'boolean' THEN (d."inputs"->'offMarket' #>> '{}')::boolean END) IS NOT NULL;
--> statement-breakpoint
INSERT INTO "deliverableLinks" ("businessId", "deliverableId", "position", "role", "dealId")
SELECT d."businessId", d.id, (e.n - 1)::int, 'put_on', (CASE WHEN jsonb_typeof((e.v->'dealId')) IN ('number', 'string') AND ((e.v->'dealId') #>> '{}') ~ '^[0-9]{1,9}$' THEN ((e.v->'dealId') #>> '{}')::int END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'links') = 'array' THEN d."inputs"->'links' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE (CASE WHEN jsonb_typeof((e.v->'dealId')) IN ('number', 'string') AND ((e.v->'dealId') #>> '{}') ~ '^[0-9]{1,9}$' THEN ((e.v->'dealId') #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "deals" x WHERE x.id = (CASE WHEN jsonb_typeof((e.v->'dealId')) IN ('number', 'string') AND ((e.v->'dealId') #>> '{}') ~ '^[0-9]{1,9}$' THEN ((e.v->'dealId') #>> '{}')::int END) AND x."businessId" = d."businessId")
ON CONFLICT ("deliverableId", "role", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableLinks" ("businessId", "deliverableId", "position", "role", "dealId")
SELECT d."businessId", d.id, (e.n - 1)::int, 'company', (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'dealIds') = 'array' THEN d."inputs"->'dealIds' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "deals" x WHERE x.id = (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) AND x."businessId" = d."businessId")
ON CONFLICT ("deliverableId", "role", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableLinks" ("businessId", "deliverableId", "position", "role", "templateId")
SELECT d."businessId", d.id, (e.n - 1)::int, 'template', (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'templateIds') = 'array' THEN d."inputs"->'templateIds' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "documentTemplates" x WHERE x.id = (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) AND x."businessId" = d."businessId")
ON CONFLICT ("deliverableId", "role", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableLinks" ("businessId", "deliverableId", "position", "role", "listingId")
SELECT d."businessId", d.id, (e.n - 1)::int, 'listing', (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'listings') = 'array' THEN d."inputs"->'listings' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "listings" x WHERE x.id = (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) AND x."businessId" = d."businessId")
ON CONFLICT ("deliverableId", "role", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableLinks" ("businessId", "deliverableId", "position", "role", "linkedDeliverableId")
SELECT d."businessId", d.id, (e.n - 1)::int, 'replaced_by', (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof((CASE WHEN jsonb_typeof(d."inputs"->'replacedBy') = 'array' THEN d."inputs"->'replacedBy' WHEN (d."inputs"->'replacedBy' IS NOT NULL AND d."inputs"->'replacedBy' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) THEN jsonb_build_array(d."inputs"->'replacedBy') ELSE '[]'::jsonb END)) = 'array' THEN (CASE WHEN jsonb_typeof(d."inputs"->'replacedBy') = 'array' THEN d."inputs"->'replacedBy' WHEN (d."inputs"->'replacedBy' IS NOT NULL AND d."inputs"->'replacedBy' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) THEN jsonb_build_array(d."inputs"->'replacedBy') ELSE '[]'::jsonb END) ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) IS NOT NULL AND EXISTS (SELECT 1 FROM "deliverables" x WHERE x.id = (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) AND x."businessId" = d."businessId")
ON CONFLICT ("deliverableId", "role", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "deliverableAcknowledgments" ("businessId", "deliverableId", "position", "name", "acknowledgedAt")
SELECT d."businessId", d.id, (e.n - 1)::int, e.v->>'name', (CASE WHEN jsonb_typeof((e.v->'at')) = 'string' AND ((e.v->'at') #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN ((e.v->'at') #>> '{}')::timestamptz END)
FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'ndaAcknowledgments') = 'array' THEN d."inputs"->'ndaAcknowledgments' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v->'name') = 'string' AND (CASE WHEN jsonb_typeof((e.v->'at')) = 'string' AND ((e.v->'at') #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN ((e.v->'at') #>> '{}')::timestamptz END) IS NOT NULL
ON CONFLICT ("deliverableId", "position") DO NOTHING;
--> statement-breakpoint
-- ── THE LEFTOVERS: every one of these values with no typed home, listed; the release stops unless there are none ──
DO $$
DECLARE
  r record;
  n integer := 0;
BEGIN
  FOR r IN
    SELECT * FROM (SELECT d.id, 'fileKey'::text AS part, d."inputs"->'fileKey' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'fileKey' IS NOT NULL AND d."inputs"->'fileKey' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'fileKey') = 'string' THEN d."inputs"->'fileKey' #>> '{}' END) IS NULL OR d."fileKey" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'fileKey') = 'string' THEN d."inputs"->'fileKey' #>> '{}' END))) q0
    UNION ALL
    SELECT * FROM (SELECT d.id, 'fileName'::text AS part, d."inputs"->'fileName' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'fileName' IS NOT NULL AND d."inputs"->'fileName' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'fileName') = 'string' THEN d."inputs"->'fileName' #>> '{}' END) IS NULL OR d."fileName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'fileName') = 'string' THEN d."inputs"->'fileName' #>> '{}' END))) q1
    UNION ALL
    SELECT * FROM (SELECT d.id, 'dealId'::text AS part, d."inputs"->'dealId' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'dealId' IS NOT NULL AND d."inputs"->'dealId' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'dealId') IN ('number', 'string') AND (d."inputs"->'dealId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'dealId' #>> '{}')::int END) IS NULL OR d."dealId" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'dealId') IN ('number', 'string') AND (d."inputs"->'dealId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'dealId' #>> '{}')::int END))) q2
    UNION ALL
    SELECT * FROM (SELECT d.id, 'propertyId'::text AS part, d."inputs"->'propertyId' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'propertyId' IS NOT NULL AND d."inputs"->'propertyId' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'propertyId') IN ('number', 'string') AND (d."inputs"->'propertyId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'propertyId' #>> '{}')::int END) IS NULL OR d."propertyId" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'propertyId') IN ('number', 'string') AND (d."inputs"->'propertyId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'propertyId' #>> '{}')::int END))) q3
    UNION ALL
    SELECT * FROM (SELECT d.id, 'searchId'::text AS part, d."inputs"->'searchId' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'searchId' IS NOT NULL AND d."inputs"->'searchId' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'searchId') IN ('number', 'string') AND (d."inputs"->'searchId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'searchId' #>> '{}')::int END) IS NULL OR d."searchId" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'searchId') IN ('number', 'string') AND (d."inputs"->'searchId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'searchId' #>> '{}')::int END))) q4
    UNION ALL
    SELECT * FROM (SELECT d.id, 'tenancyId'::text AS part, d."inputs"->'tenancyId' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'tenancyId' IS NOT NULL AND d."inputs"->'tenancyId' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'tenancyId') IN ('number', 'string') AND (d."inputs"->'tenancyId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'tenancyId' #>> '{}')::int END) IS NULL OR d."tenancyId" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'tenancyId') IN ('number', 'string') AND (d."inputs"->'tenancyId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'tenancyId' #>> '{}')::int END))) q5
    UNION ALL
    SELECT * FROM (SELECT d.id, 'templateId'::text AS part, d."inputs"->'templateId' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'templateId' IS NOT NULL AND d."inputs"->'templateId' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'templateId') IN ('number', 'string') AND (d."inputs"->'templateId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'templateId' #>> '{}')::int END) IS NULL OR d."templateId" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'templateId') IN ('number', 'string') AND (d."inputs"->'templateId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'templateId' #>> '{}')::int END))) q6
    UNION ALL
    SELECT * FROM (SELECT d.id, 'fromFileId'::text AS part, d."inputs"->'fromFileId' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'fromFileId' IS NOT NULL AND d."inputs"->'fromFileId' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'fromFileId') IN ('number', 'string') AND (d."inputs"->'fromFileId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'fromFileId' #>> '{}')::int END) IS NULL OR d."fromUploadId" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'fromFileId') IN ('number', 'string') AND (d."inputs"->'fromFileId' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'fromFileId' #>> '{}')::int END))) q7
    UNION ALL
    SELECT * FROM (SELECT d.id, 'clientName'::text AS part, d."inputs"->'clientName' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'clientName' IS NOT NULL AND d."inputs"->'clientName' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'clientName') = 'string' THEN d."inputs"->'clientName' #>> '{}' END) IS NULL OR d."clientName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'clientName') = 'string' THEN d."inputs"->'clientName' #>> '{}' END))) q8
    UNION ALL
    SELECT * FROM (SELECT d.id, 'withdrawnFrom'::text AS part, d."inputs"->'withdrawnFrom' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'withdrawnFrom' IS NOT NULL AND d."inputs"->'withdrawnFrom' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'withdrawnFrom') = 'string' THEN d."inputs"->'withdrawnFrom' #>> '{}' END) IS NULL OR d."withdrawnFrom" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'withdrawnFrom') = 'string' THEN d."inputs"->'withdrawnFrom' #>> '{}' END))) q9
    UNION ALL
    SELECT * FROM (SELECT d.id, 'withdrawnAt'::text AS part, d."inputs"->'withdrawnAt' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'withdrawnAt' IS NOT NULL AND d."inputs"->'withdrawnAt' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'withdrawnAt') = 'string' AND (d."inputs"->'withdrawnAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'withdrawnAt' #>> '{}')::timestamptz END) IS NULL OR d."withdrawnAt" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'withdrawnAt') = 'string' AND (d."inputs"->'withdrawnAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'withdrawnAt' #>> '{}')::timestamptz END))) q10
    UNION ALL
    SELECT * FROM (SELECT d.id, 'replacedOn'::text AS part, d."inputs"->'replacedOn' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'replacedOn' IS NOT NULL AND d."inputs"->'replacedOn' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'replacedOn') = 'string' AND (d."inputs"->'replacedOn' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'replacedOn' #>> '{}')::timestamptz END) IS NULL OR d."replacedAt" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'replacedOn') = 'string' AND (d."inputs"->'replacedOn' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'replacedOn' #>> '{}')::timestamptz END))) q11
    UNION ALL
    SELECT * FROM (SELECT d.id, 'supersededBy'::text AS part, d."inputs"->'supersededBy' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'supersededBy' IS NOT NULL AND d."inputs"->'supersededBy' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'supersededBy') IN ('number', 'string') AND (d."inputs"->'supersededBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'supersededBy' #>> '{}')::int END) IS NULL OR d."supersededById" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'supersededBy') IN ('number', 'string') AND (d."inputs"->'supersededBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'supersededBy' #>> '{}')::int END))) q12
    UNION ALL
    SELECT * FROM (SELECT d.id, 'supersededFrom'::text AS part, d."inputs"->'supersededFrom' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'supersededFrom' IS NOT NULL AND d."inputs"->'supersededFrom' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'supersededFrom') = 'string' THEN d."inputs"->'supersededFrom' #>> '{}' END) IS NULL OR d."supersededFrom" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'supersededFrom') = 'string' THEN d."inputs"->'supersededFrom' #>> '{}' END))) q13
    UNION ALL
    SELECT * FROM (SELECT d.id, 'supersededAt'::text AS part, d."inputs"->'supersededAt' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'supersededAt' IS NOT NULL AND d."inputs"->'supersededAt' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'supersededAt') = 'string' AND (d."inputs"->'supersededAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'supersededAt' #>> '{}')::timestamptz END) IS NULL OR d."supersededAt" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'supersededAt') = 'string' AND (d."inputs"->'supersededAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'supersededAt' #>> '{}')::timestamptz END))) q14
    UNION ALL
    SELECT * FROM (SELECT d.id, 'heldUntilShared'::text AS part, d."inputs"->'heldUntilShared' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'heldUntilShared' IS NOT NULL AND d."inputs"->'heldUntilShared' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'heldUntilShared') = 'boolean' THEN (d."inputs"->'heldUntilShared' #>> '{}')::boolean END) IS NULL OR d."heldUntilShared" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'heldUntilShared') = 'boolean' THEN (d."inputs"->'heldUntilShared' #>> '{}')::boolean END))) q15
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sharedAt'::text AS part, d."inputs"->'sharedAt' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'sharedAt' IS NOT NULL AND d."inputs"->'sharedAt' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'sharedAt') = 'string' AND (d."inputs"->'sharedAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'sharedAt' #>> '{}')::timestamptz END) IS NULL OR d."sharedAt" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'sharedAt') = 'string' AND (d."inputs"->'sharedAt' #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN (d."inputs"->'sharedAt' #>> '{}')::timestamptz END))) q16
    UNION ALL
    SELECT * FROM (SELECT d.id, 'sharedBy'::text AS part, d."inputs"->'sharedBy' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'sharedBy' IS NOT NULL AND d."inputs"->'sharedBy' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'sharedBy') IN ('number', 'string') AND (d."inputs"->'sharedBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'sharedBy' #>> '{}')::int END) IS NULL OR d."sharedById" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'sharedBy') IN ('number', 'string') AND (d."inputs"->'sharedBy' #>> '{}') ~ '^[0-9]{1,9}$' THEN (d."inputs"->'sharedBy' #>> '{}')::int END))) q17
    UNION ALL
    SELECT * FROM (SELECT d.id, 'offMarket'::text AS part, d."inputs"->'offMarket' AS v FROM "deliverables" d WHERE true AND (d."inputs"->'offMarket' IS NOT NULL AND d."inputs"->'offMarket' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'offMarket') = 'boolean' THEN (d."inputs"->'offMarket' #>> '{}')::boolean END) IS NULL OR d."offMarket" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'offMarket') = 'boolean' THEN (d."inputs"->'offMarket' #>> '{}')::boolean END))) q18
    UNION ALL
    SELECT * FROM (SELECT d.id, 'client'::text AS part, d."inputs"->'client' AS v FROM "deliverables" d WHERE (d."inputs"->'client' IS NOT NULL AND d."inputs"->'client' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND ((CASE WHEN jsonb_typeof(d."inputs"->'client') = 'string' THEN d."inputs"->'client' #>> '{}' END) IS NULL OR d."clientName" IS DISTINCT FROM (CASE WHEN jsonb_typeof(d."inputs"->'client') = 'string' THEN d."inputs"->'client' #>> '{}' END))) q19
    UNION ALL
    SELECT * FROM (SELECT d.id, 'put_on[' || (e.n - 1) || ']' AS part, e.v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'links') = 'array' THEN d."inputs"->'links' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      WHERE (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND NOT EXISTS (SELECT 1 FROM "deliverableLinks" l WHERE l."deliverableId" = d.id AND l."role" = 'put_on'
        AND l."position" = (e.n - 1)::int AND l."dealId" = (CASE WHEN jsonb_typeof((e.v->'dealId')) IN ('number', 'string') AND ((e.v->'dealId') #>> '{}') ~ '^[0-9]{1,9}$' THEN ((e.v->'dealId') #>> '{}')::int END) AND l."removedAt" IS NULL)) q20
    UNION ALL
    SELECT * FROM (SELECT d.id, 'company[' || (e.n - 1) || ']' AS part, e.v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'dealIds') = 'array' THEN d."inputs"->'dealIds' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      WHERE (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND NOT EXISTS (SELECT 1 FROM "deliverableLinks" l WHERE l."deliverableId" = d.id AND l."role" = 'company'
        AND l."position" = (e.n - 1)::int AND l."dealId" = (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) AND l."removedAt" IS NULL)) q21
    UNION ALL
    SELECT * FROM (SELECT d.id, 'template[' || (e.n - 1) || ']' AS part, e.v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'templateIds') = 'array' THEN d."inputs"->'templateIds' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      WHERE (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND NOT EXISTS (SELECT 1 FROM "deliverableLinks" l WHERE l."deliverableId" = d.id AND l."role" = 'template'
        AND l."position" = (e.n - 1)::int AND l."templateId" = (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) AND l."removedAt" IS NULL)) q22
    UNION ALL
    SELECT * FROM (SELECT d.id, 'listing[' || (e.n - 1) || ']' AS part, e.v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'listings') = 'array' THEN d."inputs"->'listings' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      WHERE (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND NOT EXISTS (SELECT 1 FROM "deliverableLinks" l WHERE l."deliverableId" = d.id AND l."role" = 'listing'
        AND l."position" = (e.n - 1)::int AND l."listingId" = (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) AND l."removedAt" IS NULL)) q23
    UNION ALL
    SELECT * FROM (SELECT d.id, 'replaced_by[' || (e.n - 1) || ']' AS part, e.v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof((CASE WHEN jsonb_typeof(d."inputs"->'replacedBy') = 'array' THEN d."inputs"->'replacedBy' WHEN (d."inputs"->'replacedBy' IS NOT NULL AND d."inputs"->'replacedBy' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) THEN jsonb_build_array(d."inputs"->'replacedBy') ELSE '[]'::jsonb END)) = 'array' THEN (CASE WHEN jsonb_typeof(d."inputs"->'replacedBy') = 'array' THEN d."inputs"->'replacedBy' WHEN (d."inputs"->'replacedBy' IS NOT NULL AND d."inputs"->'replacedBy' NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) THEN jsonb_build_array(d."inputs"->'replacedBy') ELSE '[]'::jsonb END) ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      WHERE (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND NOT EXISTS (SELECT 1 FROM "deliverableLinks" l WHERE l."deliverableId" = d.id AND l."role" = 'replaced_by'
        AND l."position" = (e.n - 1)::int AND l."linkedDeliverableId" = (CASE WHEN jsonb_typeof(e.v) IN ('number', 'string') AND (e.v #>> '{}') ~ '^[0-9]{1,9}$' THEN (e.v #>> '{}')::int END) AND l."removedAt" IS NULL)) q24
    UNION ALL
    SELECT * FROM (SELECT d.id, 'ndaAcknowledgments[' || (e.n - 1) || ']' AS part, e.v FROM "deliverables" d CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."inputs"->'ndaAcknowledgments') = 'array' THEN d."inputs"->'ndaAcknowledgments' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      WHERE (e.v IS NOT NULL AND e.v NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND NOT EXISTS (SELECT 1 FROM "deliverableAcknowledgments" a WHERE a."deliverableId" = d.id AND a."position" = (e.n - 1)::int
        AND a."name" = e.v->>'name' AND a."acknowledgedAt" = (CASE WHEN jsonb_typeof((e.v->'at')) = 'string' AND ((e.v->'at') #>> '{}') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' THEN ((e.v->'at') #>> '{}')::timestamptz END))) q25
  LOOP
    RAISE NOTICE 'leftover deliverables #%: % = %', r.id, r.part, left(r.v::text, 400);
    n := n + 1;
  END LOOP;
  RAISE NOTICE '0061_document_links_and_states: % leftover', n;
  IF n > 0 THEN
    RAISE EXCEPTION '0061_document_links_and_states: % value(s) could not be typed (listed above); nothing was applied', n;
  END IF;
END $$;
