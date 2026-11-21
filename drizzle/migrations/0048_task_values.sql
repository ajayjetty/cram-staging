-- A TASK'S VALUES IN COLUMNS OF THEIR OWN (step 6, 10-19; the owner's rule 14: values are typed columns).
-- The task kept six JSON values: assetUrls, scheduledAction, outcome, record, briefSteps and recurrenceDaysOfWeek. Each value
-- they hold gets a typed column on "tasks" or a child table of its own, and the code writes and reads only those from now on.
-- Additive only: new NULLABLE columns on "tasks", four new tables, their indexes and row policies. Nothing is dropped,
-- renamed, deleted or rewritten; the JSON columns are left exactly as they are (rule 5). Safe to run twice: every copy fills
-- only an empty column or a missing child row, typed by SQL's own tests (a JSON number, a string, a day's shape, a choice of
-- its list).
--
-- Added to "tasks": attachedFileIds int[]; scheduledActionName, scheduledArgs (jsonb: the tool call's own arguments, a
-- document handed to the tool whole), scheduledCampaignId, scheduledSendMode, scheduledSendToAll, scheduledRecipientEmails
-- text[], scheduledRecipientPhones text[], scheduledMissionTitle, scheduledText, scheduledPlatform, scheduledCampaignType,
-- scheduledGoal, scheduledEventDate; outcomeStatus, outcomeDetail, outcomeAt; briefStepLines text[]; recurrenceWeekdays
-- int[]; outreachKind, outreachPlace, outreachRole, outreachSubject, outreachBody, outreachAt; releaseHeadline; documentId,
-- documentTitle, toName, toEmail; listingKey, replyBy; unit, rentAmount, rentPeriodLabel, propertyLabel; checkClient,
-- checkedAt.
-- New tables (each a child of "tasks"): outreachPeople, pressOutlets, sandboxFiles, brokerCheckListings.
-- A column map (recordKind columnMap) keeps its record as it is: it is the listings file's reading map, which stays as it is
-- (the owner's word on the file read), so it is not counted below.
--
-- The last statement counts every value that did not land in its typed home and stops the release when there is one.
--
-- The one command: npx tsx scripts/db-migrate.ts --only 0048_task_values

ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "attachedFileIds" integer[];
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledActionName" varchar(64);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledArgs" jsonb;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledCampaignId" integer;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledSendMode" varchar(8);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledSendToAll" boolean;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledRecipientEmails" text[];
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledRecipientPhones" text[];
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledMissionTitle" varchar(512);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledText" text;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledPlatform" varchar(32);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledCampaignType" varchar(16);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledGoal" text;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduledEventDate" varchar(40);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "outcomeStatus" varchar(24);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "outcomeDetail" text;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "outcomeAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "briefStepLines" text[];
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "recurrenceWeekdays" integer[];
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "outreachKind" text;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "outreachPlace" text;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "outreachRole" text;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "outreachSubject" text;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "outreachBody" text;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "outreachAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "releaseHeadline" text;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "documentId" integer;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "documentTitle" varchar(512);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "toName" varchar(255);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "toEmail" varchar(320);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "listingKey" varchar(255);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "replyBy" varchar(60);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "unit" varchar(160);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "rentAmount" double precision;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "rentPeriodLabel" varchar(160);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "propertyLabel" varchar(512);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "checkClient" varchar(255);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "checkedAt" timestamp with time zone;
--> statement-breakpoint
-- ===== The child tables =====
CREATE TABLE IF NOT EXISTS "outreachPeople" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "taskId" integer NOT NULL REFERENCES "tasks"("id"),
  "position" integer NOT NULL,
  "n" integer NOT NULL,
  "name" varchar(255) NOT NULL,
  "firstName" varchar(120) NOT NULL,
  "title" varchar(255),
  "company" varchar(255) NOT NULL,
  "website" varchar(512),
  "linkedin" varchar(512),
  "email" varchar(320) NOT NULL,
  "status" varchar(12) NOT NULL,
  "why" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "outreachPeople_task_position_uq" ON "outreachPeople" ("taskId", "position");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pressOutlets" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "taskId" integer NOT NULL REFERENCES "tasks"("id"),
  "position" integer NOT NULL,
  "name" varchar(255) NOT NULL,
  "email" varchar(320),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "pressOutlets_task_position_uq" ON "pressOutlets" ("taskId", "position");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sandboxFiles" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "taskId" integer NOT NULL REFERENCES "tasks"("id"),
  "position" integer NOT NULL,
  "fileKind" varchar(8) NOT NULL,
  "fileRef" integer NOT NULL,
  "providerFileId" varchar(255) NOT NULL,
  "expiresAt" timestamp with time zone NOT NULL,
  "sentAs" varchar(255),
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sandboxFiles_task_position_uq" ON "sandboxFiles" ("taskId", "position");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sandboxFiles_task_file_uq" ON "sandboxFiles" ("taskId", "fileKind", "fileRef");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "brokerCheckListings" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "taskId" integer NOT NULL REFERENCES "tasks"("id"),
  "position" integer NOT NULL,
  "listingKey" varchar(255) NOT NULL,
  "address" text NOT NULL,
  "broker" text NOT NULL,
  "draftId" varchar(128),
  "yours" boolean,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "brokerCheckListings_task_position_uq" ON "brokerCheckListings" ("taskId", "position");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "outreachPeople", "pressOutlets", "sandboxFiles", "brokerCheckListings" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "outreachPeople_id_seq", "pressOutlets_id_seq", "sandboxFiles_id_seq", "brokerCheckListings_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall, as every table of an account's own rows: only the account's own rows are seen or written.
ALTER TABLE "outreachPeople" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "outreachPeople" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "outreachPeople_tenant" ON "outreachPeople";
--> statement-breakpoint
CREATE POLICY "outreachPeople_tenant" ON "outreachPeople" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "pressOutlets" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "pressOutlets" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "pressOutlets_tenant" ON "pressOutlets";
--> statement-breakpoint
CREATE POLICY "pressOutlets_tenant" ON "pressOutlets" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "sandboxFiles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sandboxFiles" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "sandboxFiles_tenant" ON "sandboxFiles";
--> statement-breakpoint
CREATE POLICY "sandboxFiles_tenant" ON "sandboxFiles" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "brokerCheckListings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "brokerCheckListings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "brokerCheckListings_tenant" ON "brokerCheckListings";
--> statement-breakpoint
CREATE POLICY "brokerCheckListings_tenant" ON "brokerCheckListings" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- ===== The copies, each only into an empty home =====
-- assetUrls: our own links to his uploads, "/api/business-file/<id>" (parse-only: the link our code wrote, one fixed form).
UPDATE "tasks" SET "attachedFileIds" = ARRAY(
    SELECT substring(e.v from '^/api/business-file/([0-9]+)$')::int FROM jsonb_array_elements_text("tasks"."assetUrls") WITH ORDINALITY e(v, n) ORDER BY e.n)
  WHERE "attachedFileIds" IS NULL AND jsonb_typeof("assetUrls") = 'array' AND jsonb_array_length("assetUrls") > 0
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("tasks"."assetUrls") x WHERE jsonb_typeof(x) <> 'string' OR (x #>> '{}') !~ '^/api/business-file/[0-9]{1,9}$');
--> statement-breakpoint
-- scheduledAction
UPDATE "tasks" SET "scheduledActionName" = "scheduledAction"->>'action'
  WHERE "scheduledActionName" IS NULL AND jsonb_typeof("scheduledAction"->'action') = 'string' AND btrim("scheduledAction"->>'action') <> '' AND length("scheduledAction"->>'action') <= 64;
--> statement-breakpoint
UPDATE "tasks" SET "scheduledArgs" = "scheduledAction"->'args'
  WHERE "scheduledArgs" IS NULL AND jsonb_typeof("scheduledAction"->'args') = 'object';
--> statement-breakpoint
UPDATE "tasks" SET "scheduledCampaignId" = ("scheduledAction"->>'campaignId')::int
  WHERE "scheduledCampaignId" IS NULL AND (CASE WHEN jsonb_typeof("scheduledAction"->'campaignId') = 'number' THEN ("scheduledAction"->>'campaignId') ~ '^[0-9]{1,9}$' ELSE false END);
--> statement-breakpoint
UPDATE "tasks" SET "scheduledSendMode" = "scheduledAction"->>'sendMode'
  WHERE "scheduledSendMode" IS NULL AND ("scheduledAction"->>'sendMode') IN ('draft', 'auto');
--> statement-breakpoint
UPDATE "tasks" SET "scheduledSendToAll" = ("scheduledAction"->>'sendToAll')::boolean
  WHERE "scheduledSendToAll" IS NULL AND jsonb_typeof("scheduledAction"->'sendToAll') = 'boolean';
--> statement-breakpoint
UPDATE "tasks" SET "scheduledRecipientEmails" = ARRAY(SELECT e.v FROM jsonb_array_elements_text("tasks"."scheduledAction"->'recipientEmails') WITH ORDINALITY e(v, n) ORDER BY e.n)
  WHERE "scheduledRecipientEmails" IS NULL AND jsonb_typeof("scheduledAction"->'recipientEmails') = 'array'
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("tasks"."scheduledAction"->'recipientEmails') x WHERE jsonb_typeof(x) <> 'string');
--> statement-breakpoint
UPDATE "tasks" SET "scheduledRecipientPhones" = ARRAY(SELECT e.v FROM jsonb_array_elements_text("tasks"."scheduledAction"->'recipientPhones') WITH ORDINALITY e(v, n) ORDER BY e.n)
  WHERE "scheduledRecipientPhones" IS NULL AND jsonb_typeof("scheduledAction"->'recipientPhones') = 'array'
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("tasks"."scheduledAction"->'recipientPhones') x WHERE jsonb_typeof(x) <> 'string');
--> statement-breakpoint
UPDATE "tasks" SET "scheduledMissionTitle" = "scheduledAction"->>'missionTitle'
  WHERE "scheduledMissionTitle" IS NULL AND jsonb_typeof("scheduledAction"->'missionTitle') = 'string' AND btrim("scheduledAction"->>'missionTitle') <> '' AND length("scheduledAction"->>'missionTitle') <= 512;
--> statement-breakpoint
UPDATE "tasks" SET "tacticKey" = "scheduledAction"->>'tacticKey'
  WHERE "tacticKey" IS NULL AND jsonb_typeof("scheduledAction"->'tacticKey') = 'string' AND btrim("scheduledAction"->>'tacticKey') <> '' AND length("scheduledAction"->>'tacticKey') <= 160;
--> statement-breakpoint
UPDATE "tasks" SET "scheduledText" = "scheduledAction"->'args'->>'text'
  WHERE "scheduledText" IS NULL AND jsonb_typeof("scheduledAction"->'args'->'text') = 'string' AND btrim("scheduledAction"->'args'->>'text') <> '';
--> statement-breakpoint
UPDATE "tasks" SET "scheduledPlatform" = "scheduledAction"->'args'->>'platform'
  WHERE "scheduledPlatform" IS NULL AND jsonb_typeof("scheduledAction"->'args'->'platform') = 'string' AND btrim("scheduledAction"->'args'->>'platform') <> '' AND length("scheduledAction"->'args'->>'platform') <= 32;
--> statement-breakpoint
UPDATE "tasks" SET "scheduledCampaignType" = "scheduledAction"->'args'->>'campaignType'
  WHERE "scheduledCampaignType" IS NULL AND ("scheduledAction"->'args'->>'campaignType') IN ('email', 'sms', 'social');
--> statement-breakpoint
UPDATE "tasks" SET "scheduledGoal" = "scheduledAction"->'args'->>'goal'
  WHERE "scheduledGoal" IS NULL AND jsonb_typeof("scheduledAction"->'args'->'goal') = 'string' AND btrim("scheduledAction"->'args'->>'goal') <> '';
--> statement-breakpoint
UPDATE "tasks" SET "scheduledEventDate" = "scheduledAction"->'args'->>'eventDate'
  WHERE "scheduledEventDate" IS NULL AND jsonb_typeof("scheduledAction"->'args'->'eventDate') = 'string' AND btrim("scheduledAction"->'args'->>'eventDate') <> '' AND length("scheduledAction"->'args'->>'eventDate') <= 40;
--> statement-breakpoint
-- outcome
UPDATE "tasks" SET "outcomeStatus" = "outcome"->>'status'
  WHERE "outcomeStatus" IS NULL AND ("outcome"->>'status') IN ('completed', 'escalated', 'done', 'replaced');
--> statement-breakpoint
UPDATE "tasks" SET "outcomeDetail" = "outcome"->>'detail'
  WHERE "outcomeDetail" IS NULL AND jsonb_typeof("outcome"->'detail') = 'string' AND btrim("outcome"->>'detail') <> '';
--> statement-breakpoint
UPDATE "tasks" SET "outcomeAt" = ("outcome"->>'at')::timestamptz
  WHERE "outcomeAt" IS NULL AND jsonb_typeof("outcome"->'at') = 'string' AND ("outcome"->>'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$';
--> statement-breakpoint
-- briefSteps and recurrenceDaysOfWeek
UPDATE "tasks" SET "briefStepLines" = ARRAY(SELECT e.v FROM jsonb_array_elements_text("tasks"."briefSteps") WITH ORDINALITY e(v, n) ORDER BY e.n)
  WHERE "briefStepLines" IS NULL AND jsonb_typeof("briefSteps") = 'array' AND jsonb_array_length("briefSteps") > 0
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("tasks"."briefSteps") x WHERE jsonb_typeof(x) <> 'string');
--> statement-breakpoint
UPDATE "tasks" SET "recurrenceWeekdays" = ARRAY(SELECT (e.v)::int FROM jsonb_array_elements_text("tasks"."recurrenceDaysOfWeek") WITH ORDINALITY e(v, n) ORDER BY e.n)
  WHERE "recurrenceWeekdays" IS NULL AND jsonb_typeof("recurrenceDaysOfWeek") = 'array' AND jsonb_array_length("recurrenceDaysOfWeek") > 0
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("tasks"."recurrenceDaysOfWeek") x WHERE jsonb_typeof(x) <> 'number' OR (x #>> '{}') !~ '^[0-6]$');
--> statement-breakpoint
-- record: an outreach
UPDATE "tasks" SET "outreachKind" = "record"->'outreach'->>'kind' WHERE "recordKind" = 'outreach' AND "outreachKind" IS NULL AND jsonb_typeof("record"->'outreach'->'kind') = 'string' AND btrim("record"->'outreach'->>'kind') <> '';
--> statement-breakpoint
UPDATE "tasks" SET "outreachPlace" = "record"->'outreach'->>'place' WHERE "recordKind" = 'outreach' AND "outreachPlace" IS NULL AND jsonb_typeof("record"->'outreach'->'place') = 'string' AND btrim("record"->'outreach'->>'place') <> '';
--> statement-breakpoint
UPDATE "tasks" SET "outreachRole" = "record"->'outreach'->>'role' WHERE "recordKind" = 'outreach' AND "outreachRole" IS NULL AND jsonb_typeof("record"->'outreach'->'role') = 'string' AND btrim("record"->'outreach'->>'role') <> '';
--> statement-breakpoint
UPDATE "tasks" SET "outreachSubject" = "record"->'outreach'->>'subject' WHERE "recordKind" = 'outreach' AND "outreachSubject" IS NULL AND jsonb_typeof("record"->'outreach'->'subject') = 'string' AND btrim("record"->'outreach'->>'subject') <> '';
--> statement-breakpoint
UPDATE "tasks" SET "outreachBody" = "record"->'outreach'->>'body' WHERE "recordKind" = 'outreach' AND "outreachBody" IS NULL AND jsonb_typeof("record"->'outreach'->'body') = 'string' AND btrim("record"->'outreach'->>'body') <> '';
--> statement-breakpoint
UPDATE "tasks" SET "outreachAt" = to_timestamp(("record"->'outreach'->>'at')::float8 / 1000.0) WHERE "recordKind" = 'outreach' AND "outreachAt" IS NULL AND (CASE WHEN jsonb_typeof("record"->'outreach'->'at') = 'number' THEN ("record"->'outreach'->>'at')::float8 > 0 ELSE false END);
--> statement-breakpoint
INSERT INTO "outreachPeople" ("businessId", "taskId", "position", "n", "name", "firstName", "title", "company", "website", "linkedin", "email", "status", "why")
SELECT t."businessId", t."id", e.n - 1, (e.v->>'n')::int, e.v->>'name', e.v->>'firstName', e.v->>'title', e.v->>'company', e.v->>'website', e.v->>'linkedin', e.v->>'email', e.v->>'status', e.v->>'why'
FROM "tasks" t, jsonb_array_elements(t."record"->'outreach'->'people') WITH ORDINALITY e(v, n)
WHERE t."recordKind" = 'outreach' AND jsonb_typeof(t."record"->'outreach'->'people') = 'array'
  AND jsonb_typeof(e.v->'n') = 'number' AND (e.v->>'n') ~ '^[0-9]{1,6}$'
  AND jsonb_typeof(e.v->'name') = 'string' AND length(e.v->>'name') <= 255
  AND jsonb_typeof(e.v->'firstName') = 'string' AND length(e.v->>'firstName') <= 120
  AND jsonb_typeof(e.v->'company') = 'string' AND length(e.v->>'company') <= 255
  AND jsonb_typeof(e.v->'email') = 'string' AND length(e.v->>'email') <= 320
  AND (e.v->>'status') IN ('drafted', 'sent', 'failed', 'dropped', 'stopped')
  AND (e.v->'title' IS NULL OR jsonb_typeof(e.v->'title') IN ('string', 'null')) AND length(coalesce(e.v->>'title', '')) <= 255
  AND (e.v->'website' IS NULL OR jsonb_typeof(e.v->'website') IN ('string', 'null')) AND length(coalesce(e.v->>'website', '')) <= 512
  AND (e.v->'linkedin' IS NULL OR jsonb_typeof(e.v->'linkedin') IN ('string', 'null')) AND length(coalesce(e.v->>'linkedin', '')) <= 512
  AND (e.v->'why' IS NULL OR jsonb_typeof(e.v->'why') IN ('string', 'null'))
ON CONFLICT ("taskId", "position") DO NOTHING;
--> statement-breakpoint
-- record: a press release (its row keeps the record as pressRelease once handed over, recordKind pressReleaseSend)
UPDATE "tasks" SET "releaseHeadline" = "record"->'pressRelease'->>'headline' WHERE "recordKind" IN ('pressRelease', 'pressReleaseSend') AND "releaseHeadline" IS NULL AND jsonb_typeof("record"->'pressRelease'->'headline') = 'string' AND btrim("record"->'pressRelease'->>'headline') <> '';
--> statement-breakpoint
INSERT INTO "pressOutlets" ("businessId", "taskId", "position", "name", "email")
SELECT t."businessId", t."id", e.n - 1,
  CASE WHEN jsonb_typeof(e.v) = 'string' THEN e.v #>> '{}' ELSE e.v->>'name' END,
  CASE WHEN jsonb_typeof(e.v) = 'object' AND jsonb_typeof(e.v->'email') = 'string' AND btrim(e.v->>'email') <> '' THEN e.v->>'email' END
FROM "tasks" t, jsonb_array_elements(t."record"->'pressRelease'->'outlets') WITH ORDINALITY e(v, n)
WHERE t."recordKind" IN ('pressRelease', 'pressReleaseSend') AND jsonb_typeof(t."record"->'pressRelease'->'outlets') = 'array'
  AND ((jsonb_typeof(e.v) = 'string' AND btrim(e.v #>> '{}') <> '' AND length(e.v #>> '{}') <= 255)
    OR (jsonb_typeof(e.v) = 'object' AND jsonb_typeof(e.v->'name') = 'string' AND btrim(e.v->>'name') <> '' AND length(e.v->>'name') <= 255
        AND (e.v->'email' IS NULL OR jsonb_typeof(e.v->'email') IN ('string', 'null')) AND length(coalesce(e.v->>'email', '')) <= 320))
ON CONFLICT ("taskId", "position") DO NOTHING;
--> statement-breakpoint
-- record: the sandbox's file ids, by our own key: "<upload id>" or "photo <photo id>" (parse-only: the key our code wrote)
INSERT INTO "sandboxFiles" ("businessId", "taskId", "position", "fileKind", "fileRef", "providerFileId", "expiresAt", "sentAs")
SELECT t."businessId", t."id", e.n - 1,
  CASE WHEN e.k ~ '^[0-9]{1,9}$' THEN 'upload' ELSE 'photo' END,
  (CASE WHEN e.k ~ '^[0-9]{1,9}$' THEN e.k ELSE substring(e.k from '^photo ([0-9]{1,9})$') END)::int,
  e.v->>'fileId', to_timestamp((e.v->>'expiresAt')::float8 / 1000.0),
  CASE WHEN jsonb_typeof(e.v->'name') = 'string' AND btrim(e.v->>'name') <> '' THEN e.v->>'name' END
FROM "tasks" t, jsonb_each(t."record"->'sandbox') WITH ORDINALITY e(k, v, n)
WHERE t."recordKind" = 'sandbox' AND jsonb_typeof(t."record"->'sandbox') = 'object'
  AND (e.k ~ '^[0-9]{1,9}$' OR e.k ~ '^photo [0-9]{1,9}$')
  AND jsonb_typeof(e.v->'fileId') = 'string' AND btrim(e.v->>'fileId') <> '' AND length(e.v->>'fileId') <= 255
  AND jsonb_typeof(e.v->'expiresAt') = 'number' AND (e.v->>'expiresAt')::float8 > 0
  AND (e.v->'name' IS NULL OR jsonb_typeof(e.v->'name') IN ('string', 'null')) AND length(coalesce(e.v->>'name', '')) <= 255
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- record: a broker check
UPDATE "tasks" SET "searchId" = ("record"->'brokerCheck'->>'searchId')::int WHERE "recordKind" = 'brokerCheck' AND "searchId" IS NULL AND jsonb_typeof("record"->'brokerCheck'->'searchId') = 'number' AND ("record"->'brokerCheck'->>'searchId') ~ '^[0-9]{1,9}$';
--> statement-breakpoint
UPDATE "tasks" SET "checkClient" = "record"->'brokerCheck'->>'client' WHERE "recordKind" = 'brokerCheck' AND "checkClient" IS NULL AND jsonb_typeof("record"->'brokerCheck'->'client') = 'string' AND btrim("record"->'brokerCheck'->>'client') <> '' AND length("record"->'brokerCheck'->>'client') <= 255;
--> statement-breakpoint
UPDATE "tasks" SET "checkedAt" = ("record"->'brokerCheck'->>'at')::timestamptz WHERE "recordKind" = 'brokerCheck' AND "checkedAt" IS NULL AND jsonb_typeof("record"->'brokerCheck'->'at') = 'string'
  AND ("record"->'brokerCheck'->>'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$';
--> statement-breakpoint
INSERT INTO "brokerCheckListings" ("businessId", "taskId", "position", "listingKey", "address", "broker", "draftId", "yours")
SELECT t."businessId", t."id", e.n - 1, e.v->>'key', e.v->>'address', e.v->>'broker',
  CASE WHEN jsonb_typeof(e.v->'draftId') = 'string' THEN e.v->>'draftId' END,
  CASE WHEN jsonb_typeof(e.v->'yours') = 'boolean' THEN (e.v->>'yours')::boolean END
FROM "tasks" t, jsonb_array_elements(t."record"->'brokerCheck'->'listings') WITH ORDINALITY e(v, n)
WHERE t."recordKind" = 'brokerCheck' AND jsonb_typeof(t."record"->'brokerCheck'->'listings') = 'array'
  AND jsonb_typeof(e.v->'key') = 'string' AND btrim(e.v->>'key') <> '' AND length(e.v->>'key') <= 255
  AND jsonb_typeof(e.v->'address') = 'string' AND jsonb_typeof(e.v->'broker') = 'string'
  AND (e.v->'draftId' IS NULL OR jsonb_typeof(e.v->'draftId') IN ('string', 'null')) AND length(coalesce(e.v->>'draftId', '')) <= 128
  AND (e.v->'yours' IS NULL OR jsonb_typeof(e.v->'yours') IN ('boolean', 'null'))
ON CONFLICT ("taskId", "position") DO NOTHING;
--> statement-breakpoint
-- record: a document emailed from a held draft
UPDATE "tasks" SET "dealId" = ("record"->'documentEmail'->>'dealId')::int WHERE "recordKind" = 'documentEmail' AND "dealId" IS NULL AND jsonb_typeof("record"->'documentEmail'->'dealId') = 'number' AND ("record"->'documentEmail'->>'dealId') ~ '^[0-9]{1,9}$';
--> statement-breakpoint
UPDATE "tasks" SET "documentId" = ("record"->'documentEmail'->>'documentId')::int WHERE "recordKind" = 'documentEmail' AND "documentId" IS NULL AND jsonb_typeof("record"->'documentEmail'->'documentId') = 'number' AND ("record"->'documentEmail'->>'documentId') ~ '^[0-9]{1,9}$';
--> statement-breakpoint
UPDATE "tasks" SET "documentTitle" = "record"->'documentEmail'->>'documentTitle' WHERE "recordKind" = 'documentEmail' AND "documentTitle" IS NULL AND jsonb_typeof("record"->'documentEmail'->'documentTitle') = 'string' AND btrim("record"->'documentEmail'->>'documentTitle') <> '' AND length("record"->'documentEmail'->>'documentTitle') <= 512;
--> statement-breakpoint
UPDATE "tasks" SET "toName" = "record"->'documentEmail'->>'toName' WHERE "recordKind" = 'documentEmail' AND "toName" IS NULL AND jsonb_typeof("record"->'documentEmail'->'toName') = 'string' AND btrim("record"->'documentEmail'->>'toName') <> '' AND length("record"->'documentEmail'->>'toName') <= 255;
--> statement-breakpoint
UPDATE "tasks" SET "toEmail" = "record"->'documentEmail'->>'toEmail' WHERE "recordKind" = 'documentEmail' AND "toEmail" IS NULL AND jsonb_typeof("record"->'documentEmail'->'toEmail') = 'string' AND btrim("record"->'documentEmail'->>'toEmail') <> '' AND length("record"->'documentEmail'->>'toEmail') <= 320;
--> statement-breakpoint
-- record: the held records kept for a listing (offer replies, a signing that took the space)
UPDATE "tasks" SET "listingKey" = "record"->"recordKind"->>'listingKey' WHERE "recordKind" IN ('offerReplies', 'taken') AND "listingKey" IS NULL AND jsonb_typeof("record"->"recordKind"->'listingKey') = 'string' AND btrim("record"->"recordKind"->>'listingKey') <> '' AND length("record"->"recordKind"->>'listingKey') <= 255;
--> statement-breakpoint
UPDATE "tasks" SET "dealId" = ("record"->'taken'->>'dealId')::int WHERE "recordKind" = 'taken' AND "dealId" IS NULL AND jsonb_typeof("record"->'taken'->'dealId') = 'number' AND ("record"->'taken'->>'dealId') ~ '^[0-9]{1,9}$';
--> statement-breakpoint
UPDATE "tasks" SET "replyBy" = "record"->'offerReplies'->>'by' WHERE "recordKind" = 'offerReplies' AND "replyBy" IS NULL AND jsonb_typeof("record"->'offerReplies'->'by') = 'string' AND btrim("record"->'offerReplies'->>'by') <> '' AND length("record"->'offerReplies'->>'by') <= 60;
--> statement-breakpoint
-- record: rent links (a held link, and a draft kept until a number is on file)
UPDATE "tasks" SET "propertyId" = ("record"->'keptRentLink'->>'propertyId')::int WHERE "recordKind" = 'keptRentLink' AND "propertyId" IS NULL AND jsonb_typeof("record"->'keptRentLink'->'propertyId') = 'number' AND ("record"->'keptRentLink'->>'propertyId') ~ '^[0-9]{1,9}$';
--> statement-breakpoint
UPDATE "tasks" SET "unit" = "record"->"recordKind"->>'unit' WHERE "recordKind" IN ('keptRentLink', 'rentLink') AND "unit" IS NULL AND jsonb_typeof("record"->"recordKind"->'unit') = 'string' AND btrim("record"->"recordKind"->>'unit') <> '' AND length("record"->"recordKind"->>'unit') <= 160;
--> statement-breakpoint
UPDATE "tasks" SET "rentAmount" = ("record"->'rentLink'->>'amount')::float8 WHERE "recordKind" = 'rentLink' AND "rentAmount" IS NULL AND (CASE WHEN jsonb_typeof("record"->'rentLink'->'amount') = 'number' THEN ("record"->'rentLink'->>'amount')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "tasks" SET "rentPeriodLabel" = "record"->'rentLink'->>'periodLabel' WHERE "recordKind" = 'rentLink' AND "rentPeriodLabel" IS NULL AND jsonb_typeof("record"->'rentLink'->'periodLabel') = 'string' AND btrim("record"->'rentLink'->>'periodLabel') <> '' AND length("record"->'rentLink'->>'periodLabel') <= 160;
--> statement-breakpoint
UPDATE "tasks" SET "propertyLabel" = "record"->'rentLink'->>'propertyLabel' WHERE "recordKind" = 'rentLink' AND "propertyLabel" IS NULL AND jsonb_typeof("record"->'rentLink'->'propertyLabel') = 'string' AND btrim("record"->'rentLink'->>'propertyLabel') <> '' AND length("record"->'rentLink'->>'propertyLabel') <= 512;
--> statement-breakpoint
-- ===== THE COUNT: every value still only in JSON is listed and counted; any at all stops the release =====
DO $$
DECLARE
  r record;
  cnt integer;
  total integer := 0;
BEGIN
  -- assetUrls
  cnt := 0;
  FOR r IN SELECT "id", "assetUrls" AS v FROM "tasks"
    WHERE "assetUrls" IS NOT NULL AND "assetUrls" NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND "attachedFileIds" IS NULL LOOP
    RAISE NOTICE 'leftover tasks.assetUrls #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'tasks.assetUrls: % leftover', cnt; total := total + cnt;

  -- scheduledAction: each part with a value, by its typed home (recurrence was typed by G3.5)
  cnt := 0;
  FOR r IN SELECT t."id", e.k, e.v FROM "tasks" t, jsonb_each(CASE WHEN jsonb_typeof(t."scheduledAction") = 'object' THEN t."scheduledAction" ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND NOT (
      (e.k = 'action' AND t."scheduledActionName" IS NOT NULL)
      OR (e.k = 'args' AND t."scheduledArgs" IS NOT NULL)
      OR (e.k = 'campaignId' AND t."scheduledCampaignId" IS NOT NULL)
      OR (e.k = 'sendMode' AND t."scheduledSendMode" IS NOT NULL)
      OR (e.k = 'sendToAll' AND t."scheduledSendToAll" IS NOT NULL)
      OR (e.k = 'recipientEmails' AND t."scheduledRecipientEmails" IS NOT NULL)
      OR (e.k = 'recipientPhones' AND t."scheduledRecipientPhones" IS NOT NULL)
      OR (e.k = 'missionTitle' AND t."scheduledMissionTitle" IS NOT NULL)
      OR (e.k = 'tacticKey' AND t."tacticKey" = e.v #>> '{}')
      OR (e.k = 'recurrence' AND t."recurrenceFreq" IS NOT NULL)) LOOP
    RAISE NOTICE 'leftover tasks.scheduledAction #%: % = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT "id", "scheduledAction" AS v FROM "tasks" WHERE "scheduledAction" IS NOT NULL AND jsonb_typeof("scheduledAction") NOT IN ('object', 'null') LOOP
    RAISE NOTICE 'leftover tasks.scheduledAction #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  -- the arguments' values the schedule itself reads
  FOR r IN SELECT t."id", e.k, e.v FROM "tasks" t, jsonb_each(CASE WHEN jsonb_typeof(t."scheduledAction"->'args') = 'object' THEN t."scheduledAction"->'args' ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '""'::jsonb) AND (
      (e.k = 'text' AND t."scheduledText" IS NULL)
      OR (e.k = 'platform' AND t."scheduledPlatform" IS NULL)
      OR (e.k = 'campaignType' AND t."scheduledCampaignType" IS NULL)
      OR (e.k = 'goal' AND t."scheduledGoal" IS NULL)
      OR (e.k = 'eventDate' AND t."scheduledEventDate" IS NULL)) LOOP
    RAISE NOTICE 'leftover tasks.scheduledAction #%: args.% = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'tasks.scheduledAction: % leftover', cnt; total := total + cnt;

  -- outcome: each part with a value, by its typed home (closedBy, proof and verified were typed by G3.5)
  cnt := 0;
  FOR r IN SELECT t."id", e.k, e.v FROM "tasks" t, jsonb_each(CASE WHEN jsonb_typeof(t."outcome") = 'object' THEN t."outcome" ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND NOT (
      (e.k = 'status' AND t."outcomeStatus" IS NOT NULL)
      OR (e.k = 'detail' AND (t."outcomeDetail" IS NOT NULL OR t."closedHow" = e.v #>> '{}'))
      OR (e.k = 'at' AND t."outcomeAt" IS NOT NULL)
      OR (e.k = 'taskId' AND (e.v #>> '{}') = t."id"::text)
      OR (e.k = 'goalKey' AND t."goalKey" = e.v #>> '{}')
      OR (e.k = 'closedBy' AND t."closedByKind" IS NOT NULL)
      OR (e.k = 'proof' AND t."proofLink" IS NOT NULL)
      OR (e.k = 'verified' AND t."verifiedAt" IS NOT NULL)) LOOP
    RAISE NOTICE 'leftover tasks.outcome #%: % = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT "id", "outcome" AS v FROM "tasks" WHERE "outcome" IS NOT NULL AND jsonb_typeof("outcome") NOT IN ('object', 'null') LOOP
    RAISE NOTICE 'leftover tasks.outcome #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'tasks.outcome: % leftover', cnt; total := total + cnt;

  -- briefSteps
  cnt := 0;
  FOR r IN SELECT "id", "briefSteps" AS v FROM "tasks"
    WHERE "briefSteps" IS NOT NULL AND "briefSteps" NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND "briefStepLines" IS NULL LOOP
    RAISE NOTICE 'leftover tasks.briefSteps #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'tasks.briefSteps: % leftover', cnt; total := total + cnt;

  -- recurrenceDaysOfWeek
  cnt := 0;
  FOR r IN SELECT "id", "recurrenceDaysOfWeek" AS v FROM "tasks"
    WHERE "recurrenceDaysOfWeek" IS NOT NULL AND "recurrenceDaysOfWeek" NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND "recurrenceWeekdays" IS NULL LOOP
    RAISE NOTICE 'leftover tasks.recurrenceDaysOfWeek #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'tasks.recurrenceDaysOfWeek: % leftover', cnt; total := total + cnt;

  -- record, for the kinds this migration types (the kinds G3.5 and G3.14b typed were counted by their own copies; a column
  -- map's record stays as it is, see the top). Each part of the kind's value, by its typed home.
  cnt := 0;
  FOR r IN SELECT t."id", t."recordKind" AS kind, e.k, e.v FROM "tasks" t,
      jsonb_each(CASE WHEN jsonb_typeof(t."record"->(CASE WHEN t."recordKind" = 'pressReleaseSend' THEN 'pressRelease' ELSE t."recordKind" END)) = 'object'
        THEN t."record"->(CASE WHEN t."recordKind" = 'pressReleaseSend' THEN 'pressRelease' ELSE t."recordKind" END) ELSE '{}'::jsonb END) e(k, v)
    WHERE t."recordKind" IN ('outreach', 'pressRelease', 'pressReleaseSend', 'brokerCheck', 'documentEmail', 'taken', 'offerReplies', 'keptRentLink', 'rentLink')
      AND e.v NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND NOT (
        (t."recordKind" = 'outreach' AND (
          (e.k = 'kind' AND t."outreachKind" IS NOT NULL) OR (e.k = 'place' AND t."outreachPlace" IS NOT NULL) OR (e.k = 'role' AND t."outreachRole" IS NOT NULL)
          OR (e.k = 'subject' AND t."outreachSubject" IS NOT NULL) OR (e.k = 'body' AND t."outreachBody" IS NOT NULL) OR (e.k = 'at' AND t."outreachAt" IS NOT NULL)
          OR (e.k = 'people' AND jsonb_typeof(e.v) = 'array')))
        OR (t."recordKind" IN ('pressRelease', 'pressReleaseSend') AND (
          (e.k = 'headline' AND t."releaseHeadline" IS NOT NULL) OR (e.k = 'outlets' AND jsonb_typeof(e.v) = 'array')))
        OR (t."recordKind" = 'brokerCheck' AND (
          (e.k = 'searchId' AND t."searchId"::text = e.v #>> '{}') OR (e.k = 'client' AND t."checkClient" IS NOT NULL) OR (e.k = 'at' AND t."checkedAt" IS NOT NULL)
          OR (e.k = 'listings' AND jsonb_typeof(e.v) = 'array')))
        OR (t."recordKind" = 'documentEmail' AND (
          (e.k = 'dealId' AND t."dealId"::text = e.v #>> '{}') OR (e.k = 'documentId' AND t."documentId" IS NOT NULL)
          OR (e.k = 'documentTitle' AND t."documentTitle" IS NOT NULL) OR (e.k = 'toName' AND t."toName" IS NOT NULL) OR (e.k = 'toEmail' AND t."toEmail" IS NOT NULL)))
        OR (t."recordKind" IN ('taken', 'offerReplies') AND (
          (e.k = 'listingKey' AND t."listingKey" IS NOT NULL) OR (e.k = 'dealId' AND t."dealId"::text = e.v #>> '{}') OR (e.k = 'by' AND t."replyBy" IS NOT NULL)))
        OR (t."recordKind" IN ('keptRentLink', 'rentLink') AND (
          (e.k = 'propertyId' AND t."propertyId"::text = e.v #>> '{}') OR (e.k = 'unit' AND t."unit" IS NOT NULL) OR (e.k = 'amount' AND t."rentAmount" IS NOT NULL)
          OR (e.k = 'periodLabel' AND t."rentPeriodLabel" IS NOT NULL) OR (e.k = 'propertyLabel' AND t."propertyLabel" IS NOT NULL)))) LOOP
    RAISE NOTICE 'leftover tasks.record #% (%): % = %', r.id, r.kind, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  -- a record of another kind of value under these kinds (a key other than the kind's own)
  FOR r IN SELECT t."id", t."recordKind" AS kind, e.k, e.v FROM "tasks" t, jsonb_each(CASE WHEN jsonb_typeof(t."record") = 'object' THEN t."record" ELSE '{}'::jsonb END) e(k, v)
    WHERE t."recordKind" IN ('outreach', 'pressRelease', 'pressReleaseSend', 'sandbox', 'brokerCheck', 'documentEmail', 'taken', 'offerReplies', 'keptRentLink', 'rentLink')
      AND e.v NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb)
      AND e.k <> (CASE WHEN t."recordKind" = 'pressReleaseSend' THEN 'pressRelease' ELSE t."recordKind" END) LOOP
    RAISE NOTICE 'leftover tasks.record #% (%): % = %', r.id, r.kind, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  -- each outreach person, outlet, sandbox file and checked listing with no child row
  FOR r IN SELECT t."id", e.n, e.v FROM "tasks" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."record"->'outreach'->'people') = 'array' THEN t."record"->'outreach'->'people' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE t."recordKind" = 'outreach' AND NOT EXISTS (SELECT 1 FROM "outreachPeople" c WHERE c."taskId" = t."id" AND c."position" = e.n - 1) LOOP
    RAISE NOTICE 'leftover tasks.record #% (outreach): people[%] = %', r.id, r.n - 1, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT t."id", e.n, e.v FROM "tasks" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."record"->'pressRelease'->'outlets') = 'array' THEN t."record"->'pressRelease'->'outlets' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE t."recordKind" IN ('pressRelease', 'pressReleaseSend') AND e.v NOT IN ('null'::jsonb, '""'::jsonb)
      AND NOT EXISTS (SELECT 1 FROM "pressOutlets" c WHERE c."taskId" = t."id" AND c."position" = e.n - 1) LOOP
    RAISE NOTICE 'leftover tasks.record #% (pressRelease): outlets[%] = %', r.id, r.n - 1, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT t."id", e.k, e.v FROM "tasks" t, jsonb_each(CASE WHEN jsonb_typeof(t."record"->'sandbox') = 'object' THEN t."record"->'sandbox' ELSE '{}'::jsonb END) e(k, v)
    WHERE t."recordKind" = 'sandbox' AND NOT EXISTS (SELECT 1 FROM "sandboxFiles" c WHERE c."taskId" = t."id"
      AND c."fileKind" = (CASE WHEN e.k ~ '^[0-9]{1,9}$' THEN 'upload' ELSE 'photo' END)
      AND c."fileRef"::text = (CASE WHEN e.k ~ '^[0-9]{1,9}$' THEN e.k ELSE coalesce(substring(e.k from '^photo ([0-9]{1,9})$'), '') END)) LOOP
    RAISE NOTICE 'leftover tasks.record #% (sandbox): % = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT t."id", e.n, e.v FROM "tasks" t, jsonb_array_elements(CASE WHEN jsonb_typeof(t."record"->'brokerCheck'->'listings') = 'array' THEN t."record"->'brokerCheck'->'listings' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE t."recordKind" = 'brokerCheck' AND NOT EXISTS (SELECT 1 FROM "brokerCheckListings" c WHERE c."taskId" = t."id" AND c."position" = e.n - 1) LOOP
    RAISE NOTICE 'leftover tasks.record #% (brokerCheck): listings[%] = %', r.id, r.n - 1, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'tasks.record: % leftover', cnt; total := total + cnt;

  IF total > 0 THEN
    RAISE EXCEPTION '0048_task_values: % value(s) could not be typed (listed above); nothing was applied', total;
  END IF;
END $$;
