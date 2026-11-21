-- TYPED STORAGE (the owner's go, 10-16 night; his rule 14: values are typed columns). Five groups in one migration,
-- run by the owner. New typed columns and tables only, then one-time copies of old values into them. Nothing is dropped
-- or deleted: every old text line, note and column stays as it was (rule 5). Every statement is safe to run twice.
-- Order: notes (subjectId), deals and buildings, repairs, searches, rent and NNN.
-- After this, two one-time copy scripts run (drizzle/pending/g4-requirements-copy.ts, g5-rent-copy.ts --write);
-- scripts/migrate-typed-1016.ts runs all three in order.

--> statement-breakpoint
-- ===== g6-notes =====
-- A note is filed by the record's id, not by its name (g6-notes). Claude passes the kind and the id of what a note is
-- about; code stores them in "subjectType" and this column. One new column, nullable. Nothing is removed and nothing is
-- copied: the notes already kept keep their label as they are, and no id is guessed from their words. Safe to run again.
ALTER TABLE "notes" ADD COLUMN IF NOT EXISTS "subjectId" integer;

--> statement-breakpoint
-- ===== g12-deals =====
-- g12, deals: a deal's suite, a listing's current asking, its days and its specs, and a building's own figures, each in a
-- typed column of its own (the owner's rule, 10-16). Code no longer writes them as lines of text nor reads them back.
--
-- Nothing is removed: every old line stays in the notes where it is (rule 5). Each value is COPIED once into its column,
-- only where the column is still empty, so every statement can be run again without harm. The asking's number, unit and
-- basis are NOT copied: the old lines hold his words only, and no figure is read out of words. The model types them the
-- next time the asking is said.

ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "suite" varchar(60);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "askingWords" varchar(200);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "askingValue" numeric;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "askingUnit" varchar(16);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "askingBasis" varchar(20);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "availableOn" date;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "agreementStart" date;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "agreementEnd" date;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "specs" jsonb;
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "askingPrice" numeric;
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "grossRentYear" numeric;
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "tenantCount" integer;
--> statement-breakpoint
-- parse-only: one-time copy. The suite as the deal's name wrote it, by the old SUITE pattern of listingDeals.ts (its \b
-- written \y for Postgres), case-insensitive, the whole match kept ("Suite 200", "Ste B", "#4A", "Floor 3"). The deals of
-- one listing were one listing by the old key (the suite's number or letter, "floor "/"space " kept apart), however each
-- name wrote it; so every listing deal of one old key, kind and building takes the words of the oldest one, and they stay
-- one listing. Any other deal keeps its own. Only a deal with no suite yet is written.
WITH m AS (
  SELECT id, "businessId", kind, "propertyId",
    btrim((regexp_match("title", '((?:\y(?:suite|ste|unit|apt|floor|fl(?!\.?\s*\d{5}\y)|space)(?:\.?\s*#?\s*(?=[a-z]?\d)|\.\s*|\s*#\s*|\s+)|#\s*)(?:[a-z]?\d+[a-z]?|[a-z])\y)', 'i'))[1]) AS written,
    regexp_match("title", '(?:\y(suite|ste|unit|apt|floor|fl(?!\.?\s*\d{5}\y)|space)(?:\.?\s*#?\s*(?=[a-z]?\d)|\.\s*|\s*#\s*|\s+)|#\s*)([a-z]?\d+[a-z]?|[a-z])\y', 'i') AS parts
  FROM "deals"
  WHERE "title" ~* '(?:\y(?:suite|ste|unit|apt|floor|fl(?!\.?\s*\d{5}\y)|space)(?:\.?\s*#?\s*(?=[a-z]?\d)|\.\s*|\s*#\s*|\s+)|#\s*)(?:[a-z]?\d+[a-z]?|[a-z])\y'
), k AS (
  SELECT m.*, CASE WHEN lower(parts[1]) IN ('floor', 'fl') THEN 'floor ' WHEN lower(parts[1]) = 'space' THEN 'space ' ELSE '' END || lower(parts[2]) AS key FROM m
), g AS (
  SELECT id, CASE WHEN kind IN ('listing_lease', 'listing_sale') AND "propertyId" IS NOT NULL
    THEN first_value(written) OVER (PARTITION BY "businessId", kind, "propertyId", key ORDER BY id) ELSE written END AS suite
  FROM k
)
UPDATE "deals" d SET "suite" = left(g.suite, 60)
FROM g
WHERE d.id = g.id AND d."suite" IS NULL;
--> statement-breakpoint
-- parse-only: one-time copy. His words for the listing's asking, from the last "Asking rent: " / "Asking price: " line we wrote.
UPDATE "deals" SET "askingWords" = left((
  SELECT btrim(substr(btrim(line), strpos(btrim(line), ': ') + 2))
  FROM unnest(string_to_array("notes", chr(10))) WITH ORDINALITY AS l(line, n)
  WHERE btrim(line) LIKE 'Asking rent: %' OR btrim(line) LIKE 'Asking price: %'
  ORDER BY n DESC LIMIT 1
), 200)
WHERE "askingWords" IS NULL AND "notes" ~ '(^|\n)\s*Asking (rent|price): \S';
--> statement-breakpoint
-- parse-only: one-time copy. The available-from day from the last "Available from: YYYY-MM-DD" line we wrote.
UPDATE "deals" SET "availableOn" = (
  SELECT (regexp_match(btrim(line), '^Available from: (\d{4}-\d{2}-\d{2})$'))[1]::date
  FROM unnest(string_to_array("notes", chr(10))) WITH ORDINALITY AS l(line, n)
  WHERE btrim(line) ~ '^Available from: \d{4}-\d{2}-\d{2}$'
  ORDER BY n DESC LIMIT 1
)
WHERE "availableOn" IS NULL AND "notes" ~ '(^|\n)\s*Available from: \d{4}-\d{2}-\d{2}';
--> statement-breakpoint
-- parse-only: one-time copy. The listing agreement's first day from the last "Listing agreement from: YYYY-MM-DD" line.
UPDATE "deals" SET "agreementStart" = (
  SELECT (regexp_match(btrim(line), '^Listing agreement from: (\d{4}-\d{2}-\d{2})$'))[1]::date
  FROM unnest(string_to_array("notes", chr(10))) WITH ORDINALITY AS l(line, n)
  WHERE btrim(line) ~ '^Listing agreement from: \d{4}-\d{2}-\d{2}$'
  ORDER BY n DESC LIMIT 1
)
WHERE "agreementStart" IS NULL AND "notes" ~ '(^|\n)\s*Listing agreement from: \d{4}-\d{2}-\d{2}';
--> statement-breakpoint
-- parse-only: one-time copy. The listing agreement's last day from the last "Listing agreement to: YYYY-MM-DD" line.
UPDATE "deals" SET "agreementEnd" = (
  SELECT (regexp_match(btrim(line), '^Listing agreement to: (\d{4}-\d{2}-\d{2})$'))[1]::date
  FROM unnest(string_to_array("notes", chr(10))) WITH ORDINALITY AS l(line, n)
  WHERE btrim(line) ~ '^Listing agreement to: \d{4}-\d{2}-\d{2}$'
  ORDER BY n DESC LIMIT 1
)
WHERE "agreementEnd" IS NULL AND "notes" ~ '(^|\n)\s*Listing agreement to: \d{4}-\d{2}-\d{2}';
--> statement-breakpoint
-- parse-only: one-time copy. A listing's specs from the last "Listing specs (kept by Cram): {json}" line we wrote (JSON.stringify).
UPDATE "deals" SET "specs" = (
  SELECT substr(btrim(line), length('Listing specs (kept by Cram): ') + 1)::jsonb
  FROM unnest(string_to_array("notes", chr(10))) WITH ORDINALITY AS l(line, n)
  WHERE btrim(line) LIKE 'Listing specs (kept by Cram): {%}'
  ORDER BY n DESC LIMIT 1
)
WHERE "specs" IS NULL AND "notes" LIKE '%Listing specs (kept by Cram): {%';
--> statement-breakpoint
-- parse-only: one-time copy. A building's own figures from the last "Building figures (kept by Cram): {json}" line.
UPDATE "properties" p SET
  "askingPrice" = COALESCE(p."askingPrice", CASE WHEN jsonb_typeof(f.j->'askingPrice') = 'number' AND (f.j->>'askingPrice')::numeric > 0 THEN (f.j->>'askingPrice')::numeric END),
  "grossRentYear" = COALESCE(p."grossRentYear", CASE WHEN jsonb_typeof(f.j->'grossRent') = 'number' AND (f.j->>'grossRent')::numeric > 0 THEN (f.j->>'grossRent')::numeric END),
  "tenantCount" = COALESCE(p."tenantCount", CASE WHEN jsonb_typeof(f.j->'tenants') = 'number' AND (f.j->>'tenants')::numeric > 0 THEN round((f.j->>'tenants')::numeric)::integer END)
FROM (
  SELECT q.id, (
    SELECT substr(btrim(line), length('Building figures (kept by Cram): ') + 1)::jsonb
    FROM unnest(string_to_array(q."notes", chr(10))) WITH ORDINALITY AS l(line, n)
    WHERE btrim(line) LIKE 'Building figures (kept by Cram): {%}'
    ORDER BY n DESC LIMIT 1
  ) AS j
  FROM "properties" q
  WHERE q."notes" LIKE '%Building figures (kept by Cram): {%'
) f
WHERE p.id = f.id AND f.j IS NOT NULL AND (p."askingPrice" IS NULL OR p."grossRentYear" IS NULL OR p."tenantCount" IS NULL);
--> statement-breakpoint
-- parse-only: one-time mark. A listing's asking round written before its mark existed was told apart by matching its one
-- figure's words to the asking line (dealTerms.ts isAskingRow, now removed). Such a round is MARKED once with our own
-- note, so the mark alone tells it from now on: ours, no note, its one term the rate or the price, the same words as the
-- deal's asking. Only an empty note is written; nothing else on the round changes.
UPDATE "dealTerms" t SET "note" = 'The listing''s asking.'
FROM "deals" d
WHERE t."dealId" = d.id AND t."businessId" = d."businessId"
  AND d.kind IN ('listing_lease', 'listing_sale') AND d."askingWords" IS NOT NULL
  AND t."authoredBy" = 'us' AND btrim(coalesce(t."note", '')) = ''
  AND (SELECT count(*) FROM jsonb_each_text(CASE WHEN jsonb_typeof(t."terms") = 'object' THEN t."terms" ELSE '{}'::jsonb END) e WHERE btrim(coalesce(e.value, '')) <> '') = 1
  AND EXISTS (
    SELECT 1 FROM jsonb_each_text(CASE WHEN jsonb_typeof(t."terms") = 'object' THEN t."terms" ELSE '{}'::jsonb END) e
    WHERE e.key IN ('baseRate', 'purchasePrice') AND lower(btrim(e.value)) = lower(btrim(d."askingWords"))
  );

--> statement-breakpoint
-- ===== g3-repairs =====
-- g3 repairs (the owner's go, 10-16 night): a repair's facts in typed columns, and the account's own repair approval
-- limit on the business's own row. Nothing is removed: the old description lines and the old notes row stay where
-- they are (rule 5); their values are copied once. Every statement is safe to run again.
--
-- One new table, three new nullable columns on businesses.
CREATE TABLE IF NOT EXISTS "repairs" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "taskId" integer NOT NULL,
  "propertyId" integer,
  "propertyLabel" varchar(512) NOT NULL,
  "unit" varchar(80),
  "tenancyId" integer,
  "tenantName" varchar(255),
  "fromPhone" varchar(40),
  "via" varchar(20) NOT NULL,
  "reportedWhen" varchar(60),
  "trade" varchar(20),
  "urgency" varchar(10) NOT NULL,
  "issue" varchar(200) NOT NULL,
  "tenantWords" text,
  "correctedIssue" varchar(200),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "repairs_task_uq" ON "repairs" USING btree ("taskId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "repairs_business_idx" ON "repairs" USING btree ("businessId");
--> statement-breakpoint
-- The app's own role reads, adds and changes them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "repairs" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "repairs_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall (as every table of an account's own rows): only the account's own repairs are seen or written.
ALTER TABLE "repairs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "repairs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "repairs_tenant" ON "repairs";
--> statement-breakpoint
CREATE POLICY "repairs_tenant" ON "repairs" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "repairApprovalOver" double precision;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "repairApprovalChangedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "repairApprovalBy" varchar(8);
--> statement-breakpoint
-- parse-only: one-time copy. Our own "Key: value" lines on each repair task's description (the writer that wrote
-- them is gone), and the issue from the task's title as it was written ("Repair request: <issue> at <address>").
-- The first line of each kind, as the old reader took it; the last "Corrected:" line.
INSERT INTO "repairs" ("businessId", "taskId", "propertyId", "propertyLabel", "unit", "tenancyId", "tenantName", "fromPhone",
  "via", "reportedWhen", "trade", "urgency", "issue", "tenantWords", "correctedIssue", "createdAt", "updatedAt")
SELECT r."businessId", r.id,
  (r.prop)[2]::integer,
  left(coalesce((r.prop)[1], CASE WHEN position(' at ' in r.rest) > 0 THEN substring(r.rest from position(' at ' in r.rest) + 4) ELSE '' END), 512),
  left(nullif(trim(r.unit), ''), 80),
  (r.tenant)[2]::integer,
  left(nullif(trim(coalesce((r.tenant)[1], r.tenant_plain)), ''), 255),
  left(nullif(trim(r.from_phone), ''), 40),
  CASE
    WHEN r.came_in IS NOT NULL THEN CASE
      WHEN r.came_in LIKE 'by phone%' THEN 'call'
      WHEN r.came_in LIKE 'by email%' THEN 'email'
      WHEN r.came_in LIKE 'in person%' THEN 'in_person'
      WHEN r.came_in LIKE 'by text to the owner%' THEN 'text'
      WHEN r.came_in LIKE 'by voicemail%' THEN 'voicemail'
      WHEN r.came_in LIKE 'noticed at the building%' THEN 'building'
      WHEN r.came_in LIKE 'found on the turn%' THEN 'turn'
      ELSE 'other' END
    WHEN r.reported LIKE 'Repeat job%' THEN 'repeat_job'
    ELSE 'tenant_text' END,
  left(nullif(trim(r.reported_when), ''), 60),
  left(nullif(trim(r.category), ''), 20),
  CASE WHEN r.urgency = 'emergency' THEN 'emergency' ELSE 'routine' END,
  left(coalesce(nullif(trim(CASE
    WHEN (r.prop)[1] IS NOT NULL AND right(r.rest, length(' at ' || (r.prop)[1])) = ' at ' || (r.prop)[1]
      THEN left(r.rest, length(r.rest) - length(' at ' || (r.prop)[1]))
    ELSE split_part(r.rest, ' at ', 1) END), ''), 'repair'), 200),
  nullif(trim(r.reported), ''),
  left(nullif(trim(r.corrected), ''), 200),
  r."createdAt", now()
FROM (
  SELECT t.id, t."businessId", t."createdAt",
    CASE WHEN t.title LIKE 'Repair request: %' THEN substring(t.title from 17) ELSE substring(t.title from 18) END AS rest,
    regexp_match(x.d, '(?n)^Property: (.+?) \(property #([0-9]+)\)$') AS prop,
    regexp_match(x.d, '(?n)^Tenant: (.*) \(tenant #([0-9]+)\)$') AS tenant,
    (regexp_match(x.d, '(?n)^Tenant: (.*)$'))[1] AS tenant_plain,
    (regexp_match(x.d, '(?n)^From: (.*)$'))[1] AS from_phone,
    (regexp_match(x.d, '(?n)^Unit: (.*)$'))[1] AS unit,
    (regexp_match(x.d, '(?n)^Came in: (.*)$'))[1] AS came_in,
    (regexp_match(x.d, '(?n)^Reported when: (.*)$'))[1] AS reported_when,
    (regexp_match(x.d, '(?n)^Urgency: ([a-z]+)'))[1] AS urgency,
    (regexp_match(x.d, '(?n)^Category: (.*)$'))[1] AS category,
    (regexp_match(x.d, '(?n)^Reported: "(.*)"$'))[1] AS reported,
    (SELECT m[1] FROM regexp_matches(x.d, '(?n)^Corrected: "(.*)"$', 'g') WITH ORDINALITY AS c(m, i) ORDER BY i DESC LIMIT 1) AS corrected
  FROM "tasks" t, LATERAL (SELECT coalesce(t.description, '') AS d) x
  WHERE t.title LIKE 'Repair request: %' OR t.title LIKE 'Repair request ' || chr(8212) || ' %'
) r
ON CONFLICT ("taskId") DO NOTHING;
--> statement-breakpoint
-- parse-only: one-time copy. The account's own limit as it was kept (repairLimit.ts, a JSON notes row, the oldest one
-- per account as the old reader took it), onto the business's own row, unless one is already there.
UPDATE "businesses" b SET
  "repairApprovalOver" = k.amount,
  "repairApprovalChangedAt" = k.changed_at,
  "repairApprovalBy" = k.by
FROM (
  SELECT DISTINCT ON (n."businessId") n."businessId",
    CASE WHEN jsonb_typeof(n.body::jsonb -> 'repairApprovalOver') = 'number'
      AND (n.body::jsonb ->> 'repairApprovalOver')::double precision BETWEEN 0 AND 1000000
      THEN (n.body::jsonb ->> 'repairApprovalOver')::double precision END AS amount,
    CASE WHEN coalesce(n.body::jsonb ->> 'changedAt', '') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
      THEN (n.body::jsonb ->> 'changedAt')::timestamptz END AS changed_at,
    CASE WHEN n.body::jsonb ->> 'by' IN ('said', 'settings') THEN n.body::jsonb ->> 'by' END AS by
  FROM "notes" n
  WHERE n."subjectType" = 'account' AND n."subjectKey" = 'repair-limit' AND n."status" = 'repairlimit'
    AND n.body ~ '^\s*\{.*\}\s*$'
  ORDER BY n."businessId", n.id ASC
) k
WHERE b.id = k."businessId" AND b."repairApprovalChangedAt" IS NULL AND b."repairApprovalOver" IS NULL;

--> statement-breakpoint
-- ===== g4-requirements =====
-- A client's search, typed (group g4, 10-16). What one client needs, as Claude read it: each say's typed criteria,
-- each need's class, his words kept as words, the client's contact by id and the deal by id. Until now a search was a
-- notes row whose body carried "Criteria, as heard:" and "Needs, as heard:" lines that code wrote and parsed back.
--
-- One new table. NOTHING IS CHANGED OR TAKEN AWAY: no existing table or row changes; the old notes stay where they are.
-- Every statement can be run again without harm. Never deleted (rule 5): the app's role may read, add and mark.
--
-- THE COPY of the old searches is a separate one-time script the owner runs AFTER this, because their lines are our
-- own old format and are read by a frozen copy of the old reader: drizzle/pending/g4-requirements-copy.ts. It keeps
-- each search's id the same as its note's id, so every record that names a search by id (documents, tours, broker
-- checks, linked notes, the active client) still names the same client.

CREATE TABLE IF NOT EXISTS "searches" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "label" varchar(200) NOT NULL,
  "clientContactId" integer,
  "dealId" integer,
  "criteria" jsonb NOT NULL,
  "needs" jsonb NOT NULL,
  "said" text NOT NULL,
  "status" varchar(16) DEFAULT 'active' NOT NULL,
  "assignedTo" integer,
  "createdBy" integer,
  "fromNoteId" integer,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "searches_business_status_idx" ON "searches" USING btree ("businessId","status");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "searches_from_note_uq" ON "searches" USING btree ("fromNoteId");
--> statement-breakpoint
-- A new search never takes an id an old search (a notes row) already has: the copy keeps each old search's own id, so
-- the ids the app hands out start past every notes id there is now. Never moved backwards when run again.
SELECT setval('"searches_id_seq"', GREATEST((SELECT COALESCE(max("id"), 1) FROM "notes"), (SELECT "last_value" FROM "searches_id_seq")));
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "searches" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "searches_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall (as every table of an account's own rows): only the account's own searches are seen or written.
ALTER TABLE "searches" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "searches" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "searches_tenant" ON "searches";
--> statement-breakpoint
CREATE POLICY "searches_tenant" ON "searches" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());

--> statement-breakpoint
-- ===== g5-rent =====
-- g5-rent: a tenant's rent and lease days as typed values, and the triple-net figures as their own rows (10-16 night).
--
-- NOTHING IS CHANGED OR TAKEN AWAY. tenancies.rent, leaseStart and leaseEnd stay as his words, shown only; the NNN
-- sentences stay in the notes table as they are (rule 5). Every statement can be run again without harm.
-- THE CODE NEEDS IT FIRST: add_tenant, start_move_in, record_renewal, lease_terms and the AppFolio import write these
-- columns; record_nnn writes nnnEntries; every reader that counts, compares or bills reads only them.
--
-- THE ONE-TIME COPY IS NOT SQL: the old rent and day strings ("$9,240/month, 3% annual increase", "June 2027",
-- "01/01/2025") and the NNN sentences are too varied to copy here. drizzle/pending/g5-rent-copy.ts copies them once,
-- filling only what is empty and printing what it could not read; the owner runs it after this.

ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "rentMonthly" numeric(12, 2);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "leaseStartOn" date;
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "leaseEndOn" date;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "nnnEntries" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "propertyId" integer NOT NULL,
  "tenancyId" integer,
  "period" varchar(16),
  "kind" varchar(12) NOT NULL,
  "category" varchar(60),
  "amount" numeric(14, 2) NOT NULL,
  "unit" varchar(80),
  "label" varchar(200),
  "current" boolean DEFAULT true NOT NULL,
  "replacedBy" integer,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "nnn_entries_business_property_idx" ON "nnnEntries" USING btree ("businessId","propertyId","kind","current");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "nnnEntries" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "nnnEntries_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall (as every table of an account's own rows): only the account's own figures are seen or written.
ALTER TABLE "nnnEntries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "nnnEntries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "nnnEntries_tenant" ON "nnnEntries";
--> statement-breakpoint
CREATE POLICY "nnnEntries_tenant" ON "nnnEntries" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
