-- A LISTING'S SPECS, EACH PART ITS OWN TYPED COLUMN (step 6, 10-19; the owner's rule 14: values are typed columns).
-- "deals"."specs" kept a listing's specs as one JSON value; each part becomes its own typed column on "deals", declared as
-- its own fact in the listing's contract (server/verticals/realestate/entities/listing.ts LISTING_SPEC_FACTS), with the name
-- it was searched by (clearHeightFt, powerAmps, powerVolts, ...). The doors that serve the space are a count per door kind,
-- one column per kind of the fixed list (dock_high, grade_level, drive_in, rail), and doors whose kind he did not say apart.
-- Added on "deals" (all NULLABLE): "spaceType" varchar(16), "clearHeightFt" double precision, "spaceDoorsDockHigh",
-- "spaceDoorsGradeLevel", "spaceDoorsDriveIn", "spaceDoorsRail", "spaceDoorsKindNotSaid" integer, "parkingSpaces" integer,
-- "powerAmps" double precision, "powerVolts" double precision[], "powerPhase" varchar(8), "restroomCount" integer,
-- "restroomKind" varchar(8), "officeSf" double precision, "warehouseSf" double precision.
-- Additive only: nothing is dropped, renamed, deleted or rewritten; "specs" stays exactly as it is (rule 5). The row policy
-- "deals_tenant" covers the new columns. Safe to run twice: every copy fills only an empty column.
-- What is copied, by SQL type tests only: a figure only where it is a number above 0 (a count rounded to a whole number, as
-- the specs were kept), a kind only where it is one of its list, the voltages only where every one is a number above 0.
-- The doors of one kind are summed into that kind's column. The last statement counts every part that did not land in its
-- typed home (a kind kept in words before the kinds were typed, a voltage kept as words, a key no column has) and stops the
-- release unless there are none.
--
-- PART 2: THE DEAL'S STAGE LIST, TYPED. "deals"."stageTrack" kept the deal's place on its own kind's stage list and what is
-- kept with it as one JSON value. Its single parts become typed columns of the deal's row; its moves, its showings (and who
-- attends each) and his earlier statuses become rows of their own (server/verticals/realestate/dealTrackStore.ts, contracts
-- entities/dealTrack.ts).
-- Added on "deals" (all NULLABLE): "trackStage" varchar(32), "trackClosedFrom" varchar(20), "agreementReadUploadId" integer,
-- "agreementReadFileName" text, "agreementReadAt" timestamptz, "agreementReadScanned" boolean, "statusSaid" text,
-- "statusSaidAt" timestamptz, "letDealId", "tiedListingId", "lostToDealId" integer REFERENCES "deals"("id"), "titleFrom"
-- varchar(16), "titleFollowedFrom" text, "titleFollowedTo" text, "titleFollowedAt" timestamptz.
-- Added tables: "dealStageMoves" (dealId REFERENCES "deals"("id"), position, stage, at, reason, by), "dealShowings" (dealId
-- REFERENCES "deals"("id"), position, showingNo, status, at, day, recordedOn, feedback, appointmentId), "dealShowingAttendees"
-- (showingId REFERENCES "dealShowings"("id"), position, contactId REFERENCES "customers"("id"), name), "dealStatusHistory"
-- (dealId REFERENCES "deals"("id"), position, said, at, until); each with removedAt, createdAt, its unique place, its business
-- index and its row policy. "stageTrack" stays exactly as it is (rule 5).
-- What is copied, by SQL type tests only: words as words; a #id only where it is a whole number of a deal (or contact) on file;
-- a day only where it is a real calendar day; a moment only where it is ISO text of a real day and time; a choice only where
-- it is one of its list (who moved it: claude, owner, deal; a showing: held, booked, cancelled, no_show; the name: client_area).
-- A list's rows are copied only for a deal with none yet. The last statement counts every part that did not land.
-- The one command: npx tsx scripts/db-migrate.ts --only 0052_deal_values
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "spaceType" varchar(16);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "clearHeightFt" double precision;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "spaceDoorsDockHigh" integer;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "spaceDoorsGradeLevel" integer;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "spaceDoorsDriveIn" integer;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "spaceDoorsRail" integer;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "spaceDoorsKindNotSaid" integer;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "parkingSpaces" integer;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "powerAmps" double precision;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "powerVolts" double precision[];
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "powerPhase" varchar(8);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "restroomCount" integer;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "restroomKind" varchar(8);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "officeSf" double precision;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "warehouseSf" double precision;
--> statement-breakpoint
UPDATE "deals" SET "spaceType" = "specs"->>'spaceType' WHERE "spaceType" IS NULL AND jsonb_typeof("specs") = 'object' AND ("specs"->>'spaceType') IN ('office', 'industrial', 'retail', 'flex', 'multifamily', 'land');
--> statement-breakpoint
UPDATE "deals" SET "clearHeightFt" = ("specs"->>'clearHeightFt')::float8 WHERE "clearHeightFt" IS NULL AND jsonb_typeof("specs") = 'object' AND (CASE WHEN jsonb_typeof("specs"->'clearHeightFt') = 'number' THEN ("specs"->>'clearHeightFt')::float8 > 0 ELSE false END);
--> statement-breakpoint
UPDATE "deals" SET "parkingSpaces" = round(("specs"->>'parkingSpaces')::numeric)::int WHERE "parkingSpaces" IS NULL AND jsonb_typeof("specs") = 'object' AND (CASE WHEN jsonb_typeof("specs"->'parkingSpaces') = 'number' THEN ("specs"->>'parkingSpaces')::float8 > 0 AND ("specs"->>'parkingSpaces')::float8 < 2147483647 ELSE false END);
--> statement-breakpoint
UPDATE "deals" SET "officeSf" = ("specs"->>'officeSf')::float8 WHERE "officeSf" IS NULL AND jsonb_typeof("specs") = 'object' AND (CASE WHEN jsonb_typeof("specs"->'officeSf') = 'number' THEN ("specs"->>'officeSf')::float8 > 0 ELSE false END);
--> statement-breakpoint
UPDATE "deals" SET "warehouseSf" = ("specs"->>'warehouseSf')::float8 WHERE "warehouseSf" IS NULL AND jsonb_typeof("specs") = 'object' AND (CASE WHEN jsonb_typeof("specs"->'warehouseSf') = 'number' THEN ("specs"->>'warehouseSf')::float8 > 0 ELSE false END);
--> statement-breakpoint
UPDATE "deals" SET "powerAmps" = ("specs"->'power'->>'amps')::float8 WHERE "powerAmps" IS NULL AND jsonb_typeof("specs") = 'object' AND jsonb_typeof("specs"->'power') = 'object' AND (CASE WHEN jsonb_typeof("specs"->'power'->'amps') = 'number' THEN ("specs"->'power'->>'amps')::float8 > 0 ELSE false END);
--> statement-breakpoint
UPDATE "deals" SET "powerPhase" = "specs"->'power'->>'phase' WHERE "powerPhase" IS NULL AND jsonb_typeof("specs") = 'object' AND jsonb_typeof("specs"->'power') = 'object' AND ("specs"->'power'->>'phase') IN ('single', 'three');
--> statement-breakpoint
UPDATE "deals" SET "powerVolts" = ARRAY(SELECT (v #>> '{}')::float8 FROM jsonb_array_elements("specs"->'power'->'volts') WITH ORDINALITY x(v, n) ORDER BY n)
WHERE "powerVolts" IS NULL AND jsonb_typeof("specs") = 'object' AND jsonb_typeof("specs"->'power') = 'object' AND jsonb_typeof("specs"->'power'->'volts') = 'array'
  AND jsonb_array_length("specs"->'power'->'volts') > 0
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("specs"->'power'->'volts') v WHERE jsonb_typeof(v) <> 'number' OR (CASE WHEN jsonb_typeof(v) = 'number' THEN (v #>> '{}')::float8 <= 0 ELSE true END));
--> statement-breakpoint
UPDATE "deals" SET "restroomCount" = round(("specs"->'restrooms'->>'count')::numeric)::int WHERE "restroomCount" IS NULL AND jsonb_typeof("specs") = 'object' AND jsonb_typeof("specs"->'restrooms') = 'object' AND (CASE WHEN jsonb_typeof("specs"->'restrooms'->'count') = 'number' THEN ("specs"->'restrooms'->>'count')::float8 > 0 AND ("specs"->'restrooms'->>'count')::float8 < 2147483647 ELSE false END);
--> statement-breakpoint
UPDATE "deals" SET "restroomKind" = "specs"->'restrooms'->>'kind' WHERE "restroomKind" IS NULL AND "restroomCount" IS NOT NULL AND jsonb_typeof("specs") = 'object' AND jsonb_typeof("specs"->'restrooms') = 'object' AND ("specs"->'restrooms'->>'kind') IN ('private', 'shared', 'ada');
--> statement-breakpoint
UPDATE "deals" d SET "spaceDoorsDockHigh" = s.n FROM (SELECT x."id", sum(round((e->>'count')::numeric))::int AS n FROM "deals" x, jsonb_array_elements(CASE WHEN jsonb_typeof(x."specs") = 'object' AND jsonb_typeof(x."specs"->'doors') = 'array' THEN x."specs"->'doors' ELSE '[]'::jsonb END) e WHERE jsonb_typeof(e) = 'object' AND e->>'kind' = 'dock_high' AND (CASE WHEN jsonb_typeof(e->'count') = 'number' THEN (e->>'count')::float8 > 0 AND (e->>'count')::float8 < 2147483647 ELSE false END) GROUP BY x."id") s WHERE d."id" = s."id" AND d."spaceDoorsDockHigh" IS NULL;
--> statement-breakpoint
UPDATE "deals" d SET "spaceDoorsGradeLevel" = s.n FROM (SELECT x."id", sum(round((e->>'count')::numeric))::int AS n FROM "deals" x, jsonb_array_elements(CASE WHEN jsonb_typeof(x."specs") = 'object' AND jsonb_typeof(x."specs"->'doors') = 'array' THEN x."specs"->'doors' ELSE '[]'::jsonb END) e WHERE jsonb_typeof(e) = 'object' AND e->>'kind' = 'grade_level' AND (CASE WHEN jsonb_typeof(e->'count') = 'number' THEN (e->>'count')::float8 > 0 AND (e->>'count')::float8 < 2147483647 ELSE false END) GROUP BY x."id") s WHERE d."id" = s."id" AND d."spaceDoorsGradeLevel" IS NULL;
--> statement-breakpoint
UPDATE "deals" d SET "spaceDoorsDriveIn" = s.n FROM (SELECT x."id", sum(round((e->>'count')::numeric))::int AS n FROM "deals" x, jsonb_array_elements(CASE WHEN jsonb_typeof(x."specs") = 'object' AND jsonb_typeof(x."specs"->'doors') = 'array' THEN x."specs"->'doors' ELSE '[]'::jsonb END) e WHERE jsonb_typeof(e) = 'object' AND e->>'kind' = 'drive_in' AND (CASE WHEN jsonb_typeof(e->'count') = 'number' THEN (e->>'count')::float8 > 0 AND (e->>'count')::float8 < 2147483647 ELSE false END) GROUP BY x."id") s WHERE d."id" = s."id" AND d."spaceDoorsDriveIn" IS NULL;
--> statement-breakpoint
UPDATE "deals" d SET "spaceDoorsRail" = s.n FROM (SELECT x."id", sum(round((e->>'count')::numeric))::int AS n FROM "deals" x, jsonb_array_elements(CASE WHEN jsonb_typeof(x."specs") = 'object' AND jsonb_typeof(x."specs"->'doors') = 'array' THEN x."specs"->'doors' ELSE '[]'::jsonb END) e WHERE jsonb_typeof(e) = 'object' AND e->>'kind' = 'rail' AND (CASE WHEN jsonb_typeof(e->'count') = 'number' THEN (e->>'count')::float8 > 0 AND (e->>'count')::float8 < 2147483647 ELSE false END) GROUP BY x."id") s WHERE d."id" = s."id" AND d."spaceDoorsRail" IS NULL;
--> statement-breakpoint
UPDATE "deals" d SET "spaceDoorsKindNotSaid" = s.n FROM (SELECT x."id", sum(round((e->>'count')::numeric))::int AS n FROM "deals" x, jsonb_array_elements(CASE WHEN jsonb_typeof(x."specs") = 'object' AND jsonb_typeof(x."specs"->'doors') = 'array' THEN x."specs"->'doors' ELSE '[]'::jsonb END) e WHERE jsonb_typeof(e) = 'object' AND (NOT (e ? 'kind') OR jsonb_typeof(e->'kind') = 'null') AND (CASE WHEN jsonb_typeof(e->'count') = 'number' THEN (e->>'count')::float8 > 0 AND (e->>'count')::float8 < 2147483647 ELSE false END) GROUP BY x."id") s WHERE d."id" = s."id" AND d."spaceDoorsKindNotSaid" IS NULL;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "trackStage" varchar(32);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "trackClosedFrom" varchar(20);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "agreementReadUploadId" integer;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "agreementReadFileName" text;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "agreementReadAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "agreementReadScanned" boolean;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "statusSaid" text;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "statusSaidAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "letDealId" integer REFERENCES "deals"("id");
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "tiedListingId" integer REFERENCES "deals"("id");
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "lostToDealId" integer REFERENCES "deals"("id");
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "titleFrom" varchar(16);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "titleFollowedFrom" text;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "titleFollowedTo" text;
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "titleFollowedAt" timestamp with time zone;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dealStageMoves" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "dealId" integer NOT NULL REFERENCES "deals"("id"),
  "position" integer NOT NULL,
  "stage" varchar(32) NOT NULL,
  "at" timestamp with time zone,
  "reason" text NOT NULL,
  "by" varchar(8) NOT NULL,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deal_stage_moves_deal_position_uq" ON "dealStageMoves" USING btree ("dealId","position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deal_stage_moves_business_idx" ON "dealStageMoves" USING btree ("businessId");
--> statement-breakpoint
ALTER TABLE "dealStageMoves" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "dealStageMoves" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "dealStageMoves_tenant" ON "dealStageMoves";
--> statement-breakpoint
CREATE POLICY "dealStageMoves_tenant" ON "dealStageMoves" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dealShowings" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "dealId" integer NOT NULL REFERENCES "deals"("id"),
  "position" integer NOT NULL,
  "showingNo" integer NOT NULL,
  "status" varchar(10) NOT NULL,
  "at" timestamp with time zone,
  "day" date,
  "recordedOn" date NOT NULL,
  "feedback" text,
  "appointmentId" integer,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deal_showings_deal_position_uq" ON "dealShowings" USING btree ("dealId","position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deal_showings_business_idx" ON "dealShowings" USING btree ("businessId");
--> statement-breakpoint
ALTER TABLE "dealShowings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "dealShowings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "dealShowings_tenant" ON "dealShowings";
--> statement-breakpoint
CREATE POLICY "dealShowings_tenant" ON "dealShowings" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deal_showings_appointment_idx" ON "dealShowings" USING btree ("businessId","appointmentId");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dealShowingAttendees" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "showingId" integer NOT NULL REFERENCES "dealShowings"("id"),
  "position" integer NOT NULL,
  "contactId" integer NOT NULL REFERENCES "customers"("id"),
  "name" text NOT NULL,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deal_showing_attendees_showing_position_uq" ON "dealShowingAttendees" USING btree ("showingId","position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deal_showing_attendees_business_idx" ON "dealShowingAttendees" USING btree ("businessId");
--> statement-breakpoint
ALTER TABLE "dealShowingAttendees" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "dealShowingAttendees" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "dealShowingAttendees_tenant" ON "dealShowingAttendees";
--> statement-breakpoint
CREATE POLICY "dealShowingAttendees_tenant" ON "dealShowingAttendees" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "dealStatusHistory" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "dealId" integer NOT NULL REFERENCES "deals"("id"),
  "position" integer NOT NULL,
  "said" text NOT NULL,
  "at" timestamp with time zone,
  "until" timestamp with time zone,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deal_status_history_deal_position_uq" ON "dealStatusHistory" USING btree ("dealId","position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deal_status_history_business_idx" ON "dealStatusHistory" USING btree ("businessId");
--> statement-breakpoint
ALTER TABLE "dealStatusHistory" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "dealStatusHistory" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "dealStatusHistory_tenant" ON "dealStatusHistory";
--> statement-breakpoint
CREATE POLICY "dealStatusHistory_tenant" ON "dealStatusHistory" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
UPDATE "deals" d SET "trackStage" = d."stageTrack"->>'stage' WHERE jsonb_typeof(d."stageTrack") = 'object' AND "trackStage" IS NULL AND jsonb_typeof(d."stageTrack"->'stage') = 'string' AND btrim(d."stageTrack"->>'stage') <> '' AND length(d."stageTrack"->>'stage') <= 32;
--> statement-breakpoint
UPDATE "deals" d SET "trackClosedFrom" = d."stageTrack"->>'closedFrom' WHERE jsonb_typeof(d."stageTrack") = 'object' AND "trackClosedFrom" IS NULL AND jsonb_typeof(d."stageTrack"->'closedFrom') = 'string' AND btrim(d."stageTrack"->>'closedFrom') <> '' AND length(d."stageTrack"->>'closedFrom') <= 20;
--> statement-breakpoint
UPDATE "deals" d SET "agreementReadUploadId" = (d."stageTrack"->'agreementRead'->>'uploadId')::int, "agreementReadFileName" = COALESCE((CASE WHEN jsonb_typeof(d."stageTrack"->'agreementRead'->'fileName') = 'string' THEN d."stageTrack"->'agreementRead'->'fileName' #>> '{}' END), ''),
  "agreementReadAt" = CASE WHEN (CASE WHEN (d."stageTrack"->'agreementRead'->>'at') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || 'T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?(Z|[+-]([01][0-9]|2[0-3]):?[0-5][0-9])$') THEN to_char(make_date(substr(d."stageTrack"->'agreementRead'->>'at', 1, 4)::int, substr(d."stageTrack"->'agreementRead'->>'at', 6, 2)::int, 1) + (substr(d."stageTrack"->'agreementRead'->>'at', 9, 2)::int - 1), 'YYYY-MM-DD') = substr(d."stageTrack"->'agreementRead'->>'at', 1, 10) ELSE false END) THEN (d."stageTrack"->'agreementRead'->>'at')::timestamptz END,
  "agreementReadScanned" = (jsonb_typeof(d."stageTrack"->'agreementRead'->'scanned') = 'boolean' AND (d."stageTrack"->'agreementRead'->>'scanned')::boolean) WHERE jsonb_typeof(d."stageTrack") = 'object' AND "agreementReadUploadId" IS NULL AND jsonb_typeof(d."stageTrack"->'agreementRead') = 'object' AND (jsonb_typeof(d."stageTrack"->'agreementRead'->'uploadId') = 'number' AND (d."stageTrack"->'agreementRead'->'uploadId' #>> '{}') ~ '^[1-9][0-9]{0,8}$');
--> statement-breakpoint
UPDATE "deals" d SET "statusSaid" = d."stageTrack"->'status'->>'said', "statusSaidAt" = CASE WHEN (CASE WHEN (d."stageTrack"->'status'->>'at') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || 'T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?(Z|[+-]([01][0-9]|2[0-3]):?[0-5][0-9])$') THEN to_char(make_date(substr(d."stageTrack"->'status'->>'at', 1, 4)::int, substr(d."stageTrack"->'status'->>'at', 6, 2)::int, 1) + (substr(d."stageTrack"->'status'->>'at', 9, 2)::int - 1), 'YYYY-MM-DD') = substr(d."stageTrack"->'status'->>'at', 1, 10) ELSE false END) THEN (d."stageTrack"->'status'->>'at')::timestamptz END WHERE jsonb_typeof(d."stageTrack") = 'object' AND "statusSaid" IS NULL AND jsonb_typeof(d."stageTrack"->'status') = 'object' AND jsonb_typeof(d."stageTrack"->'status'->'said') = 'string' AND btrim(d."stageTrack"->'status'->>'said') <> '';
--> statement-breakpoint
UPDATE "deals" d SET "letDealId" = (d."stageTrack"->>'letDealId')::int WHERE jsonb_typeof(d."stageTrack") = 'object' AND "letDealId" IS NULL AND (jsonb_typeof(d."stageTrack"->'letDealId') = 'number' AND (d."stageTrack"->'letDealId' #>> '{}') ~ '^[1-9][0-9]{0,8}$') AND EXISTS (SELECT 1 FROM "deals" o WHERE o."id" = (d."stageTrack"->>'letDealId')::int AND o."businessId" = d."businessId");
--> statement-breakpoint
UPDATE "deals" d SET "tiedListingId" = (d."stageTrack"->>'listingId')::int WHERE jsonb_typeof(d."stageTrack") = 'object' AND "tiedListingId" IS NULL AND (jsonb_typeof(d."stageTrack"->'listingId') = 'number' AND (d."stageTrack"->'listingId' #>> '{}') ~ '^[1-9][0-9]{0,8}$') AND EXISTS (SELECT 1 FROM "deals" o WHERE o."id" = (d."stageTrack"->>'listingId')::int AND o."businessId" = d."businessId");
--> statement-breakpoint
UPDATE "deals" d SET "lostToDealId" = (d."stageTrack"->>'lostToDealId')::int WHERE jsonb_typeof(d."stageTrack") = 'object' AND "lostToDealId" IS NULL AND (jsonb_typeof(d."stageTrack"->'lostToDealId') = 'number' AND (d."stageTrack"->'lostToDealId' #>> '{}') ~ '^[1-9][0-9]{0,8}$') AND EXISTS (SELECT 1 FROM "deals" o WHERE o."id" = (d."stageTrack"->>'lostToDealId')::int AND o."businessId" = d."businessId");
--> statement-breakpoint
UPDATE "deals" d SET "titleFrom" = 'client_area' WHERE jsonb_typeof(d."stageTrack") = 'object' AND "titleFrom" IS NULL AND d."stageTrack"->>'titleFrom' = 'client_area';
--> statement-breakpoint
UPDATE "deals" d SET "titleFollowedFrom" = d."stageTrack"->'titleFollowedAddress'->>'from', "titleFollowedTo" = d."stageTrack"->'titleFollowedAddress'->>'to', "titleFollowedAt" = CASE WHEN (CASE WHEN (d."stageTrack"->'titleFollowedAddress'->>'at') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || 'T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?(Z|[+-]([01][0-9]|2[0-3]):?[0-5][0-9])$') THEN to_char(make_date(substr(d."stageTrack"->'titleFollowedAddress'->>'at', 1, 4)::int, substr(d."stageTrack"->'titleFollowedAddress'->>'at', 6, 2)::int, 1) + (substr(d."stageTrack"->'titleFollowedAddress'->>'at', 9, 2)::int - 1), 'YYYY-MM-DD') = substr(d."stageTrack"->'titleFollowedAddress'->>'at', 1, 10) ELSE false END) THEN (d."stageTrack"->'titleFollowedAddress'->>'at')::timestamptz END WHERE jsonb_typeof(d."stageTrack") = 'object' AND "titleFollowedFrom" IS NULL AND jsonb_typeof(d."stageTrack"->'titleFollowedAddress') = 'object' AND jsonb_typeof(d."stageTrack"->'titleFollowedAddress'->'from') = 'string' AND jsonb_typeof(d."stageTrack"->'titleFollowedAddress'->'to') = 'string';
--> statement-breakpoint
INSERT INTO "dealStageMoves" ("businessId", "dealId", "position", "stage", "at", "reason", "by")
SELECT d."businessId", d."id", (e.n - 1)::int, e.v->>'stage', CASE WHEN (CASE WHEN (e.v->>'at') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || 'T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?(Z|[+-]([01][0-9]|2[0-3]):?[0-5][0-9])$') THEN to_char(make_date(substr(e.v->>'at', 1, 4)::int, substr(e.v->>'at', 6, 2)::int, 1) + (substr(e.v->>'at', 9, 2)::int - 1), 'YYYY-MM-DD') = substr(e.v->>'at', 1, 10) ELSE false END) THEN (e.v->>'at')::timestamptz END, COALESCE((CASE WHEN jsonb_typeof(e.v->'reason') = 'string' THEN e.v->'reason' #>> '{}' END), ''), e.v->>'by'
FROM "deals" d, jsonb_array_elements(CASE WHEN jsonb_typeof(d."stageTrack") = 'object' AND jsonb_typeof(d."stageTrack"->'history') = 'array' THEN d."stageTrack"->'history' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'object' AND jsonb_typeof(e.v->'stage') = 'string' AND length(e.v->>'stage') <= 32 AND (e.v->>'by') IN ('claude', 'owner', 'deal')
  AND NOT EXISTS (SELECT 1 FROM "dealStageMoves" x WHERE x."dealId" = d."id")
ON CONFLICT ("dealId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "dealShowings" ("businessId", "dealId", "position", "showingNo", "status", "at", "day", "recordedOn", "feedback", "appointmentId")
SELECT d."businessId", d."id", (e.n - 1)::int, (e.v->>'id')::int, e.v->>'status', CASE WHEN (CASE WHEN (e.v->>'at') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || 'T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?(Z|[+-]([01][0-9]|2[0-3]):?[0-5][0-9])$') THEN to_char(make_date(substr(e.v->>'at', 1, 4)::int, substr(e.v->>'at', 6, 2)::int, 1) + (substr(e.v->>'at', 9, 2)::int - 1), 'YYYY-MM-DD') = substr(e.v->>'at', 1, 10) ELSE false END) THEN (e.v->>'at')::timestamptz END,
  CASE WHEN (CASE WHEN (e.v->>'day') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || '$') THEN to_char(make_date(substr(e.v->>'day', 1, 4)::int, substr(e.v->>'day', 6, 2)::int, 1) + (substr(e.v->>'day', 9, 2)::int - 1), 'YYYY-MM-DD') = (e.v->>'day') ELSE false END) THEN (e.v->>'day')::date END, (e.v->>'on')::date, (CASE WHEN jsonb_typeof(e.v->'feedback') = 'string' THEN e.v->'feedback' #>> '{}' END),
  CASE WHEN (jsonb_typeof(e.v->'appointmentId') = 'number' AND (e.v->'appointmentId' #>> '{}') ~ '^[1-9][0-9]{0,8}$') THEN (e.v->>'appointmentId')::int END
FROM "deals" d, jsonb_array_elements(CASE WHEN jsonb_typeof(d."stageTrack") = 'object' AND jsonb_typeof(d."stageTrack"->'showings') = 'array' THEN d."stageTrack"->'showings' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'object' AND (jsonb_typeof(e.v->'id') = 'number' AND (e.v->'id' #>> '{}') ~ '^[1-9][0-9]{0,8}$') AND (e.v->>'status') IN ('held', 'booked', 'cancelled', 'no_show') AND jsonb_typeof(e.v->'on') = 'string' AND (CASE WHEN (e.v->>'on') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || '$') THEN to_char(make_date(substr(e.v->>'on', 1, 4)::int, substr(e.v->>'on', 6, 2)::int, 1) + (substr(e.v->>'on', 9, 2)::int - 1), 'YYYY-MM-DD') = (e.v->>'on') ELSE false END)
  AND NOT EXISTS (SELECT 1 FROM "dealShowings" x WHERE x."dealId" = d."id")
ON CONFLICT ("dealId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "dealShowingAttendees" ("businessId", "showingId", "position", "contactId", "name")
SELECT d."businessId", s."id", (a.n - 1)::int, (a.v->>'contactId')::int, a.v->>'name'
FROM "deals" d, jsonb_array_elements(CASE WHEN jsonb_typeof(d."stageTrack") = 'object' AND jsonb_typeof(d."stageTrack"->'showings') = 'array' THEN d."stageTrack"->'showings' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n), "dealShowings" s,
  jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'attendees') = 'array' THEN e.v->'attendees' ELSE '[]'::jsonb END) WITH ORDINALITY a(v, n)
WHERE s."dealId" = d."id" AND s."position" = (e.n - 1)::int AND jsonb_typeof(a.v) = 'object' AND (jsonb_typeof(a.v->'contactId') = 'number' AND (a.v->'contactId' #>> '{}') ~ '^[1-9][0-9]{0,8}$') AND jsonb_typeof(a.v->'name') = 'string'
  AND EXISTS (SELECT 1 FROM "customers" c WHERE c."id" = (a.v->>'contactId')::int AND c."businessId" = d."businessId")
  AND NOT EXISTS (SELECT 1 FROM "dealShowingAttendees" x WHERE x."showingId" = s."id")
ON CONFLICT ("showingId", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "dealStatusHistory" ("businessId", "dealId", "position", "said", "at", "until")
SELECT d."businessId", d."id", (e.n - 1)::int, e.v->>'said', CASE WHEN (CASE WHEN (e.v->>'at') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || 'T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?(Z|[+-]([01][0-9]|2[0-3]):?[0-5][0-9])$') THEN to_char(make_date(substr(e.v->>'at', 1, 4)::int, substr(e.v->>'at', 6, 2)::int, 1) + (substr(e.v->>'at', 9, 2)::int - 1), 'YYYY-MM-DD') = substr(e.v->>'at', 1, 10) ELSE false END) THEN (e.v->>'at')::timestamptz END, CASE WHEN (CASE WHEN (e.v->>'until') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || 'T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?(Z|[+-]([01][0-9]|2[0-3]):?[0-5][0-9])$') THEN to_char(make_date(substr(e.v->>'until', 1, 4)::int, substr(e.v->>'until', 6, 2)::int, 1) + (substr(e.v->>'until', 9, 2)::int - 1), 'YYYY-MM-DD') = substr(e.v->>'until', 1, 10) ELSE false END) THEN (e.v->>'until')::timestamptz END
FROM "deals" d, jsonb_array_elements(CASE WHEN jsonb_typeof(d."stageTrack") = 'object' AND jsonb_typeof(d."stageTrack"->'statusHistory') = 'array' THEN d."stageTrack"->'statusHistory' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'object' AND jsonb_typeof(e.v->'said') = 'string'
  AND NOT EXISTS (SELECT 1 FROM "dealStatusHistory" x WHERE x."dealId" = d."id")
ON CONFLICT ("dealId", "position") DO NOTHING;
--> statement-breakpoint
DO $$
DECLARE
  r record;
  n integer;
  total integer := 0;
BEGIN
  n := 0;
  FOR r IN
    -- each top-level part of the specs whose typed column is empty, or a key no column has
    SELECT d."id", e.key, e.value FROM "deals" d, jsonb_each(CASE WHEN jsonb_typeof(d."specs") = 'object' THEN d."specs" ELSE '{}'::jsonb END) e
    WHERE NOT (jsonb_typeof(e.value) = 'null' OR e.value = '{}'::jsonb OR e.value = '[]'::jsonb OR (jsonb_typeof(e.value) = 'string' AND btrim(e.value #>> '{}') = ''))
      AND e.key NOT IN ('doors', 'power', 'restrooms')
      AND (CASE e.key WHEN 'spaceType' THEN d."spaceType" IS NULL WHEN 'clearHeightFt' THEN d."clearHeightFt" IS NULL WHEN 'parkingSpaces' THEN d."parkingSpaces" IS NULL
             WHEN 'officeSf' THEN d."officeSf" IS NULL WHEN 'warehouseSf' THEN d."warehouseSf" IS NULL ELSE true END)
    UNION ALL
    -- a door whose kind is none of the list, whose count is no number above 0, or whose kind's column is empty
    SELECT d."id", 'doors[' || (e.n - 1) || ']', e.v FROM "deals" d, jsonb_array_elements(CASE WHEN jsonb_typeof(d."specs") = 'object' AND jsonb_typeof(d."specs"->'doors') = 'array' THEN d."specs"->'doors' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE jsonb_typeof(e.v) <> 'null' AND (
      jsonb_typeof(e.v) <> 'object'
      OR NOT (CASE WHEN jsonb_typeof(e.v->'count') = 'number' THEN (e.v->>'count')::float8 > 0 AND (e.v->>'count')::float8 < 2147483647 ELSE false END)
      OR (CASE WHEN NOT (e.v ? 'kind') OR jsonb_typeof(e.v->'kind') = 'null' THEN d."spaceDoorsKindNotSaid" IS NULL
               WHEN e.v->>'kind' = 'dock_high' THEN d."spaceDoorsDockHigh" IS NULL WHEN e.v->>'kind' = 'grade_level' THEN d."spaceDoorsGradeLevel" IS NULL
               WHEN e.v->>'kind' = 'drive_in' THEN d."spaceDoorsDriveIn" IS NULL WHEN e.v->>'kind' = 'rail' THEN d."spaceDoorsRail" IS NULL ELSE true END))
    UNION ALL
    -- doors kept as something other than a list
    SELECT d."id", 'doors', d."specs"->'doors' FROM "deals" d WHERE jsonb_typeof(d."specs") = 'object' AND jsonb_typeof(d."specs"->'doors') NOT IN ('array', 'null')
    UNION ALL
    -- each part of the power whose typed column is empty (a voltage kept as words included), or the power kept as no object
    SELECT d."id", 'power.' || e.key, e.value FROM "deals" d, jsonb_each(CASE WHEN jsonb_typeof(d."specs") = 'object' AND jsonb_typeof(d."specs"->'power') = 'object' THEN d."specs"->'power' ELSE '{}'::jsonb END) e
    WHERE NOT (jsonb_typeof(e.value) = 'null' OR e.value = '[]'::jsonb OR (jsonb_typeof(e.value) = 'string' AND btrim(e.value #>> '{}') = ''))
      AND (CASE e.key WHEN 'amps' THEN d."powerAmps" IS NULL WHEN 'volts' THEN d."powerVolts" IS NULL WHEN 'phase' THEN d."powerPhase" IS NULL ELSE true END)
    UNION ALL
    SELECT d."id", 'power', d."specs"->'power' FROM "deals" d WHERE jsonb_typeof(d."specs") = 'object' AND jsonb_typeof(d."specs"->'power') NOT IN ('object', 'null')
    UNION ALL
    -- the restrooms: a count or a kind that did not land, a key no column has, or restrooms kept as no object
    SELECT d."id", 'restrooms.' || e.key, e.value FROM "deals" d, jsonb_each(CASE WHEN jsonb_typeof(d."specs") = 'object' AND jsonb_typeof(d."specs"->'restrooms') = 'object' THEN d."specs"->'restrooms' ELSE '{}'::jsonb END) e
    WHERE NOT (jsonb_typeof(e.value) = 'null' OR (jsonb_typeof(e.value) = 'string' AND btrim(e.value #>> '{}') = ''))
      AND (CASE e.key WHEN 'count' THEN d."restroomCount" IS NULL WHEN 'kind' THEN d."restroomKind" IS NULL ELSE true END)
    UNION ALL
    SELECT d."id", 'restrooms', d."specs"->'restrooms' FROM "deals" d WHERE jsonb_typeof(d."specs") = 'object' AND jsonb_typeof(d."specs"->'restrooms') NOT IN ('object', 'null')
    UNION ALL
    SELECT d."id", '(whole)', d."specs" FROM "deals" d WHERE d."specs" IS NOT NULL AND jsonb_typeof(d."specs") NOT IN ('object', 'null')
  LOOP
    RAISE NOTICE 'leftover deals.specs #%: % = %', r."id", r.key, r.value::text;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'deals.specs: % leftover', n;
  total := total + n;
  n := 0;
  FOR r IN 
    SELECT d."id", k.key AS what, k.value AS v FROM "deals" d, jsonb_each(CASE WHEN jsonb_typeof(d."stageTrack") = 'object' THEN d."stageTrack" ELSE '{}'::jsonb END) k
    WHERE NOT (k.value IS NULL OR jsonb_typeof(k.value) = 'null' OR (jsonb_typeof(k.value) = 'string' AND btrim(k.value #>> '{}') = '') OR k.value = '[]'::jsonb OR k.value = '{}'::jsonb) AND (CASE k.key
      WHEN 'stage' THEN d."trackStage" IS NULL
      WHEN 'closedFrom' THEN d."trackClosedFrom" IS NULL
      WHEN 'agreementRead' THEN d."agreementReadUploadId" IS NULL OR (NOT (k.value->'at' IS NULL OR jsonb_typeof(k.value->'at') = 'null' OR (jsonb_typeof(k.value->'at') = 'string' AND btrim(k.value->'at' #>> '{}') = '') OR k.value->'at' = '[]'::jsonb OR k.value->'at' = '{}'::jsonb) AND d."agreementReadAt" IS NULL)
        OR EXISTS (SELECT 1 FROM jsonb_object_keys(CASE WHEN jsonb_typeof(k.value) = 'object' THEN k.value ELSE '{}'::jsonb END) q WHERE q NOT IN ('uploadId', 'fileName', 'at', 'scanned'))
      WHEN 'status' THEN d."statusSaid" IS NULL OR (NOT (k.value->'at' IS NULL OR jsonb_typeof(k.value->'at') = 'null' OR (jsonb_typeof(k.value->'at') = 'string' AND btrim(k.value->'at' #>> '{}') = '') OR k.value->'at' = '[]'::jsonb OR k.value->'at' = '{}'::jsonb) AND d."statusSaidAt" IS NULL)
      WHEN 'letDealId' THEN d."letDealId" IS NULL
      WHEN 'listingId' THEN d."tiedListingId" IS NULL
      WHEN 'lostToDealId' THEN d."lostToDealId" IS NULL
      WHEN 'titleFrom' THEN d."titleFrom" IS NULL
      WHEN 'titleFollowedAddress' THEN d."titleFollowedFrom" IS NULL OR (NOT (k.value->'at' IS NULL OR jsonb_typeof(k.value->'at') = 'null' OR (jsonb_typeof(k.value->'at') = 'string' AND btrim(k.value->'at' #>> '{}') = '') OR k.value->'at' = '[]'::jsonb OR k.value->'at' = '{}'::jsonb) AND d."titleFollowedAt" IS NULL)
      WHEN 'history' THEN false WHEN 'showings' THEN false WHEN 'statusHistory' THEN false
      ELSE true END)
    UNION ALL
    SELECT d."id", 'history[' || (e.n - 1) || ']', e.v FROM "deals" d, jsonb_array_elements(CASE WHEN jsonb_typeof(d."stageTrack") = 'object' AND jsonb_typeof(d."stageTrack"->'history') = 'array' THEN d."stageTrack"->'history' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE NOT (e.v IS NULL OR jsonb_typeof(e.v) = 'null' OR (jsonb_typeof(e.v) = 'string' AND btrim(e.v #>> '{}') = '') OR e.v = '[]'::jsonb OR e.v = '{}'::jsonb) AND NOT EXISTS (SELECT 1 FROM "dealStageMoves" x WHERE x."dealId" = d."id" AND x."position" = (e.n - 1)::int
      AND NOT (NOT (e.v->'at' IS NULL OR jsonb_typeof(e.v->'at') = 'null' OR (jsonb_typeof(e.v->'at') = 'string' AND btrim(e.v->'at' #>> '{}') = '') OR e.v->'at' = '[]'::jsonb OR e.v->'at' = '{}'::jsonb) AND x."at" IS NULL))
    UNION ALL
    SELECT d."id", 'showings[' || (e.n - 1) || ']', e.v FROM "deals" d, jsonb_array_elements(CASE WHEN jsonb_typeof(d."stageTrack") = 'object' AND jsonb_typeof(d."stageTrack"->'showings') = 'array' THEN d."stageTrack"->'showings' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE NOT (e.v IS NULL OR jsonb_typeof(e.v) = 'null' OR (jsonb_typeof(e.v) = 'string' AND btrim(e.v #>> '{}') = '') OR e.v = '[]'::jsonb OR e.v = '{}'::jsonb) AND NOT EXISTS (SELECT 1 FROM "dealShowings" x WHERE x."dealId" = d."id" AND x."position" = (e.n - 1)::int
      AND NOT (NOT (e.v->'at' IS NULL OR jsonb_typeof(e.v->'at') = 'null' OR (jsonb_typeof(e.v->'at') = 'string' AND btrim(e.v->'at' #>> '{}') = '') OR e.v->'at' = '[]'::jsonb OR e.v->'at' = '{}'::jsonb) AND x."at" IS NULL) AND NOT (NOT (e.v->'day' IS NULL OR jsonb_typeof(e.v->'day') = 'null' OR (jsonb_typeof(e.v->'day') = 'string' AND btrim(e.v->'day' #>> '{}') = '') OR e.v->'day' = '[]'::jsonb OR e.v->'day' = '{}'::jsonb) AND x."day" IS NULL) AND NOT (NOT (e.v->'feedback' IS NULL OR jsonb_typeof(e.v->'feedback') = 'null' OR (jsonb_typeof(e.v->'feedback') = 'string' AND btrim(e.v->'feedback' #>> '{}') = '') OR e.v->'feedback' = '[]'::jsonb OR e.v->'feedback' = '{}'::jsonb) AND x."feedback" IS NULL)
      AND NOT (NOT (e.v->'appointmentId' IS NULL OR jsonb_typeof(e.v->'appointmentId') = 'null' OR (jsonb_typeof(e.v->'appointmentId') = 'string' AND btrim(e.v->'appointmentId' #>> '{}') = '') OR e.v->'appointmentId' = '[]'::jsonb OR e.v->'appointmentId' = '{}'::jsonb) AND x."appointmentId" IS NULL)
      AND NOT EXISTS (SELECT 1 FROM jsonb_object_keys(e.v) q WHERE q NOT IN ('id', 'status', 'at', 'day', 'on', 'feedback', 'appointmentId', 'attendees'))
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.v->'attendees') = 'array' THEN e.v->'attendees' ELSE '[]'::jsonb END) WITH ORDINALITY a(v, n)
        WHERE NOT EXISTS (SELECT 1 FROM "dealShowingAttendees" y WHERE y."showingId" = x."id" AND y."position" = (a.n - 1)::int)))
    UNION ALL
    SELECT d."id", 'statusHistory[' || (e.n - 1) || ']', e.v FROM "deals" d, jsonb_array_elements(CASE WHEN jsonb_typeof(d."stageTrack") = 'object' AND jsonb_typeof(d."stageTrack"->'statusHistory') = 'array' THEN d."stageTrack"->'statusHistory' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE NOT (e.v IS NULL OR jsonb_typeof(e.v) = 'null' OR (jsonb_typeof(e.v) = 'string' AND btrim(e.v #>> '{}') = '') OR e.v = '[]'::jsonb OR e.v = '{}'::jsonb) AND NOT EXISTS (SELECT 1 FROM "dealStatusHistory" x WHERE x."dealId" = d."id" AND x."position" = (e.n - 1)::int
      AND NOT (NOT (e.v->'at' IS NULL OR jsonb_typeof(e.v->'at') = 'null' OR (jsonb_typeof(e.v->'at') = 'string' AND btrim(e.v->'at' #>> '{}') = '') OR e.v->'at' = '[]'::jsonb OR e.v->'at' = '{}'::jsonb) AND x."at" IS NULL) AND NOT (NOT (e.v->'until' IS NULL OR jsonb_typeof(e.v->'until') = 'null' OR (jsonb_typeof(e.v->'until') = 'string' AND btrim(e.v->'until' #>> '{}') = '') OR e.v->'until' = '[]'::jsonb OR e.v->'until' = '{}'::jsonb) AND x."until" IS NULL))
    UNION ALL
    SELECT d."id", '(whole)', d."stageTrack" FROM "deals" d WHERE d."stageTrack" IS NOT NULL AND jsonb_typeof(d."stageTrack") NOT IN ('object', 'null')
  LOOP
    RAISE NOTICE 'leftover deals.stageTrack #%: % = %', r."id", r.what, r.v::text;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'deals.stageTrack: % leftover', n;
  total := total + n;
  IF total > 0 THEN
    RAISE EXCEPTION '0052_deal_values: % value(s) could not be typed (listed above); nothing was applied', total;
  END IF;
END $$;
