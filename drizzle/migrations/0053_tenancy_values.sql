-- A TENANCY'S LEASE AS READ, EVERY TERM TYPED (step 6, 10-19; the owner's rule 14: values are typed columns).
-- "tenancies"."terms" kept the lease lease_terms read for a tenancy as one JSON value: its terms (start, end, rent steps,
-- options, NNN, deposit, insurance, repairs, premises, the day it is dated), each with the lease's own words and page, the day
-- it was read, the amendments read into it, the unsigned amendments kept beside it as proposed, and each term replaced, kept
-- as it was. It becomes one "leaseRecords" row per lease (whose, by a real foreign key; the day read; the amendments' #ids)
-- and one "leaseRecordTerms" row per term, every part its own typed column (server/verticals/realestate/leaseRecordStore.ts,
-- contracts entities/leaseRecord.ts). A client's lease on a follow-up moves into the same tables in 0059_follow_up_values.
-- "tenancies"."signedTerms" stays as it is: a document, not a fact (the agreed round's words at the signing, never read for
-- a value; the agreed terms are typed on the deal's round).
-- Added: the tables "leaseRecords" (id, businessId, tenancyId REFERENCES "tenancies"("id"), followUpId REFERENCES
-- "followUpRecords"("id"), readOn, amendmentIds integer[], removedAt, createdAt, updatedAt; exactly one owner; unique
-- "tenancyId", unique "followUpId") and "leaseRecordTerms" (id, businessId, leaseRecordId REFERENCES "leaseRecords"("id"),
-- position, setNo, proposedOn, term, replacedOn, value, quote, page, source, origin, scanned, signed, readOn, verified, onDay,
-- stepFrom, stepFromOn, stepReplaces text[], stepReplacedBy, rentAmount, rentPer, rentYearlyRisePct, optionKind, noticeDays,
-- noticeBy, nnnCap, renewBy, repairItem, repairWho, premisesSf, removedAt, createdAt; unique ("leaseRecordId", "position")),
-- each with its business index and its row policy.
-- Additive only: nothing is dropped, renamed, deleted or rewritten; "terms" stays exactly as it is (rule 5). Safe to run
-- twice: a lease's row is made only where it has none, and its terms only where it has none yet.
-- What is copied, by SQL type tests only (nothing is read out of the lease's words): the day the lease was read and each day
-- of a term only where it is a real calendar day (YYYY-MM-DD); a page, a count of notice days, an amendment's #id only where
-- it is a whole number; a figure only where it is a number of 0 or more (a rent step's amount only with its period, month
-- or year); a choice only where it is one of its list (lease or amendment, upload or chat); words as words. Each term at its
-- place: the lease's own terms, then each proposed amendment's (setNo 1, 2...), each set's replaced terms with their day.
-- The last statement counts every term, and every part of one, that did not land in its typed home, and stops the release
-- unless there are none.
-- The one command: npx tsx scripts/db-migrate.ts --only 0053_tenancy_values
CREATE TABLE IF NOT EXISTS "leaseRecords" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "tenancyId" integer REFERENCES "tenancies"("id"),
  "followUpId" integer REFERENCES "followUpRecords"("id"),
  "readOn" date NOT NULL,
  "amendmentIds" integer[],
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "lease_records_one_owner" CHECK (("tenancyId" IS NULL) <> ("followUpId" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "lease_records_tenancy_uq" ON "leaseRecords" USING btree ("tenancyId");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "lease_records_follow_up_uq" ON "leaseRecords" USING btree ("followUpId");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lease_records_business_idx" ON "leaseRecords" USING btree ("businessId");
--> statement-breakpoint
ALTER TABLE "leaseRecords" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "leaseRecords" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "leaseRecords_tenant" ON "leaseRecords";
--> statement-breakpoint
CREATE POLICY "leaseRecords_tenant" ON "leaseRecords" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "leaseRecordTerms" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "leaseRecordId" integer NOT NULL REFERENCES "leaseRecords"("id"),
  "position" integer NOT NULL,
  "setNo" integer DEFAULT 0 NOT NULL,
  "proposedOn" date,
  "term" varchar(16) NOT NULL,
  "replacedOn" date,
  "value" text NOT NULL,
  "quote" text NOT NULL,
  "page" integer,
  "source" varchar(10),
  "origin" varchar(8),
  "scanned" boolean,
  "signed" boolean,
  "readOn" date,
  "verified" boolean,
  "onDay" date,
  "stepFrom" text,
  "stepFromOn" date,
  "stepReplaces" text[],
  "stepReplacedBy" text,
  "rentAmount" double precision,
  "rentPer" varchar(6),
  "rentYearlyRisePct" double precision,
  "optionKind" text,
  "noticeDays" integer,
  "noticeBy" date,
  "nnnCap" text,
  "renewBy" date,
  "repairItem" text,
  "repairWho" text,
  "premisesSf" double precision,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "lease_record_terms_record_position_uq" ON "leaseRecordTerms" USING btree ("leaseRecordId","position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lease_record_terms_business_idx" ON "leaseRecordTerms" USING btree ("businessId");
--> statement-breakpoint
ALTER TABLE "leaseRecordTerms" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "leaseRecordTerms" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "leaseRecordTerms_tenant" ON "leaseRecordTerms";
--> statement-breakpoint
CREATE POLICY "leaseRecordTerms_tenant" ON "leaseRecordTerms" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
INSERT INTO "leaseRecords" ("businessId", "tenancyId", "readOn", "amendmentIds")
SELECT o."businessId", o."id", (o."terms"->>'readOn')::date,
  CASE WHEN (jsonb_typeof(o."terms"->'amendments') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(o."terms"->'amendments') q WHERE NOT (jsonb_typeof(q) = 'number' AND (q #>> '{}') ~ '^[0-9]{1,9}$'))) THEN ARRAY(SELECT (q #>> '{}')::int FROM jsonb_array_elements(o."terms"->'amendments') WITH ORDINALITY a(q, n) ORDER BY n) END
FROM "tenancies" o
WHERE jsonb_typeof(o."terms") = 'object' AND jsonb_typeof(o."terms"->'readOn') = 'string' AND (CASE WHEN (o."terms"->>'readOn') ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr(o."terms"->>'readOn', 1, 4)::int, substr(o."terms"->>'readOn', 6, 2)::int, 1) + (substr(o."terms"->>'readOn', 9, 2)::int - 1), 'YYYY-MM-DD') = (o."terms"->>'readOn') ELSE false END)
  AND NOT EXISTS (SELECT 1 FROM "leaseRecords" r WHERE r."tenancyId" = o."id");
--> statement-breakpoint
WITH src AS (SELECT o."id" AS pid, o."businessId" AS bid, o."terms" AS rec FROM "tenancies" o WHERE jsonb_typeof(o."terms") = 'object'),
  sets AS (
    SELECT src.pid, src.bid, 0 AS setno, NULL::text AS pon, src.rec->'terms' AS lt FROM src
    UNION ALL
    SELECT src.pid, src.bid, p.n::int, p.v->>'on', p.v->'terms' FROM src, jsonb_array_elements(CASE WHEN jsonb_typeof(src.rec->'proposed') = 'array' THEN src.rec->'proposed' ELSE '[]'::jsonb END) WITH ORDINALITY p(v, n)
  ),
  items AS (
    SELECT s.pid, s.bid, s.setno, s.pon, k.term, NULL::text AS ron, s.lt->k.term AS x, 1 AS blk, k.ord::bigint AS ord1, 0::bigint AS ord2
    FROM sets s, (VALUES ('start', 1), ('end', 2), ('nnn', 3), ('deposit', 4), ('insurance', 5), ('premises', 6), ('dated', 7)) k(term, ord)
    WHERE jsonb_typeof(s.lt) = 'object' AND s.lt ? k.term AND jsonb_typeof(s.lt->k.term) <> 'null'
    UNION ALL
    SELECT s.pid, s.bid, s.setno, s.pon, l.term, NULL::text, e.v, 2, l.ord::bigint, e.n
    FROM sets s, (VALUES ('rentSteps', 'rentStep', 1), ('options', 'option', 2), ('repairs', 'repair', 3)) l(key, term, ord),
      jsonb_array_elements(CASE WHEN jsonb_typeof(s.lt) = 'object' AND jsonb_typeof(s.lt->l.key) = 'array' THEN s.lt->l.key ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    UNION ALL
    SELECT s.pid, s.bid, s.setno, s.pon, e.v->>'term', e.v->>'on', e.v->'was', 3, 0::bigint, e.n
    FROM sets s, jsonb_array_elements(CASE WHEN jsonb_typeof(s.lt) = 'object' AND jsonb_typeof(s.lt->'replaced') = 'array' THEN s.lt->'replaced' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
  ),
  numbered AS (SELECT i.*, (row_number() OVER (PARTITION BY i.pid ORDER BY i.setno, i.blk, i.ord1, i.ord2) - 1)::int AS pos FROM items i)
INSERT INTO "leaseRecordTerms" ("businessId", "leaseRecordId", "position", "setNo", "proposedOn", "term", "replacedOn", "value", "quote", "page", "source", "origin",
  "scanned", "signed", "readOn", "verified", "onDay", "stepFrom", "stepFromOn", "stepReplaces", "stepReplacedBy", "rentAmount", "rentPer", "rentYearlyRisePct",
  "optionKind", "noticeDays", "noticeBy", "nnnCap", "renewBy", "repairItem", "repairWho", "premisesSf")
SELECT r."businessId", r."id", n.pos, n.setno, (CASE WHEN (CASE WHEN (n.pon) ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr(n.pon, 1, 4)::int, substr(n.pon, 6, 2)::int, 1) + (substr(n.pon, 9, 2)::int - 1), 'YYYY-MM-DD') = (n.pon) ELSE false END) THEN (n.pon)::date END), n.term, (CASE WHEN (CASE WHEN (n.ron) ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr(n.ron, 1, 4)::int, substr(n.ron, 6, 2)::int, 1) + (substr(n.ron, 9, 2)::int - 1), 'YYYY-MM-DD') = (n.ron) ELSE false END) THEN (n.ron)::date END), n.x->>'value', n.x->>'quote', (CASE WHEN jsonb_typeof(n.x->'page') = 'number' AND (n.x->'page' #>> '{}') ~ '^[0-9]{1,9}$' THEN (n.x->'page' #>> '{}')::int END),
  CASE WHEN n.x->>'source' IN ('lease', 'amendment') THEN n.x->>'source' END, CASE WHEN n.x->>'origin' IN ('upload', 'chat') THEN n.x->>'origin' END,
  (CASE WHEN jsonb_typeof(n.x->'scanned') = 'boolean' THEN (n.x->'scanned' #>> '{}')::boolean END), (CASE WHEN jsonb_typeof(n.x->'signed') = 'boolean' THEN (n.x->'signed' #>> '{}')::boolean END), (CASE WHEN (CASE WHEN ((CASE WHEN jsonb_typeof(n.x->'readOn') = 'string' THEN n.x->'readOn' #>> '{}' END)) ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr((CASE WHEN jsonb_typeof(n.x->'readOn') = 'string' THEN n.x->'readOn' #>> '{}' END), 1, 4)::int, substr((CASE WHEN jsonb_typeof(n.x->'readOn') = 'string' THEN n.x->'readOn' #>> '{}' END), 6, 2)::int, 1) + (substr((CASE WHEN jsonb_typeof(n.x->'readOn') = 'string' THEN n.x->'readOn' #>> '{}' END), 9, 2)::int - 1), 'YYYY-MM-DD') = ((CASE WHEN jsonb_typeof(n.x->'readOn') = 'string' THEN n.x->'readOn' #>> '{}' END)) ELSE false END) THEN ((CASE WHEN jsonb_typeof(n.x->'readOn') = 'string' THEN n.x->'readOn' #>> '{}' END))::date END), (CASE WHEN jsonb_typeof(n.x->'verified') = 'boolean' THEN (n.x->'verified' #>> '{}')::boolean END), (CASE WHEN (CASE WHEN ((CASE WHEN jsonb_typeof(n.x->'on') = 'string' THEN n.x->'on' #>> '{}' END)) ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr((CASE WHEN jsonb_typeof(n.x->'on') = 'string' THEN n.x->'on' #>> '{}' END), 1, 4)::int, substr((CASE WHEN jsonb_typeof(n.x->'on') = 'string' THEN n.x->'on' #>> '{}' END), 6, 2)::int, 1) + (substr((CASE WHEN jsonb_typeof(n.x->'on') = 'string' THEN n.x->'on' #>> '{}' END), 9, 2)::int - 1), 'YYYY-MM-DD') = ((CASE WHEN jsonb_typeof(n.x->'on') = 'string' THEN n.x->'on' #>> '{}' END)) ELSE false END) THEN ((CASE WHEN jsonb_typeof(n.x->'on') = 'string' THEN n.x->'on' #>> '{}' END))::date END),
  (CASE WHEN jsonb_typeof(n.x->'from') = 'string' THEN n.x->'from' #>> '{}' END), (CASE WHEN (CASE WHEN ((CASE WHEN jsonb_typeof(n.x->'fromOn') = 'string' THEN n.x->'fromOn' #>> '{}' END)) ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr((CASE WHEN jsonb_typeof(n.x->'fromOn') = 'string' THEN n.x->'fromOn' #>> '{}' END), 1, 4)::int, substr((CASE WHEN jsonb_typeof(n.x->'fromOn') = 'string' THEN n.x->'fromOn' #>> '{}' END), 6, 2)::int, 1) + (substr((CASE WHEN jsonb_typeof(n.x->'fromOn') = 'string' THEN n.x->'fromOn' #>> '{}' END), 9, 2)::int - 1), 'YYYY-MM-DD') = ((CASE WHEN jsonb_typeof(n.x->'fromOn') = 'string' THEN n.x->'fromOn' #>> '{}' END)) ELSE false END) THEN ((CASE WHEN jsonb_typeof(n.x->'fromOn') = 'string' THEN n.x->'fromOn' #>> '{}' END))::date END), (CASE WHEN jsonb_typeof(n.x->'replaces') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(n.x->'replaces') q WHERE jsonb_typeof(q) <> 'string') THEN ARRAY(SELECT jsonb_array_elements_text(n.x->'replaces')) END), (CASE WHEN jsonb_typeof(n.x->'replacedBy') = 'string' THEN n.x->'replacedBy' #>> '{}' END),
  CASE WHEN jsonb_typeof(n.x->'figures') = 'object' AND (n.x->'figures'->>'per') IN ('month', 'year') THEN (CASE WHEN jsonb_typeof(n.x->'figures'->'amount') = 'number' AND (n.x->'figures'->'amount' #>> '{}')::float8 >= 0 THEN (n.x->'figures'->'amount' #>> '{}')::float8 END) END,
  CASE WHEN jsonb_typeof(n.x->'figures') = 'object' AND (n.x->'figures'->>'per') IN ('month', 'year') AND (CASE WHEN jsonb_typeof(n.x->'figures'->'amount') = 'number' AND (n.x->'figures'->'amount' #>> '{}')::float8 >= 0 THEN (n.x->'figures'->'amount' #>> '{}')::float8 END) IS NOT NULL THEN n.x->'figures'->>'per' END,
  CASE WHEN jsonb_typeof(n.x->'figures') = 'object' AND (n.x->'figures'->>'per') IN ('month', 'year') AND (CASE WHEN jsonb_typeof(n.x->'figures'->'amount') = 'number' AND (n.x->'figures'->'amount' #>> '{}')::float8 >= 0 THEN (n.x->'figures'->'amount' #>> '{}')::float8 END) IS NOT NULL THEN (CASE WHEN jsonb_typeof(n.x->'figures'->'yearlyRisePct') = 'number' AND (n.x->'figures'->'yearlyRisePct' #>> '{}')::float8 >= 0 THEN (n.x->'figures'->'yearlyRisePct' #>> '{}')::float8 END) END,
  (CASE WHEN jsonb_typeof(n.x->'kind') = 'string' THEN n.x->'kind' #>> '{}' END), (CASE WHEN jsonb_typeof(n.x->'noticeDays') = 'number' AND (n.x->'noticeDays' #>> '{}') ~ '^[0-9]{1,9}$' THEN (n.x->'noticeDays' #>> '{}')::int END), (CASE WHEN (CASE WHEN ((CASE WHEN jsonb_typeof(n.x->'noticeBy') = 'string' THEN n.x->'noticeBy' #>> '{}' END)) ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr((CASE WHEN jsonb_typeof(n.x->'noticeBy') = 'string' THEN n.x->'noticeBy' #>> '{}' END), 1, 4)::int, substr((CASE WHEN jsonb_typeof(n.x->'noticeBy') = 'string' THEN n.x->'noticeBy' #>> '{}' END), 6, 2)::int, 1) + (substr((CASE WHEN jsonb_typeof(n.x->'noticeBy') = 'string' THEN n.x->'noticeBy' #>> '{}' END), 9, 2)::int - 1), 'YYYY-MM-DD') = ((CASE WHEN jsonb_typeof(n.x->'noticeBy') = 'string' THEN n.x->'noticeBy' #>> '{}' END)) ELSE false END) THEN ((CASE WHEN jsonb_typeof(n.x->'noticeBy') = 'string' THEN n.x->'noticeBy' #>> '{}' END))::date END), (CASE WHEN jsonb_typeof(n.x->'cap') = 'string' THEN n.x->'cap' #>> '{}' END), (CASE WHEN (CASE WHEN ((CASE WHEN jsonb_typeof(n.x->'renewBy') = 'string' THEN n.x->'renewBy' #>> '{}' END)) ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr((CASE WHEN jsonb_typeof(n.x->'renewBy') = 'string' THEN n.x->'renewBy' #>> '{}' END), 1, 4)::int, substr((CASE WHEN jsonb_typeof(n.x->'renewBy') = 'string' THEN n.x->'renewBy' #>> '{}' END), 6, 2)::int, 1) + (substr((CASE WHEN jsonb_typeof(n.x->'renewBy') = 'string' THEN n.x->'renewBy' #>> '{}' END), 9, 2)::int - 1), 'YYYY-MM-DD') = ((CASE WHEN jsonb_typeof(n.x->'renewBy') = 'string' THEN n.x->'renewBy' #>> '{}' END)) ELSE false END) THEN ((CASE WHEN jsonb_typeof(n.x->'renewBy') = 'string' THEN n.x->'renewBy' #>> '{}' END))::date END),
  (CASE WHEN jsonb_typeof(n.x->'item') = 'string' THEN n.x->'item' #>> '{}' END), (CASE WHEN jsonb_typeof(n.x->'who') = 'string' THEN n.x->'who' #>> '{}' END), (CASE WHEN jsonb_typeof(n.x->'sf') = 'number' AND (n.x->'sf' #>> '{}')::float8 >= 0 THEN (n.x->'sf' #>> '{}')::float8 END)
FROM numbered n JOIN "leaseRecords" r ON r."tenancyId" = n.pid
WHERE NOT EXISTS (SELECT 1 FROM "leaseRecordTerms" z WHERE z."leaseRecordId" = r."id")
  AND jsonb_typeof(n.x) = 'object' AND n.term IN ('start', 'end', 'nnn', 'deposit', 'insurance', 'premises', 'dated', 'rentStep', 'option', 'repair', 'optionNotice')
  AND jsonb_typeof(n.x->'value') IN ('string', 'number') AND jsonb_typeof(n.x->'quote') = 'string'
  AND (n.setno = 0 OR (CASE WHEN (n.pon) ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr(n.pon, 1, 4)::int, substr(n.pon, 6, 2)::int, 1) + (substr(n.pon, 9, 2)::int - 1), 'YYYY-MM-DD') = (n.pon) ELSE false END)) AND (n.blk <> 3 OR (CASE WHEN (n.ron) ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$' THEN to_char(make_date(substr(n.ron, 1, 4)::int, substr(n.ron, 6, 2)::int, 1) + (substr(n.ron, 9, 2)::int - 1), 'YYYY-MM-DD') = (n.ron) ELSE false END));
--> statement-breakpoint
DO $$
DECLARE
  lo record;
  n integer := 0;
BEGIN
  FOR lo IN WITH src AS (SELECT o."id" AS pid, o."businessId" AS bid, o."terms" AS rec FROM "tenancies" o WHERE jsonb_typeof(o."terms") = 'object'),
  sets AS (
    SELECT src.pid, src.bid, 0 AS setno, NULL::text AS pon, src.rec->'terms' AS lt FROM src
    UNION ALL
    SELECT src.pid, src.bid, p.n::int, p.v->>'on', p.v->'terms' FROM src, jsonb_array_elements(CASE WHEN jsonb_typeof(src.rec->'proposed') = 'array' THEN src.rec->'proposed' ELSE '[]'::jsonb END) WITH ORDINALITY p(v, n)
  ),
  items AS (
    SELECT s.pid, s.bid, s.setno, s.pon, k.term, NULL::text AS ron, s.lt->k.term AS x, 1 AS blk, k.ord::bigint AS ord1, 0::bigint AS ord2
    FROM sets s, (VALUES ('start', 1), ('end', 2), ('nnn', 3), ('deposit', 4), ('insurance', 5), ('premises', 6), ('dated', 7)) k(term, ord)
    WHERE jsonb_typeof(s.lt) = 'object' AND s.lt ? k.term AND jsonb_typeof(s.lt->k.term) <> 'null'
    UNION ALL
    SELECT s.pid, s.bid, s.setno, s.pon, l.term, NULL::text, e.v, 2, l.ord::bigint, e.n
    FROM sets s, (VALUES ('rentSteps', 'rentStep', 1), ('options', 'option', 2), ('repairs', 'repair', 3)) l(key, term, ord),
      jsonb_array_elements(CASE WHEN jsonb_typeof(s.lt) = 'object' AND jsonb_typeof(s.lt->l.key) = 'array' THEN s.lt->l.key ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    UNION ALL
    SELECT s.pid, s.bid, s.setno, s.pon, e.v->>'term', e.v->>'on', e.v->'was', 3, 0::bigint, e.n
    FROM sets s, jsonb_array_elements(CASE WHEN jsonb_typeof(s.lt) = 'object' AND jsonb_typeof(s.lt->'replaced') = 'array' THEN s.lt->'replaced' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
  ),
  numbered AS (SELECT i.*, (row_number() OVER (PARTITION BY i.pid ORDER BY i.setno, i.blk, i.ord1, i.ord2) - 1)::int AS pos FROM items i)
    -- a term with no row at its place (its shape, its kind or a day it needs could not be typed)
    SELECT n.pid, n.pos, n.term AS what, n.x AS v FROM numbered n
    WHERE NOT EXISTS (SELECT 1 FROM "leaseRecords" r JOIN "leaseRecordTerms" t ON t."leaseRecordId" = r."id" WHERE r."tenancyId" = n.pid AND t."position" = n.pos)
    UNION ALL
    -- a part of a term that landed whose typed column is empty, or a key no column has
    SELECT n.pid, n.pos, n.term || '.' || k.key, k.value FROM numbered n
      JOIN "leaseRecords" r ON r."tenancyId" = n.pid JOIN "leaseRecordTerms" t ON t."leaseRecordId" = r."id" AND t."position" = n.pos,
      jsonb_each(CASE WHEN jsonb_typeof(n.x) = 'object' THEN n.x ELSE '{}'::jsonb END) k
    WHERE jsonb_typeof(k.value) <> 'null' AND (CASE k.key WHEN 'value' THEN t."value" IS NULL WHEN 'quote' THEN t."quote" IS NULL WHEN 'page' THEN t."page" IS NULL WHEN 'source' THEN t."source" IS NULL WHEN 'origin' THEN t."origin" IS NULL WHEN 'scanned' THEN t."scanned" IS NULL WHEN 'signed' THEN t."signed" IS NULL WHEN 'readOn' THEN t."readOn" IS NULL WHEN 'verified' THEN t."verified" IS NULL WHEN 'on' THEN t."onDay" IS NULL WHEN 'from' THEN t."stepFrom" IS NULL WHEN 'fromOn' THEN t."stepFromOn" IS NULL WHEN 'replaces' THEN t."stepReplaces" IS NULL WHEN 'replacedBy' THEN t."stepReplacedBy" IS NULL WHEN 'kind' THEN t."optionKind" IS NULL WHEN 'noticeDays' THEN t."noticeDays" IS NULL WHEN 'noticeBy' THEN t."noticeBy" IS NULL WHEN 'cap' THEN t."nnnCap" IS NULL WHEN 'renewBy' THEN t."renewBy" IS NULL WHEN 'item' THEN t."repairItem" IS NULL WHEN 'who' THEN t."repairWho" IS NULL WHEN 'sf' THEN t."premisesSf" IS NULL
      WHEN 'figures' THEN (t."rentAmount" IS NULL OR t."rentPer" IS NULL OR (jsonb_typeof(k.value) = 'object' AND (EXISTS (SELECT 1 FROM jsonb_object_keys(k.value) fk WHERE fk NOT IN ('amount', 'per', 'yearlyRisePct')) OR (jsonb_typeof(k.value->'yearlyRisePct') NOT IN ('null') AND k.value ? 'yearlyRisePct' AND t."rentYearlyRisePct" IS NULL))))
      ELSE true END)
    UNION ALL
    -- the lease's own parts: a day read that is no day (its record not made), amendments that are not #ids, a key no column has
    SELECT o."id", -1, 'readOn', o."terms"->'readOn' FROM "tenancies" o WHERE jsonb_typeof(o."terms") = 'object' AND NOT EXISTS (SELECT 1 FROM "leaseRecords" r WHERE r."tenancyId" = o."id")
    UNION ALL
    SELECT o."id", -1, 'amendments', o."terms"->'amendments' FROM "tenancies" o WHERE jsonb_typeof(o."terms") = 'object' AND jsonb_typeof(o."terms"->'amendments') NOT IN ('null') AND o."terms" ? 'amendments' AND NOT (jsonb_typeof(o."terms"->'amendments') = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(o."terms"->'amendments') q WHERE NOT (jsonb_typeof(q) = 'number' AND (q #>> '{}') ~ '^[0-9]{1,9}$')))
    UNION ALL
    SELECT o."id", -1, k.key, k.value FROM "tenancies" o, jsonb_each(CASE WHEN jsonb_typeof(o."terms") = 'object' THEN o."terms" ELSE '{}'::jsonb END) k
    WHERE k.key NOT IN ('terms', 'readOn', 'amendments', 'proposed') AND jsonb_typeof(k.value) <> 'null'
    UNION ALL
    SELECT s.pid, -1, 'terms.' || k.key, k.value FROM sets s, jsonb_each(CASE WHEN jsonb_typeof(s.lt) = 'object' THEN s.lt ELSE '{}'::jsonb END) k
    WHERE k.key NOT IN ('start', 'end', 'nnn', 'deposit', 'insurance', 'premises', 'dated', 'rentSteps', 'options', 'repairs', 'replaced') AND jsonb_typeof(k.value) <> 'null'
    UNION ALL
    SELECT s.pid, -1, 'terms.replaced.' || k.key, k.value FROM sets s, jsonb_array_elements(CASE WHEN jsonb_typeof(s.lt) = 'object' AND jsonb_typeof(s.lt->'replaced') = 'array' THEN s.lt->'replaced' ELSE '[]'::jsonb END) e(v),
      jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k
    WHERE k.key NOT IN ('term', 'was', 'on') AND jsonb_typeof(k.value) <> 'null'
    UNION ALL
    SELECT src.pid, -1, 'proposed.' || k.key, k.value FROM src, jsonb_array_elements(CASE WHEN jsonb_typeof(src.rec->'proposed') = 'array' THEN src.rec->'proposed' ELSE '[]'::jsonb END) e(v),
      jsonb_each(CASE WHEN jsonb_typeof(e.v) = 'object' THEN e.v ELSE '{}'::jsonb END) k
    WHERE k.key NOT IN ('terms', 'on') AND jsonb_typeof(k.value) <> 'null'
    UNION ALL
    SELECT o."id", -1, '(whole)', o."terms" FROM "tenancies" o WHERE o."terms" IS NOT NULL AND jsonb_typeof(o."terms") NOT IN ('object', 'null')
  LOOP
    RAISE NOTICE 'leftover tenancies.terms #%: [%] % = %', lo.pid, lo.pos, lo.what, lo.v::text;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'tenancies.terms: % leftover', n;
  IF n > 0 THEN
    RAISE EXCEPTION '0053_tenancy_values: % value(s) could not be typed (listed above); nothing was applied', n;
  END IF;
END $$;
