-- TYPED RECORDS (the owner's order, 10-17; his rule 14: values are typed columns, a record is found by its id).
-- Seven groups in one migration, run by the owner: g9a parties by id, g9b records by property id, g9c typed reads,
-- g10a tasks.recordKind/record, g10b heldSends, g10c texting lines, texted phones, slugs, blockKind and presetKey,
-- g11 tenancy facts. New typed columns and tables only, then one-time copies of old values into them. Nothing is
-- dropped or deleted: every old text line, note and column stays as it was (rule 5). Every statement is safe to run twice.
-- After this, the one-time copy scripts run with --write, in order: drizzle/pending/g9c-typedreads-copy.ts,
-- g10b-heldsends-copy.ts, g11-tenancy-copy.ts. scripts/migrate-typed-1017.ts runs all of it in order.

--> statement-breakpoint
-- ===== g9a-parties =====
-- Who a party is, is its id (g9a, the owner's rule 14, 10-17). One schema change: both parties' consent to the firm
-- representing both sides of a building is a typed day on the deal, deals."consentedOn", in place of the line
-- "Both sides consented: <Month D, YYYY>, as the owner said." that record_consent wrote into deals.notes. Nothing is
-- removed: the notes keep their old line (rule 5). Every statement can run twice.
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "consentedOn" date;
--> statement-breakpoint
-- The one-time copy, from our own marker line (parse-only: the day in the line our own code wrote, one fixed format).
-- Only an empty consentedOn is filled; a line whose day does not read is left as it is and listed by the query after.
UPDATE "deals"
SET "consentedOn" = to_date(substring("notes" from 'Both sides consented: ([A-Z][a-z]+ [0-9]{1,2}, [0-9]{4})'), 'FMMonth FMDD, YYYY')
WHERE "consentedOn" IS NULL
  AND "notes" ~ 'Both sides consented: [A-Z][a-z]+ [0-9]{1,2}, [0-9]{4}';
--> statement-breakpoint
-- Read only: any deal with the old line and no day copied (expected: none).
SELECT "id", "businessId" FROM "deals" WHERE "notes" LIKE '%Both sides consented:%' AND "consentedOn" IS NULL;

--> statement-breakpoint
-- ===== g9b-propertyid =====
-- g9b, records by the building's id: a document (letters, surveys, pages, packets, owner statements, NNN statements) keeps
-- the building it is about and the deal it was made on in typed columns of its own. The property file, the portfolio,
-- an owner's page and the lender packet read them by these ids, never by the address words in the record (the owner's
-- rule 14, 10-16). Notes already keep theirs (notes.subjectType / notes.subjectId, g6-notes; notes.links).
--
-- Nothing is removed and no old text is changed (rule 5). The one-time copy fills only empty columns and only from ids
-- already on the record: inputs.dealId, inputs.propertyId and inputs.tenancyId (our own keys, written by our own code),
-- each checked against a row of the same business; then the building of a document's deal (deals.propertyId). NOTHING is
-- worked out from a title, an address or any other words: a record with no id stays untied and is said as "not tied to a
-- building". Every statement is safe to run twice.

ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "propertyId" integer;
--> statement-breakpoint
ALTER TABLE "deliverables" ADD COLUMN IF NOT EXISTS "dealId" integer;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliverables_business_property_idx" ON "deliverables" ("businessId", "propertyId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliverables_business_deal_idx" ON "deliverables" ("businessId", "dealId");
--> statement-breakpoint
-- parse-only: one-time copy of our own typed key inputs.dealId (digits only), kept only when that deal is the business's.
UPDATE "deliverables" d SET "dealId" = x.id
FROM "deals" x
WHERE d."dealId" IS NULL
  AND d."inputs" ->> 'dealId' ~ '^[0-9]{1,9}$'
  AND x.id = (d."inputs" ->> 'dealId')::int
  AND x."businessId" = d."businessId";
--> statement-breakpoint
-- parse-only: one-time copy of our own typed key inputs.propertyId (a building packet), kept only when that building is the business's.
UPDATE "deliverables" d SET "propertyId" = p.id
FROM "properties" p
WHERE d."propertyId" IS NULL
  AND d."inputs" ->> 'propertyId' ~ '^[0-9]{1,9}$'
  AND p.id = (d."inputs" ->> 'propertyId')::int
  AND p."businessId" = d."businessId";
--> statement-breakpoint
-- parse-only: one-time copy through our own typed key inputs.tenancyId (a tenant letter): the tenancy's building.
UPDATE "deliverables" d SET "propertyId" = t."propertyId"
FROM "tenancies" t
WHERE d."propertyId" IS NULL
  AND d."inputs" ->> 'tenancyId' ~ '^[0-9]{1,9}$'
  AND t.id = (d."inputs" ->> 'tenancyId')::int
  AND t."businessId" = d."businessId"
  AND t."propertyId" IS NOT NULL;
--> statement-breakpoint
-- The building of the deal it was made on, by the deal's own typed building id.
UPDATE "deliverables" d SET "propertyId" = x."propertyId"
FROM "deals" x
WHERE d."propertyId" IS NULL
  AND d."dealId" = x.id
  AND x."businessId" = d."businessId"
  AND x."propertyId" IS NOT NULL;

--> statement-breakpoint
-- ===== g9c-typedreads =====
-- Typed reads, group g9c (10-17, rule 14): values the app read out of words become typed columns the model fills.
-- Every statement can be run twice without harm. NOTHING IS DELETED: old text stays where it is (rule 5); each new
-- column is filled once from what is stored, and only where it is still empty.
--
-- After this file, the owner runs the one-time copy for the two values too varied for SQL (deal round term names and
-- carried rate words; "downtown X" towns on client searches), dry run first:
--   DOTENV_CONFIG_PATH="$HOME/Desktop/Claude Projects/CramV2/.env" npx tsx drizzle/pending/g9c-typedreads-copy.ts
--   DOTENV_CONFIG_PATH="$HOME/Desktop/Claude Projects/CramV2/.env" npx tsx drizzle/pending/g9c-typedreads-copy.ts --write

-- 1. A landing page is free: its own column. The page says "Free" from it, never from the price's words.
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "priceFree" boolean;
--> statement-breakpoint
-- One-time copy (parse-only: the old price text, written by our own "Free" chip or Claude, read once here; the price
-- text itself is kept as it is).
UPDATE "microsites" SET "priceFree" = true
 WHERE "priceFree" IS NULL AND "details"->>'price' ~* '^\s*free\s*$';
--> statement-breakpoint

-- 2. A listing's kinds of space: Claude's typed reading of the space-use word at import (name_files meanings).
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "spaceUseKinds" text[];
--> statement-breakpoint
-- One-time copy (parse-only: the export's own space-use words, read once, exactly as the market line read them until
-- now: the kind's name inside the words). The words stay in "spaceUse"; a new export with meanings writes the column.
UPDATE "listings" l SET "spaceUseKinds" = k.kinds
  FROM (
    SELECT "id", ARRAY(
      SELECT kind FROM unnest(ARRAY['office','industrial','flex','retail','medical','land','multifamily']) AS kind
       WHERE lower("spaceUse") LIKE '%' || kind || '%'
    ) AS kinds
    FROM "listings" WHERE "spaceUseKinds" IS NULL AND "spaceUse" IS NOT NULL
  ) k
 WHERE l."id" = k."id" AND cardinality(k.kinds) > 0;
--> statement-breakpoint

-- 3. A deal round's terms as first stored, kept once beside the copy that moves older names onto the template's keys.
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "asFirstStored" jsonb;
--> statement-breakpoint

-- 4. A client search's criteria as first stored, kept once beside the copy that types its "downtown X" towns.
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "criteriaAsFirstStored" jsonb;

--> statement-breakpoint
-- ===== g10a-taskkind =====
-- g10a task kinds (the owner's go, 10-17): work kept as one task row (a lead, a closing, a vacancy's leasing ...) is
-- found by a typed kind, never by its title. Two new nullable columns on tasks. Nothing is removed: titles and the old
-- instructions text stay as they are (rule 5); the kind is set once from our own old titles and record keys, and the
-- record is copied once from the instructions JSON. Every statement is safe to run again (it fills empty only).
--
-- THE CODE NEEDS IT FIRST: every reader of these records reads tasks."recordKind" and tasks."record".
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "recordKind" varchar(32);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "record" jsonb;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tasks_business_recordKind_idx" ON "tasks" USING btree ("businessId","recordKind");
--> statement-breakpoint
-- 1. The record, copied once from the instructions where they parse as a JSON object (rows that do not parse are
--    left as they are, and counted). parse-only: our own stored JSON, read once to copy it.
DO $$
DECLARE r record; j jsonb; bad integer := 0;
BEGIN
  FOR r IN SELECT id, instructions FROM "tasks" WHERE "record" IS NULL AND instructions IS NOT NULL AND left(ltrim(instructions), 1) = '{' LOOP
    BEGIN
      j := r.instructions::jsonb;
      IF jsonb_typeof(j) = 'object' THEN UPDATE "tasks" SET "record" = j WHERE id = r.id; END IF;
    EXCEPTION WHEN others THEN bad := bad + 1;
    END;
  END LOOP;
  RAISE NOTICE 'g10a: % task rows whose instructions did not parse as JSON were left without a record', bad;
END $$;
--> statement-breakpoint
-- 2. The kind, from our own old title prefixes (parse-only: the titles our own code wrote, read once to copy).
UPDATE "tasks" SET "recordKind" = k.kind
FROM (VALUES
  ('Lead: ', 'lead'), ('Leasing: ', 'leasing'), ('Between parties: ', 'exchange'), ('Signatures: ', 'signatures'),
  ('Lease carry: ', 'carry'), ('Client talk: ', 'clientTalk'), ('Follow-up: ', 'followUp'), ('Broker check: ', 'brokerCheck'),
  ('Offer from file: ', 'offerFromFile'), ('Our commissions', 'ourCommission'), ('Listing columns', 'columnMap'),
  ('AppFolio import', 'appfolioImport'), ('Offer replies: ', 'offerReplies'), ('Repeat job: ', 'repeatJob'),
  ('Repeat job — ', 'repeatJob'), ('Closing: ', 'closing'), ('Listing intake: ', 'intake'), ('Move-in: ', 'moveIn'),
  ('Move-in — ', 'moveIn'), ('Unit turn: ', 'unitTurn'), ('Outreach: ', 'outreach'), ('Sandbox files', 'sandbox'),
  ('Press release: ', 'pressRelease'), ('Customer texts', 'customerTexts')
) AS k(prefix, kind)
WHERE "tasks"."recordKind" IS NULL AND starts_with("tasks".title, k.prefix);
--> statement-breakpoint
-- 3a. A unit turn renamed by hand: its record is kept under moveIn with turn true (tenantMoveIn.ts).
UPDATE "tasks" SET "recordKind" = 'unitTurn'
WHERE "recordKind" IS NULL AND "record" ? 'moveIn' AND ("record"->'moveIn'->>'turn') = 'true';
--> statement-breakpoint
-- 3. A row renamed by hand before this ran: its kind from its record's own key (the same keys the code writes).
UPDATE "tasks" SET "recordKind" = k.kind
FROM (VALUES
  ('lead', 'lead'), ('leasing', 'leasing'), ('exchange', 'exchange'), ('signatures', 'signatures'), ('carry', 'carry'),
  ('clientTalk', 'clientTalk'), ('followUp', 'followUp'), ('brokerCheck', 'brokerCheck'), ('offerFromFile', 'offerFromFile'),
  ('ourCommission', 'ourCommission'), ('columns', 'columnMap'), ('appfolioImport', 'appfolioImport'),
  ('offerReplies', 'offerReplies'), ('taken', 'taken'), ('repeat', 'repeatJob'), ('closing', 'closing'), ('intake', 'intake'),
  ('moveIn', 'moveIn'), ('keptRentLink', 'keptRentLink'), ('outreach', 'outreach'), ('sandbox', 'sandbox'),
  ('pressRelease', 'pressRelease')
) AS k(key, kind)
WHERE "tasks"."recordKind" IS NULL AND "tasks"."record" ? k.key;
--> statement-breakpoint
-- 4. A held "no longer available" message about a vacancy (leasing.ts): its vacancy and prospect, typed, from our own
--    first line "(vacancy #N, prospect M)" (parse-only: the marker our own code wrote, read once to copy). A signing's
--    "no longer available" (listingSigned.ts) carries the record key "taken" and was given its kind in step 3.
UPDATE "tasks" SET "recordKind" = 'vacancyNotice',
  "record" = jsonb_build_object('vacancyNotice', jsonb_build_object('vacancyTaskId', (m)[1]::int, 'prospectId', (m)[2]::int))
FROM (SELECT id AS mid, regexp_match(description, '\(vacancy #(\d+), prospect (\d+)\)') AS m FROM "tasks"
      WHERE "recordKind" IS NULL AND starts_with(title, 'No longer available: ')) AS x
WHERE "tasks".id = x.mid AND x.m IS NOT NULL;
--> statement-breakpoint
-- 5. A document emailed from a held draft (emailWork.ts): the document, the person and the deal, typed, from our own
--    lines "Document: <title> (#<id>, made ...)" and "To: <name> (<email>)" and the held draft's own attachedFor
--    (parse-only: what our own code wrote, read once to copy). A row whose lines do not read is left without a kind.
UPDATE "tasks" SET "recordKind" = 'documentEmail',
  "record" = jsonb_build_object('documentEmail', jsonb_build_object(
    'dealId', (x.deal)[1]::int, 'documentId', (x.doc)[2]::int, 'documentTitle', (x.doc)[1], 'toName', (x.too)[1], 'toEmail', (x.too)[2]))
FROM (SELECT id AS mid,
        regexp_match(description, '^Document: (.*) \(#(\d+), made', 'n') AS doc,
        regexp_match(description, '^To: (.*) \(([^()]*)\)$', 'n') AS too,
        regexp_match(description, '"attachedFor":\{"dealId":(\d+)') AS deal
      FROM "tasks" WHERE "recordKind" IS NULL AND starts_with(title, 'Email: ')) AS x
WHERE "tasks".id = x.mid AND x.doc IS NOT NULL AND x.too IS NOT NULL;
--> statement-breakpoint
-- 6. A letter kept as a draft because no email was on file (emailPerson.ts): its kind alone; it keeps no record.
UPDATE "tasks" SET "recordKind" = 'emailDraft' WHERE "recordKind" IS NULL AND starts_with(title, 'Draft, no email yet: ');
--> statement-breakpoint
-- 7. A plain task (no kind) keeps its instructions only: the copy made in step 1 for it is taken back, so `record` is
--    only ever a kept record's. Its instructions are not touched.
UPDATE "tasks" SET "record" = NULL WHERE "recordKind" IS NULL AND "record" IS NOT NULL;

--> statement-breakpoint
-- ===== g10b-heldsends =====
-- g10b-heldsends: a message held for the owner's yes is its own row (10-17).
--
-- Before this, each held draft was a `held: [json]` line in tasks.description and what became of it was `sent: [ids]`
-- and `superseded: [ids]` lines, read back by pattern. Now each draft is one row: the draft as written (what the yes
-- fires), its kind, channel and recipient, the deal and document it is for, and where it stands (held, sent,
-- superseded, withdrawn) with when it was sent and the provider's id. The yes reads the row by its draft id and marks it.
--
-- NOTHING IS CHANGED OR TAKEN AWAY: tasks.description keeps every old line as it is (a human log now; nothing reads
-- it). Every statement can be run again without harm. Never deleted (rule 5): the app's role has no DELETE on it.
-- THE CODE NEEDS IT FIRST: every writer of a held message, approve_send, the Sent shelf, Today and the exchange
-- history read and write this table.
--
-- THE ONE-TIME COPY IS NOT SQL: the old blocks are JSON inside free text, split into rounds by their headings.
-- drizzle/pending/g10b-heldsends-copy.ts copies them once (dry run first, --write to fill), after this file.

CREATE TABLE IF NOT EXISTS "heldSends" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "taskId" integer NOT NULL,
  "draftId" varchar(128) NOT NULL,
  "round" varchar(64) NOT NULL,
  "kind" varchar(32) NOT NULL,
  "channel" varchar(8) NOT NULL,
  "recipient" varchar(320) NOT NULL,
  "dealId" integer,
  "documentId" integer,
  "draft" jsonb NOT NULL,
  "status" varchar(16) DEFAULT 'held' NOT NULL,
  "heldAt" timestamp with time zone DEFAULT now() NOT NULL,
  "sentAt" timestamp with time zone,
  "providerRef" varchar(255),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "held_sends_draft_uq" ON "heldSends" USING btree ("draftId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "held_sends_business_status_idx" ON "heldSends" USING btree ("businessId","status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "held_sends_task_idx" ON "heldSends" USING btree ("businessId","taskId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "held_sends_deal_idx" ON "heldSends" USING btree ("businessId","dealId");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "heldSends" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "heldSends_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall (as every table of an account's own rows): only the account's own held messages are seen or written.
ALTER TABLE "heldSends" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "heldSends" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "heldSends_tenant" ON "heldSends";
--> statement-breakpoint
CREATE POLICY "heldSends_tenant" ON "heldSends" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());

--> statement-breakpoint
-- ===== g10c-routing =====
-- g10c routing (the owner's order, 10-17): records found by typed ids and keys, never by words in text.
--   textingLines   a tenant texting line: the number (E.164) -> the building, active or closed
--   rentPayLinks   a building's rent pay link, by the building's id; a new one marks the old replaced
--   textedPhones   the phones a business texted, and when they replied: whose reply a text is
--   ownerPages     an owner's page address (slug) -> the owner contact
--   taskDocuments  a held email's task -> each document it carries
--   repairs.vendorSlug     the vendor page's address on the repair's own row
--   missionMoves.blockKind approval | owner | unbuilt | refused | brief, typed by the code that blocks a step
--   missions.presetKey / missions.topic   the written plan a goal came from, and a research goal's subject
-- NOTHING IS REMOVED (rule 5): the old notes, task rows, JSON and reasons stay where they are; their values are copied
-- once below. Every statement is safe to run again. The app's role may read, add and mark; no DELETE.

CREATE TABLE IF NOT EXISTS "textingLines" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "phoneE164" varchar(20) NOT NULL,
  "propertyId" integer NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "fromNoteId" integer,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "textingLines_phone_active_uq" ON "textingLines" USING btree ("phoneE164") WHERE "active";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "textingLines_from_note_uq" ON "textingLines" USING btree ("fromNoteId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "textingLines_business_idx" ON "textingLines" USING btree ("businessId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "textingLines" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "textingLines_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "textingLines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "textingLines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "textingLines_tenant" ON "textingLines";
--> statement-breakpoint
CREATE POLICY "textingLines_tenant" ON "textingLines" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "rentPayLinks" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "propertyId" integer NOT NULL,
  "url" text NOT NULL,
  "current" boolean DEFAULT true NOT NULL,
  "replacedBy" integer,
  "fromNoteId" integer,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rentPayLinks_property_current_uq" ON "rentPayLinks" USING btree ("businessId","propertyId") WHERE "current";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "rentPayLinks_from_note_uq" ON "rentPayLinks" USING btree ("fromNoteId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "rentPayLinks" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "rentPayLinks_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "rentPayLinks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "rentPayLinks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "rentPayLinks_tenant" ON "rentPayLinks";
--> statement-breakpoint
CREATE POLICY "rentPayLinks_tenant" ON "rentPayLinks" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "textedPhones" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "phoneKey" varchar(20) NOT NULL,
  "lastTextedAt" timestamp with time zone NOT NULL,
  "lastRepliedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "textedPhones_business_phone_uq" ON "textedPhones" USING btree ("businessId","phoneKey");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "textedPhones_phone_idx" ON "textedPhones" USING btree ("phoneKey","lastTextedAt");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "textedPhones" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "textedPhones_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "textedPhones" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "textedPhones" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "textedPhones_tenant" ON "textedPhones";
--> statement-breakpoint
CREATE POLICY "textedPhones_tenant" ON "textedPhones" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "ownerPages" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "contactId" integer NOT NULL,
  "slug" varchar(80) NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ownerPages_slug_uq" ON "ownerPages" USING btree ("slug");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ownerPages_business_contact_uq" ON "ownerPages" USING btree ("businessId","contactId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "ownerPages" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "ownerPages_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "ownerPages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ownerPages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "ownerPages_tenant" ON "ownerPages";
--> statement-breakpoint
CREATE POLICY "ownerPages_tenant" ON "ownerPages" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "taskDocuments" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "taskId" integer NOT NULL,
  "documentId" integer NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "taskDocuments_task_document_uq" ON "taskDocuments" USING btree ("taskId","documentId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "taskDocuments_business_document_idx" ON "taskDocuments" USING btree ("businessId","documentId");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "taskDocuments" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "taskDocuments_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "taskDocuments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "taskDocuments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "taskDocuments_tenant" ON "taskDocuments";
--> statement-breakpoint
CREATE POLICY "taskDocuments_tenant" ON "taskDocuments" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint

ALTER TABLE "repairs" ADD COLUMN IF NOT EXISTS "vendorSlug" varchar(80);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "repairs_vendor_slug_uq" ON "repairs" USING btree ("vendorSlug");
--> statement-breakpoint
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "blockKind" varchar(12);
--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "presetKey" varchar(40);
--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "topic" text;
--> statement-breakpoint

-- ── The one-time copies ─────────────────────────────────────────────────────────────────────────────────────────────

-- parse-only: one-time copy of our own texting-line notes ("Tenant texting line <number> rings to <address> (property #N).",
-- written by the old tenantOps.textingLineNoteBody), active ones only, and only where building #N is on that account.
-- A number active on two accounts: the older note is copied, the other is left (listed by the check at the end).
INSERT INTO "textingLines" ("businessId", "phoneE164", "propertyId", "active", "fromNoteId", "createdAt", "updatedAt")
SELECT x."businessId",
  '+' || CASE WHEN length(x.d) = 10 THEN '1' || x.d ELSE x.d END,
  x.pid, true, x.id, x."createdAt", now()
FROM (
  SELECT n.id, n."businessId", n."createdAt",
    regexp_replace((m)[1], '[^0-9]', '', 'g') AS d,
    ((m)[2])::integer AS pid
  FROM (SELECT n.*, regexp_match(n.body, 'Tenant texting line\s+([-+0-9().\s]+)rings to.*\(property #([0-9]+)\)') AS m
        FROM "notes" n WHERE n.status = 'active' AND n.body LIKE 'Tenant texting line%') n
  WHERE n.m IS NOT NULL
) x
JOIN "properties" p ON p.id = x.pid AND p."businessId" = x."businessId"
WHERE length(x.d) >= 10
ORDER BY x.id
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- parse-only: one-time copy of our own pay-link notes ("Rent payment link for <address>[ (property #N)]: <url>", written
-- by the old rentLink.paymentLinkNoteBody), active ones only. With "(property #N)": that building, when it is on the
-- account. Without it (links kept before 10-10): the one building whose address is exactly the label, as the old
-- reader used it; a label that is two buildings' address is not copied (the old reader used it for neither).
INSERT INTO "rentPayLinks" ("businessId", "propertyId", "url", "current", "fromNoteId", "createdAt")
SELECT y."businessId", y.pid, y.url, true, y.id, y."createdAt"
FROM (
  SELECT x.id, x."businessId", x."createdAt", x.url,
    COALESCE(
      (SELECT p.id FROM "properties" p WHERE p."businessId" = x."businessId" AND p.id = ((x.withid)[2])::integer),
      CASE WHEN x.withid IS NULL THEN (
        SELECT min(p.id) FROM "properties" p
        WHERE p."businessId" = x."businessId" AND lower(trim(p.address)) = lower(trim(x.label))
        HAVING count(*) = 1) END
    ) AS pid
  FROM (
    SELECT n.id, n."businessId", n."createdAt", (n.m)[1] AS label, (n.m)[2] AS url,
      regexp_match((n.m)[1], '^(.*) \(property #([0-9]+)\)$') AS withid
    FROM (SELECT n.*, regexp_match(trim(n.body), '^Rent payment link for (.+): (https?://\S+)$') AS m
          FROM "notes" n WHERE n.status = 'active' AND n.body LIKE 'Rent payment link for %') n
    WHERE n.m IS NOT NULL
  ) x
) y
WHERE y.pid IS NOT NULL
ORDER BY y.id DESC
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- parse-only: one-time copy of each business's "Customer texts" task (instructions = our own JSON
-- {"texted": {"<phoneKey>": <ms>}, "replied": {...}}, written by the old customerText.noteTexted). A row whose JSON
-- cannot be read is skipped and named in a NOTICE.
DO $$
DECLARE r record; j jsonb;
BEGIN
  FOR r IN SELECT id, "businessId", instructions FROM "tasks" WHERE title = 'Customer texts' AND instructions IS NOT NULL LOOP
    BEGIN
      j := r.instructions::jsonb;
      INSERT INTO "textedPhones" ("businessId", "phoneKey", "lastTextedAt", "lastRepliedAt")
      SELECT r."businessId", t.key, to_timestamp((t.value)::double precision / 1000),
        CASE WHEN j->'replied' ? t.key THEN to_timestamp(((j->'replied')->>t.key)::double precision / 1000) END
      FROM jsonb_each_text(COALESCE(j->'texted', '{}'::jsonb)) t
      ON CONFLICT ("businessId", "phoneKey") DO NOTHING;
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'g10c: Customer texts task #% not copied: %', r.id, SQLERRM;
    END;
  END LOOP;
END $$;
--> statement-breakpoint

-- parse-only: one-time copy of each repair's vendor page slug from its task's own JSON ({"repair": {"vendorPage":
-- {"slug": ...}}}, written by vendorJob.ensureVendorPage). Empty ones only.
DO $$
DECLARE r record; s text;
BEGIN
  FOR r IN SELECT rp.id, t.instructions FROM "repairs" rp JOIN "tasks" t ON t.id = rp."taskId" AND t."businessId" = rp."businessId"
           WHERE rp."vendorSlug" IS NULL AND t.instructions LIKE '%"vendorPage"%' LOOP
    BEGIN
      s := (r.instructions::jsonb) #>> '{repair,vendorPage,slug}';
      IF s IS NOT NULL AND s <> '' THEN
        UPDATE "repairs" SET "vendorSlug" = s WHERE id = r.id AND "vendorSlug" IS NULL
          AND NOT EXISTS (SELECT 1 FROM "repairs" o WHERE o."vendorSlug" = s);
      END IF;
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'g10c: repair #% vendor slug not copied: %', r.id, SQLERRM;
    END;
  END LOOP;
END $$;
--> statement-breakpoint

-- parse-only: one-time copy of each owner page's slug from its owner-file note (status 'ownerfile', our own JSON
-- {"contactId": N, "slug": "owner-..."}, written by ownerStore.saveOwnerFile).
DO $$
DECLARE r record; j jsonb;
BEGIN
  FOR r IN SELECT id, "businessId", body FROM "notes" WHERE status = 'ownerfile' AND "subjectType" = 'owner' AND body LIKE '%"slug"%' LOOP
    BEGIN
      j := r.body::jsonb;
      IF (j->>'slug') IS NOT NULL AND (j->>'contactId') ~ '^[0-9]+$' THEN
        INSERT INTO "ownerPages" ("businessId", "contactId", "slug")
        VALUES (r."businessId", (j->>'contactId')::integer, j->>'slug')
        ON CONFLICT DO NOTHING;
      END IF;
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'g10c: owner file note #% not copied: %', r.id, SQLERRM;
    END;
  END LOOP;
END $$;
--> statement-breakpoint

-- parse-only: one-time copy of which held tasks carry which document, from our own attachment link (/d/<slug>.pdf)
-- in the task's text, matched to the document's own slug on the same account.
INSERT INTO "taskDocuments" ("businessId", "taskId", "documentId")
SELECT t."businessId", t.id, d.id
FROM "tasks" t
JOIN "deliverables" d ON d."businessId" = t."businessId" AND position('/d/' || d.slug || '.pdf' IN t.description) > 0
WHERE t.description LIKE '%/d/%.pdf%'
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- parse-only: one-time copy of the kind of each blocked step from the reasons our own code wrote (missions.blockMove
-- callers before g10c). A reason none of these fits is left empty (not guessed): it parks nothing and shows no buttons.
UPDATE "missionMoves" SET "blockKind" = CASE
    WHEN "brief" IS NOT NULL THEN 'brief'
    WHEN "blockedReason" = 'Waiting for you to approve the send.'
      OR "blockedReason" LIKE 'Waiting for your yes under Waiting for you: %'
      OR "blockedReason" LIKE 'Waits for your yes: %' THEN 'approval'
    WHEN "blockedReason" LIKE '"%" isn''t something I can do for you yet.%' THEN 'unbuilt'
    WHEN "blockedReason" LIKE 'You do this one%' THEN 'owner'
  END
WHERE "status" = 'blocked' AND "blockKind" IS NULL;
--> statement-breakpoint

-- parse-only: one-time copy of the research preset from the title our own code gave it ("Research: <topic>",
-- demoPlans.fillPlanTopic).
UPDATE "missions" SET "presetKey" = 'research', "topic" = nullif(trim(substring("title" from 11)), '')
WHERE "presetKey" IS NULL AND "title" LIKE 'Research: %';

-- Read-only check after it runs (not part of the migration): old notes that were NOT copied.
--   SELECT id, "businessId", left(body, 120) FROM notes n WHERE n.status = 'active'
--     AND (n.body LIKE 'Tenant texting line%' OR n.body LIKE 'Rent payment link for %')
--     AND n.id NOT IN (SELECT "fromNoteId" FROM "textingLines" WHERE "fromNoteId" IS NOT NULL
--                      UNION SELECT "fromNoteId" FROM "rentPayLinks" WHERE "fromNoteId" IS NOT NULL);

--> statement-breakpoint
-- ===== g11-tenancy =====
-- g11-tenancy: a tenant's facts as typed values (10-17). tenancies.notes held them as one JSON value (balance, charges,
-- promises, late charge, write-offs, renewal, guarantor, bed, certification days, notice, the signing deal, a lease that
-- fell through), and a value that did not parse read as none.
--
-- NOTHING IS CHANGED OR TAKEN AWAY. tenancies.notes stays as it is (rule 5); nothing reads it for these any more. Every
-- statement can be run again without harm. Never deleted: the app's role may read, add and mark the new rows, and has no
-- DELETE on them.
-- THE CODE NEEDS IT FIRST: record_rent, remind_late_rent, record_renewal, building_kind, the move-out, the listing's
-- signing and the AppFolio import write these; late_rent, lease_renewals, the owner statement, the portfolio, the
-- building panel, letters and Today read only them.
--
-- THE ONE-TIME COPY IS drizzle/pending/g11-tenancy-copy.ts (the old values are JSON, read with JSON.parse there; it
-- also turns the move-out deposits kept as words into numbers, and puts the typed days on lease terms kept before them).
-- Run it after this: dry run first, then with --write.

ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "balanceAmount" numeric(14, 2);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "balanceAsOf" date;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "balanceSince" date;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "lateChargePercent" numeric(6, 2);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "lateChargeAfterDay" integer;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "lateChargeOnNnn" boolean;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "lateChargeSaidOn" date;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "bed" varchar(40);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "guarantorName" varchar(120);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "guarantorContact" varchar(120);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "certifiedOn" date;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "recertifyBy" date;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "noticeGiven" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "noticeOn" date;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "moveOutOn" date;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "moveOutTurnTaskId" integer;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "noticeFrom" varchar(16);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "signedDealId" integer;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "signedOn" date;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "signedTerms" jsonb;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "fellThroughOn" date;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "factsVersion" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tenancyCharges" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "tenancyId" integer NOT NULL,
  "kind" varchar(8) NOT NULL,
  "amount" numeric(14, 2) NOT NULL,
  "dueOn" date,
  "status" varchar(12) DEFAULT 'open' NOT NULL,
  "correctedOn" date,
  "correctedBy" numeric(14, 2),
  "closedOn" date,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tenancy_charges_business_tenancy_idx" ON "tenancyCharges" USING btree ("businessId","tenancyId","status");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "tenancyCharges" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "tenancyCharges_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall (as every table of an account's own rows): only the account's own rows are seen or written.
ALTER TABLE "tenancyCharges" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tenancyCharges" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenancyCharges_tenant" ON "tenancyCharges";
--> statement-breakpoint
CREATE POLICY "tenancyCharges_tenant" ON "tenancyCharges" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
CREATE TABLE IF NOT EXISTS "tenancyPromises" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "tenancyId" integer NOT NULL,
  "amount" numeric(14, 2) NOT NULL,
  "byOn" date NOT NULL,
  "saidOn" date NOT NULL,
  "kept" boolean,
  "heldTaskId" integer,
  "current" boolean DEFAULT true NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tenancy_promises_business_tenancy_idx" ON "tenancyPromises" USING btree ("businessId","tenancyId","current");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "tenancyPromises" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "tenancyPromises_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall (as every table of an account's own rows): only the account's own rows are seen or written.
ALTER TABLE "tenancyPromises" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tenancyPromises" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenancyPromises_tenant" ON "tenancyPromises";
--> statement-breakpoint
CREATE POLICY "tenancyPromises_tenant" ON "tenancyPromises" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
CREATE TABLE IF NOT EXISTS "tenancyPayments" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "tenancyId" integer NOT NULL,
  "kind" varchar(12) NOT NULL,
  "amount" numeric(14, 2) NOT NULL,
  "paidOn" date NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tenancy_payments_business_tenancy_idx" ON "tenancyPayments" USING btree ("businessId","tenancyId");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "tenancyPayments" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "tenancyPayments_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall (as every table of an account's own rows): only the account's own rows are seen or written.
ALTER TABLE "tenancyPayments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tenancyPayments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenancyPayments_tenant" ON "tenancyPayments";
--> statement-breakpoint
CREATE POLICY "tenancyPayments_tenant" ON "tenancyPayments" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
CREATE TABLE IF NOT EXISTS "tenancyMessages" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "tenancyId" integer NOT NULL,
  "kind" varchar(12) NOT NULL,
  "at" timestamp with time zone NOT NULL,
  "legalWeight" boolean,
  "heldTaskId" integer,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tenancy_messages_business_tenancy_idx" ON "tenancyMessages" USING btree ("businessId","tenancyId");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "tenancyMessages" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "tenancyMessages_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall (as every table of an account's own rows): only the account's own rows are seen or written.
ALTER TABLE "tenancyMessages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tenancyMessages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenancyMessages_tenant" ON "tenancyMessages";
--> statement-breakpoint
CREATE POLICY "tenancyMessages_tenant" ON "tenancyMessages" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
CREATE TABLE IF NOT EXISTS "tenancyRenewals" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "tenancyId" integer NOT NULL,
  "status" varchar(12) NOT NULL,
  "at" timestamp with time zone NOT NULL,
  "newEnd" varchar(40),
  "newEndOn" date,
  "newRent" varchar(60),
  "newRentMonthly" numeric(12, 2),
  "note" varchar(300),
  "open" boolean DEFAULT true NOT NULL,
  "onLease" boolean DEFAULT false NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tenancy_renewals_business_tenancy_idx" ON "tenancyRenewals" USING btree ("businessId","tenancyId","open");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "tenancyRenewals" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "tenancyRenewals_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall (as every table of an account's own rows): only the account's own rows are seen or written.
ALTER TABLE "tenancyRenewals" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tenancyRenewals" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "tenancyRenewals_tenant" ON "tenancyRenewals";
--> statement-breakpoint
CREATE POLICY "tenancyRenewals_tenant" ON "tenancyRenewals" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
