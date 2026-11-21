-- HIS GOALS, THE GROWTH LOOP'S BOARD AND WHAT THE CREW READ, IN COLUMNS OF THEIR OWN (step 6, 10-19; the owner's rule 14:
-- values are typed columns). A goal's context, a goal step's actions and brief, an opportunity's sourceRef and outcome, a
-- growth read's payload, an item to look over's payload, and an AI search audit's top issues, quick wins and the three
-- engines' visibility (kept as words) each get typed columns or child tables, and the code writes and reads only those.
-- Additive only: new NULLABLE columns, six new tables, their indexes and row policies, and one NOT NULL relaxed
-- ("growthIntel"."payload", which nothing writes any more). Nothing is dropped, renamed, deleted or rewritten; every JSON
-- and text column is left exactly as it is (rule 5). Safe to run twice: every copy fills only an empty column or a missing
-- child row, typed by SQL's own tests.
--
-- Kept as JSON, each a document and not a fact (said in its contract): a goal step's card (the card as rendered, handed to
-- the run report whole) and the rows an item to look over keeps verbatim (a flag's leaks or findings, a filled contract's
-- paragraphs and what was dropped), which no code reads a value out of.
--
-- Added to "missions": autopilot, composedGoal, composedVertical, composedMonthIndex, proposedSubgoal, proposedGap,
-- starterSubgoal. To "missionMoves": actionNames text[], briefVerdict, briefHeadline, briefConfidence, briefSetup,
-- briefPrice, briefBreakEven, briefWouldChange text[], briefNextMoves text[]. To "opportunities": refKind, refId,
-- refIds int[], refCount, refSource, refUrl, entityName, entityPlaceId, entityConsumerFacing, distanceMiles, startsAt,
-- publishedAt, actionable, story, outcomeStatus, outcomeDetail, outcomeTaskId, outcomeGoalKey, outcomeVia, outcomeAction,
-- outcomeAt. To "growthIntel": weekGeneratedAt, weekCountry, anyGeneratedAt, anyCountry. To "reviewItems": fileKey,
-- decision, reaction, fromName, comment, propertyAddress. To "geoAuditReports": chatgptStanding, perplexityStanding,
-- googleAiStanding (a choice: not_found, rarely_mentioned, sometimes_mentioned, frequently_cited, not_analyzed, mentioned,
-- featured), topIssueLines text[], quickWinLines text[].
-- New tables: goalPlanMonths, goalOmittedTactics (children of "missions"), goalStepBriefLines (of "missionMoves"),
-- growthReadNews, growthReadIdeas (of "growthIntel").
--
-- The last statement counts every value that did not land in its typed home and stops the release when there is one.
--
-- The one command: npx tsx scripts/db-migrate.ts --only 0055_plan_reading_values

ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "autopilot" boolean;
--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "composedGoal" varchar(16);
--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "composedVertical" varchar(40);
--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "composedMonthIndex" integer;
--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "proposedSubgoal" varchar(80);
--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "proposedGap" varchar(80);
--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "starterSubgoal" varchar(80);
--> statement-breakpoint
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "actionNames" text[];
--> statement-breakpoint
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "briefVerdict" varchar(8);
--> statement-breakpoint
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "briefHeadline" text;
--> statement-breakpoint
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "briefConfidence" varchar(8);
--> statement-breakpoint
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "briefSetup" text;
--> statement-breakpoint
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "briefPrice" text;
--> statement-breakpoint
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "briefBreakEven" text;
--> statement-breakpoint
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "briefWouldChange" text[];
--> statement-breakpoint
ALTER TABLE "missionMoves" ADD COLUMN IF NOT EXISTS "briefNextMoves" text[];
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "refKind" varchar(24);
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "refId" integer;
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "refIds" integer[];
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "refCount" integer;
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "refSource" varchar(16);
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "refUrl" text;
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "entityName" text;
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "entityPlaceId" varchar(255);
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "entityConsumerFacing" boolean;
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "distanceMiles" double precision;
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "startsAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "publishedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "actionable" boolean;
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "story" varchar(12);
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "outcomeStatus" varchar(24);
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "outcomeDetail" text;
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "outcomeTaskId" integer;
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "outcomeGoalKey" varchar(120);
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "outcomeVia" varchar(24);
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "outcomeAction" varchar(64);
--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN IF NOT EXISTS "outcomeAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "growthIntel" ADD COLUMN IF NOT EXISTS "weekGeneratedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "growthIntel" ADD COLUMN IF NOT EXISTS "weekCountry" varchar(2);
--> statement-breakpoint
ALTER TABLE "growthIntel" ADD COLUMN IF NOT EXISTS "anyGeneratedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "growthIntel" ADD COLUMN IF NOT EXISTS "anyCountry" varchar(2);
--> statement-breakpoint
-- Nothing writes the payload any more, so a new read has none: its NOT NULL is relaxed (no value changes).
ALTER TABLE "growthIntel" ALTER COLUMN "payload" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "reviewItems" ADD COLUMN IF NOT EXISTS "fileKey" varchar(1024);
--> statement-breakpoint
ALTER TABLE "reviewItems" ADD COLUMN IF NOT EXISTS "decision" varchar(8);
--> statement-breakpoint
ALTER TABLE "reviewItems" ADD COLUMN IF NOT EXISTS "reaction" varchar(8);
--> statement-breakpoint
ALTER TABLE "reviewItems" ADD COLUMN IF NOT EXISTS "fromName" varchar(120);
--> statement-breakpoint
ALTER TABLE "reviewItems" ADD COLUMN IF NOT EXISTS "comment" text;
--> statement-breakpoint
ALTER TABLE "reviewItems" ADD COLUMN IF NOT EXISTS "propertyAddress" text;
--> statement-breakpoint
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "chatgptStanding" varchar(24);
--> statement-breakpoint
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "perplexityStanding" varchar(24);
--> statement-breakpoint
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "googleAiStanding" varchar(24);
--> statement-breakpoint
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "topIssueLines" text[];
--> statement-breakpoint
ALTER TABLE "geoAuditReports" ADD COLUMN IF NOT EXISTS "quickWinLines" text[];
--> statement-breakpoint
-- ===== The child tables =====
CREATE TABLE IF NOT EXISTS "goalPlanMonths" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "missionId" integer NOT NULL REFERENCES "missions"("id"),
  "position" integer NOT NULL,
  "tacticKeys" text[] NOT NULL,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "goalPlanMonths_mission_position_uq" ON "goalPlanMonths" ("missionId", "position");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "goalOmittedTactics" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "missionId" integer NOT NULL REFERENCES "missions"("id"),
  "position" integer NOT NULL,
  "tacticKey" varchar(160) NOT NULL,
  "title" varchar(512) NOT NULL,
  "reason" varchar(16) NOT NULL,
  "detail" text NOT NULL,
  "doneAt" timestamp with time zone,
  "goalId" integer,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "goalOmittedTactics_mission_position_uq" ON "goalOmittedTactics" ("missionId", "position");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "goalStepBriefLines" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "moveId" integer NOT NULL REFERENCES "missionMoves"("id"),
  "position" integer NOT NULL,
  "part" varchar(8) NOT NULL,
  "text" text NOT NULL,
  "fromStep" integer,
  "level" text,
  "label" text,
  "sub" text,
  "replacedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "goalStepBriefLines_move_position_uq" ON "goalStepBriefLines" ("moveId", "position");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "growthReadNews" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "growthIntelId" integer NOT NULL REFERENCES "growthIntel"("id"),
  "window" varchar(8) NOT NULL,
  "position" integer NOT NULL,
  "title" text NOT NULL,
  "whyItMatters" text NOT NULL,
  "sourceUrl" text NOT NULL,
  "publishedAt" timestamp with time zone,
  "replacedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "growthReadNews_read_window_position_uq" ON "growthReadNews" ("growthIntelId", "window", "position");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "growthReadIdeas" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "growthIntelId" integer NOT NULL REFERENCES "growthIntel"("id"),
  "window" varchar(8) NOT NULL,
  "position" integer NOT NULL,
  "description" text NOT NULL,
  "sourceUrl" text NOT NULL,
  "tool" varchar(24) NOT NULL,
  "replacedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "growthReadIdeas_read_window_position_uq" ON "growthReadIdeas" ("growthIntelId", "window", "position");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "goalPlanMonths", "goalOmittedTactics", "goalStepBriefLines", "growthReadNews", "growthReadIdeas" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "goalPlanMonths_id_seq", "goalOmittedTactics_id_seq", "goalStepBriefLines_id_seq", "growthReadNews_id_seq", "growthReadIdeas_id_seq" TO cram_app;
--> statement-breakpoint
-- The tenant wall, as every table of an account's own rows: only the account's own rows are seen or written.
ALTER TABLE "goalPlanMonths" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "goalPlanMonths" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "goalPlanMonths_tenant" ON "goalPlanMonths";
--> statement-breakpoint
CREATE POLICY "goalPlanMonths_tenant" ON "goalPlanMonths" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "goalOmittedTactics" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "goalOmittedTactics" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "goalOmittedTactics_tenant" ON "goalOmittedTactics";
--> statement-breakpoint
CREATE POLICY "goalOmittedTactics_tenant" ON "goalOmittedTactics" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "goalStepBriefLines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "goalStepBriefLines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "goalStepBriefLines_tenant" ON "goalStepBriefLines";
--> statement-breakpoint
CREATE POLICY "goalStepBriefLines_tenant" ON "goalStepBriefLines" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "growthReadNews" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "growthReadNews" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "growthReadNews_tenant" ON "growthReadNews";
--> statement-breakpoint
CREATE POLICY "growthReadNews_tenant" ON "growthReadNews" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
ALTER TABLE "growthReadIdeas" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "growthReadIdeas" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "growthReadIdeas_tenant" ON "growthReadIdeas";
--> statement-breakpoint
CREATE POLICY "growthReadIdeas_tenant" ON "growthReadIdeas" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- ===== The copies, each only into an empty home =====
-- missions.context
UPDATE "missions" SET "autopilot" = ("context"->>'autopilot')::boolean WHERE "autopilot" IS NULL AND jsonb_typeof("context"->'autopilot') = 'boolean';
--> statement-breakpoint
UPDATE "missions" SET "composedGoal" = "context"->'composition'->>'goal' WHERE "composedGoal" IS NULL AND ("context"->'composition'->>'goal') IN ('grow', 'manage');
--> statement-breakpoint
UPDATE "missions" SET "composedVertical" = "context"->'composition'->>'vertical' WHERE "composedVertical" IS NULL AND jsonb_typeof("context"->'composition'->'vertical') = 'string' AND btrim("context"->'composition'->>'vertical') <> '' AND length("context"->'composition'->>'vertical') <= 40;
--> statement-breakpoint
UPDATE "missions" SET "composedMonthIndex" = ("context"->'composition'->>'monthIndex')::int WHERE "composedMonthIndex" IS NULL AND jsonb_typeof("context"->'composition'->'monthIndex') = 'number' AND ("context"->'composition'->>'monthIndex') ~ '^[1-9][0-9]{0,3}$';
--> statement-breakpoint
INSERT INTO "goalPlanMonths" ("businessId", "missionId", "position", "tacticKeys")
SELECT m."businessId", m."id", e.n - 1, ARRAY(SELECT k.v FROM jsonb_array_elements_text(e.v->'tacticKeys') WITH ORDINALITY k(v, i) ORDER BY k.i)
FROM "missions" m, jsonb_array_elements(m."context"->'composition'->'months') WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(m."context"->'composition'->'months') = 'array' AND jsonb_typeof(e.v->'tacticKeys') = 'array'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(e.v->'tacticKeys') x WHERE jsonb_typeof(x) <> 'string')
ON CONFLICT ("missionId", "position") DO NOTHING;
--> statement-breakpoint
UPDATE "missions" SET "proposedSubgoal" = "context"->'autoProposed'->>'subgoal' WHERE "proposedSubgoal" IS NULL AND jsonb_typeof("context"->'autoProposed'->'subgoal') = 'string' AND btrim("context"->'autoProposed'->>'subgoal') <> '' AND length("context"->'autoProposed'->>'subgoal') <= 80;
--> statement-breakpoint
UPDATE "missions" SET "proposedGap" = "context"->'autoProposed'->>'gap' WHERE "proposedGap" IS NULL AND jsonb_typeof("context"->'autoProposed'->'gap') = 'string' AND btrim("context"->'autoProposed'->>'gap') <> '' AND length("context"->'autoProposed'->>'gap') <= 80;
--> statement-breakpoint
UPDATE "missions" SET "starterSubgoal" = "context"->'starter'->>'subgoal' WHERE "starterSubgoal" IS NULL AND jsonb_typeof("context"->'starter'->'subgoal') = 'string' AND btrim("context"->'starter'->>'subgoal') <> '' AND length("context"->'starter'->>'subgoal') <= 80;
--> statement-breakpoint
INSERT INTO "goalOmittedTactics" ("businessId", "missionId", "position", "tacticKey", "title", "reason", "detail", "doneAt", "goalId")
SELECT m."businessId", m."id", e.n - 1, e.v->>'key', e.v->>'title', e.v->>'reason', e.v->>'detail',
  CASE WHEN jsonb_typeof(e.v->'at') = 'string' THEN (e.v->>'at')::timestamptz END,
  CASE WHEN jsonb_typeof(e.v->'goalId') = 'number' THEN (e.v->>'goalId')::int END
FROM "missions" m, jsonb_array_elements(m."context"->'starter'->'omitted') WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(m."context"->'starter'->'omitted') = 'array'
  AND jsonb_typeof(e.v->'key') = 'string' AND length(e.v->>'key') <= 160
  AND jsonb_typeof(e.v->'title') = 'string' AND length(e.v->>'title') <= 512
  AND (e.v->>'reason') IN ('done', 'scheduled', 'state', 'same', 'owner-cap')
  AND jsonb_typeof(e.v->'detail') = 'string'
  AND (e.v->'at' IS NULL OR jsonb_typeof(e.v->'at') = 'null' OR (jsonb_typeof(e.v->'at') = 'string' AND (e.v->>'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})?)?$'))
  AND (e.v->'goalId' IS NULL OR jsonb_typeof(e.v->'goalId') = 'null' OR (jsonb_typeof(e.v->'goalId') = 'number' AND (e.v->>'goalId') ~ '^[0-9]{1,9}$'))
ON CONFLICT ("missionId", "position") DO NOTHING;
--> statement-breakpoint
-- missionMoves.actions and .brief
UPDATE "missionMoves" SET "actionNames" = ARRAY(SELECT e.v FROM jsonb_array_elements_text("missionMoves"."actions") WITH ORDINALITY e(v, n) ORDER BY e.n)
  WHERE "actionNames" IS NULL AND jsonb_typeof("actions") = 'array' AND jsonb_array_length("actions") > 0
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("missionMoves"."actions") x WHERE jsonb_typeof(x) <> 'string');
--> statement-breakpoint
UPDATE "missionMoves" SET "briefVerdict" = "brief"->>'verdict' WHERE "briefVerdict" IS NULL AND ("brief"->>'verdict') IN ('go', 'not_yet', 'go_if');
--> statement-breakpoint
UPDATE "missionMoves" SET "briefHeadline" = "brief"->>'headline' WHERE "briefHeadline" IS NULL AND jsonb_typeof("brief"->'headline') = 'string' AND btrim("brief"->>'headline') <> '';
--> statement-breakpoint
UPDATE "missionMoves" SET "briefConfidence" = "brief"->>'confidence' WHERE "briefConfidence" IS NULL AND ("brief"->>'confidence') IN ('solid', 'thin');
--> statement-breakpoint
UPDATE "missionMoves" SET "briefSetup" = "brief"->'numbers'->>'setup' WHERE "briefSetup" IS NULL AND jsonb_typeof("brief"->'numbers'->'setup') = 'string' AND btrim("brief"->'numbers'->>'setup') <> '';
--> statement-breakpoint
UPDATE "missionMoves" SET "briefPrice" = "brief"->'numbers'->>'price' WHERE "briefPrice" IS NULL AND jsonb_typeof("brief"->'numbers'->'price') = 'string' AND btrim("brief"->'numbers'->>'price') <> '';
--> statement-breakpoint
UPDATE "missionMoves" SET "briefBreakEven" = "brief"->'numbers'->>'breakEven' WHERE "briefBreakEven" IS NULL AND jsonb_typeof("brief"->'numbers'->'breakEven') = 'string' AND btrim("brief"->'numbers'->>'breakEven') <> '';
--> statement-breakpoint
UPDATE "missionMoves" SET "briefWouldChange" = ARRAY(SELECT e.v FROM jsonb_array_elements_text("missionMoves"."brief"->'wouldChange') WITH ORDINALITY e(v, n) ORDER BY e.n)
  WHERE "briefWouldChange" IS NULL AND jsonb_typeof("brief"->'wouldChange') = 'array' AND jsonb_array_length("brief"->'wouldChange') > 0
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("missionMoves"."brief"->'wouldChange') x WHERE jsonb_typeof(x) <> 'string');
--> statement-breakpoint
UPDATE "missionMoves" SET "briefNextMoves" = ARRAY(SELECT e.v FROM jsonb_array_elements_text("missionMoves"."brief"->'nextMoves') WITH ORDINALITY e(v, n) ORDER BY e.n)
  WHERE "briefNextMoves" IS NULL AND jsonb_typeof("brief"->'nextMoves') = 'array' AND jsonb_array_length("brief"->'nextMoves') > 0
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("missionMoves"."brief"->'nextMoves') x WHERE jsonb_typeof(x) <> 'string');
--> statement-breakpoint
-- The brief's lines, in its order: reasons, then blockers, then one line per evidence step, then the tiles; each line's
-- position counts every line before it, so a line that does not read keeps its place and is counted below.
INSERT INTO "goalStepBriefLines" ("businessId", "moveId", "position", "part", "text", "fromStep", "level", "label", "sub")
SELECT x."businessId", x."id", x.pos, x.part, x.txt, x.from_step, x.lvl, x.lbl, x.sb FROM (
  SELECT mm."businessId", mm."id", e.n - 1 AS pos, 'reason' AS part, e.v->>'text' AS txt,
    CASE WHEN jsonb_typeof(e.v->'from') = 'number' AND (e.v->>'from') ~ '^[0-9]{1,4}$' THEN (e.v->>'from')::int END AS from_step,
    NULL::text AS lvl, NULL::text AS lbl, NULL::text AS sb, e.v
  FROM "missionMoves" mm, jsonb_array_elements(CASE WHEN jsonb_typeof(mm."brief"->'reasons') = 'array' THEN mm."brief"->'reasons' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
  UNION ALL
  SELECT mm."businessId", mm."id", (CASE WHEN jsonb_typeof(mm."brief"->'reasons') = 'array' THEN jsonb_array_length(mm."brief"->'reasons') ELSE 0 END) + e.n - 1, 'blocker', e.v->>'text',
    NULL, CASE WHEN jsonb_typeof(e.v->'level') = 'string' AND btrim(e.v->>'level') <> '' THEN e.v->>'level' END, NULL, NULL, e.v
  FROM "missionMoves" mm, jsonb_array_elements(CASE WHEN jsonb_typeof(mm."brief"->'blockers') = 'array' THEN mm."brief"->'blockers' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
  UNION ALL
  SELECT mm."businessId", mm."id", (CASE WHEN jsonb_typeof(mm."brief"->'reasons') = 'array' THEN jsonb_array_length(mm."brief"->'reasons') ELSE 0 END)
      + (CASE WHEN jsonb_typeof(mm."brief"->'blockers') = 'array' THEN jsonb_array_length(mm."brief"->'blockers') ELSE 0 END) + e.n - 1, 'summary', e.v->>'text',
    CASE WHEN jsonb_typeof(e.v->'from') = 'number' AND (e.v->>'from') ~ '^[0-9]{1,4}$' THEN (e.v->>'from')::int END, NULL, NULL, NULL, e.v
  FROM "missionMoves" mm, jsonb_array_elements(CASE WHEN jsonb_typeof(mm."brief"->'stepSummaries') = 'array' THEN mm."brief"->'stepSummaries' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
  UNION ALL
  SELECT mm."businessId", mm."id", (CASE WHEN jsonb_typeof(mm."brief"->'reasons') = 'array' THEN jsonb_array_length(mm."brief"->'reasons') ELSE 0 END)
      + (CASE WHEN jsonb_typeof(mm."brief"->'blockers') = 'array' THEN jsonb_array_length(mm."brief"->'blockers') ELSE 0 END)
      + (CASE WHEN jsonb_typeof(mm."brief"->'stepSummaries') = 'array' THEN jsonb_array_length(mm."brief"->'stepSummaries') ELSE 0 END) + e.n - 1, 'tile', e.v->>'value',
    CASE WHEN jsonb_typeof(e.v->'from') = 'number' AND (e.v->>'from') ~ '^[0-9]{1,4}$' THEN (e.v->>'from')::int END, NULL,
    CASE WHEN jsonb_typeof(e.v->'label') = 'string' THEN e.v->>'label' END, CASE WHEN jsonb_typeof(e.v->'sub') = 'string' AND btrim(e.v->>'sub') <> '' THEN e.v->>'sub' END, e.v
  FROM "missionMoves" mm, jsonb_array_elements(CASE WHEN jsonb_typeof(mm."brief"->'tiles') = 'array' THEN mm."brief"->'tiles' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
) x
WHERE jsonb_typeof(x.v) = 'object' AND x.txt IS NOT NULL AND btrim(x.txt) <> ''
  AND (x.part = 'blocker' OR x.from_step IS NOT NULL)
  AND (x.part <> 'tile' OR x.lbl IS NOT NULL)
ON CONFLICT ("moveId", "position") DO NOTHING;
--> statement-breakpoint
-- opportunities.sourceRef
UPDATE "opportunities" SET "refKind" = "sourceRef"->>'kind' WHERE "refKind" IS NULL AND jsonb_typeof("sourceRef"->'kind') = 'string' AND btrim("sourceRef"->>'kind') <> '' AND length("sourceRef"->>'kind') <= 24;
--> statement-breakpoint
UPDATE "opportunities" SET "refId" = ("sourceRef"->>'id')::int WHERE "refId" IS NULL AND jsonb_typeof("sourceRef"->'id') = 'number' AND ("sourceRef"->>'id') ~ '^[0-9]{1,9}$';
--> statement-breakpoint
UPDATE "opportunities" SET "refIds" = ARRAY(SELECT (e.v)::int FROM jsonb_array_elements_text("opportunities"."sourceRef"->'ids') WITH ORDINALITY e(v, n) ORDER BY e.n)
  WHERE "refIds" IS NULL AND jsonb_typeof("sourceRef"->'ids') = 'array' AND jsonb_array_length("sourceRef"->'ids') > 0
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("opportunities"."sourceRef"->'ids') x WHERE jsonb_typeof(x) <> 'number' OR (x #>> '{}') !~ '^[0-9]{1,9}$');
--> statement-breakpoint
UPDATE "opportunities" SET "refCount" = ("sourceRef"->>'count')::int WHERE "refCount" IS NULL AND jsonb_typeof("sourceRef"->'count') = 'number' AND ("sourceRef"->>'count') ~ '^[0-9]{1,9}$';
--> statement-breakpoint
UPDATE "opportunities" SET "refSource" = "sourceRef"->>'source' WHERE "refSource" IS NULL AND ("sourceRef"->>'source') IN ('eventbrite', 'google_news', 'gdelt', 'perplexity', 'chatgpt', 'google_ai', 'places');
--> statement-breakpoint
UPDATE "opportunities" SET "refUrl" = "sourceRef"->>'url' WHERE "refUrl" IS NULL AND jsonb_typeof("sourceRef"->'url') = 'string' AND btrim("sourceRef"->>'url') <> '';
--> statement-breakpoint
UPDATE "opportunities" SET "entityName" = "sourceRef"->'entity'->>'name' WHERE "entityName" IS NULL AND jsonb_typeof("sourceRef"->'entity'->'name') = 'string' AND btrim("sourceRef"->'entity'->>'name') <> '';
--> statement-breakpoint
UPDATE "opportunities" SET "entityPlaceId" = "sourceRef"->'entity'->>'placeId' WHERE "entityPlaceId" IS NULL AND jsonb_typeof("sourceRef"->'entity'->'placeId') = 'string' AND btrim("sourceRef"->'entity'->>'placeId') <> '' AND length("sourceRef"->'entity'->>'placeId') <= 255;
--> statement-breakpoint
UPDATE "opportunities" SET "entityConsumerFacing" = ("sourceRef"->'entity'->>'consumerFacing')::boolean WHERE "entityConsumerFacing" IS NULL AND jsonb_typeof("sourceRef"->'entity'->'consumerFacing') = 'boolean';
--> statement-breakpoint
UPDATE "opportunities" SET "distanceMiles" = ("sourceRef"->>'distanceMiles')::float8 WHERE "distanceMiles" IS NULL AND (CASE WHEN jsonb_typeof("sourceRef"->'distanceMiles') = 'number' THEN ("sourceRef"->>'distanceMiles')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "opportunities" SET "distanceMiles" = ("sourceRef"->'entity'->>'distanceMiles')::float8 WHERE "distanceMiles" IS NULL AND (CASE WHEN jsonb_typeof("sourceRef"->'entity'->'distanceMiles') = 'number' THEN ("sourceRef"->'entity'->>'distanceMiles')::float8 >= 0 ELSE false END);
--> statement-breakpoint
UPDATE "opportunities" SET "startsAt" = to_timestamp(("sourceRef"->>'startsAt')::float8 / 1000.0) WHERE "startsAt" IS NULL AND (CASE WHEN jsonb_typeof("sourceRef"->'startsAt') = 'number' THEN ("sourceRef"->>'startsAt')::float8 > 0 ELSE false END);
--> statement-breakpoint
UPDATE "opportunities" SET "publishedAt" = to_timestamp(("sourceRef"->>'publishedAt')::float8 / 1000.0) WHERE "publishedAt" IS NULL AND (CASE WHEN jsonb_typeof("sourceRef"->'publishedAt') = 'number' THEN ("sourceRef"->>'publishedAt')::float8 > 0 ELSE false END);
--> statement-breakpoint
UPDATE "opportunities" SET "actionable" = ("sourceRef"->>'actionable')::boolean WHERE "actionable" IS NULL AND jsonb_typeof("sourceRef"->'actionable') = 'boolean';
--> statement-breakpoint
UPDATE "opportunities" SET "story" = "sourceRef"->>'story' WHERE "story" IS NULL AND ("sourceRef"->>'story') IN ('opening', 'closing', 'moving', 'expanding', 'event', 'other');
--> statement-breakpoint
-- opportunities.outcome
UPDATE "opportunities" SET "outcomeStatus" = "outcome"->>'status' WHERE "outcomeStatus" IS NULL AND jsonb_typeof("outcome"->'status') = 'string' AND btrim("outcome"->>'status') <> '' AND length("outcome"->>'status') <= 24;
--> statement-breakpoint
UPDATE "opportunities" SET "outcomeDetail" = "outcome"->>'detail' WHERE "outcomeDetail" IS NULL AND jsonb_typeof("outcome"->'detail') = 'string' AND btrim("outcome"->>'detail') <> '';
--> statement-breakpoint
UPDATE "opportunities" SET "outcomeTaskId" = ("outcome"->>'taskId')::int WHERE "outcomeTaskId" IS NULL AND jsonb_typeof("outcome"->'taskId') = 'number' AND ("outcome"->>'taskId') ~ '^[0-9]{1,9}$';
--> statement-breakpoint
UPDATE "opportunities" SET "outcomeGoalKey" = "outcome"->>'goalKey' WHERE "outcomeGoalKey" IS NULL AND jsonb_typeof("outcome"->'goalKey') = 'string' AND btrim("outcome"->>'goalKey') <> '' AND length("outcome"->>'goalKey') <= 120;
--> statement-breakpoint
UPDATE "opportunities" SET "outcomeVia" = "outcome"->>'via' WHERE "outcomeVia" IS NULL AND jsonb_typeof("outcome"->'via') = 'string' AND btrim("outcome"->>'via') <> '' AND length("outcome"->>'via') <= 24;
--> statement-breakpoint
UPDATE "opportunities" SET "outcomeAction" = "outcome"->>'action' WHERE "outcomeAction" IS NULL AND jsonb_typeof("outcome"->'action') = 'string' AND btrim("outcome"->>'action') <> '' AND length("outcome"->>'action') <= 64;
--> statement-breakpoint
UPDATE "opportunities" SET "outcomeAt" = ("outcome"->>'at')::timestamptz WHERE "outcomeAt" IS NULL AND jsonb_typeof("outcome"->'at') = 'string'
  AND ("outcome"->>'at') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$';
--> statement-breakpoint
-- growthIntel.payload: each window's own day and country, then its news and ideas
UPDATE "growthIntel" SET "weekGeneratedAt" = ("payload"->'week'->>'generatedAt')::timestamptz WHERE "weekGeneratedAt" IS NULL AND jsonb_typeof("payload"->'week'->'generatedAt') = 'string'
  AND ("payload"->'week'->>'generatedAt') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$';
--> statement-breakpoint
UPDATE "growthIntel" SET "anyGeneratedAt" = ("payload"->'any'->>'generatedAt')::timestamptz WHERE "anyGeneratedAt" IS NULL AND jsonb_typeof("payload"->'any'->'generatedAt') = 'string'
  AND ("payload"->'any'->>'generatedAt') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$';
--> statement-breakpoint
UPDATE "growthIntel" SET "weekCountry" = "payload"->'week'->>'country' WHERE "weekCountry" IS NULL AND ("payload"->'week'->>'country') ~ '^[A-Z]{2}$';
--> statement-breakpoint
UPDATE "growthIntel" SET "anyCountry" = "payload"->'any'->>'country' WHERE "anyCountry" IS NULL AND ("payload"->'any'->>'country') ~ '^[A-Z]{2}$';
--> statement-breakpoint
INSERT INTO "growthReadNews" ("businessId", "growthIntelId", "window", "position", "title", "whyItMatters", "sourceUrl", "publishedAt")
SELECT g."businessId", g."id", w.w, e.n - 1, e.v->>'title', coalesce(e.v->>'whyItMatters', ''), e.v->>'sourceUrl',
  CASE WHEN jsonb_typeof(e.v->'publishedAt') = 'string' THEN (e.v->>'publishedAt')::timestamptz END
FROM "growthIntel" g, (VALUES ('week'), ('any')) w(w), jsonb_array_elements(CASE WHEN jsonb_typeof(g."payload"->w.w->'news') = 'array' THEN g."payload"->w.w->'news' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v->'title') = 'string' AND btrim(e.v->>'title') <> '' AND jsonb_typeof(e.v->'sourceUrl') = 'string' AND btrim(e.v->>'sourceUrl') <> ''
  AND (e.v->'whyItMatters' IS NULL OR jsonb_typeof(e.v->'whyItMatters') = 'string')
  AND (e.v->'publishedAt' IS NULL OR jsonb_typeof(e.v->'publishedAt') = 'null' OR (jsonb_typeof(e.v->'publishedAt') = 'string'
    AND (e.v->>'publishedAt') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})?)?$'))
ON CONFLICT ("growthIntelId", "window", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "growthReadIdeas" ("businessId", "growthIntelId", "window", "position", "description", "sourceUrl", "tool")
SELECT g."businessId", g."id", w.w, e.n - 1, e.v->>'description', coalesce(e.v->>'sourceUrl', ''), coalesce(e.v->>'tool', '')
FROM "growthIntel" g, (VALUES ('week'), ('any')) w(w), jsonb_array_elements(CASE WHEN jsonb_typeof(g."payload"->w.w->'opportunities') = 'array' THEN g."payload"->w.w->'opportunities' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v->'description') = 'string' AND btrim(e.v->>'description') <> ''
  AND (e.v->'sourceUrl' IS NULL OR jsonb_typeof(e.v->'sourceUrl') = 'string')
  AND (e.v->'tool' IS NULL OR (jsonb_typeof(e.v->'tool') = 'string' AND length(e.v->>'tool') <= 24))
ON CONFLICT ("growthIntelId", "window", "position") DO NOTHING;
--> statement-breakpoint
-- reviewItems.payload: the values read out of it (its verbatim rows stay, a document)
UPDATE "reviewItems" SET "fileKey" = "payload"->>'fileKey' WHERE "fileKey" IS NULL AND jsonb_typeof("payload"->'fileKey') = 'string' AND btrim("payload"->>'fileKey') <> '' AND length("payload"->>'fileKey') <= 1024;
--> statement-breakpoint
UPDATE "reviewItems" SET "decision" = "payload"->>'decision' WHERE "decision" IS NULL AND ("payload"->>'decision') IN ('approve', 'changes');
--> statement-breakpoint
UPDATE "reviewItems" SET "reaction" = "payload"->>'reaction' WHERE "reaction" IS NULL AND ("payload"->>'reaction') IN ('like', 'pass');
--> statement-breakpoint
UPDATE "reviewItems" SET "fromName" = "payload"->>'name' WHERE "fromName" IS NULL AND jsonb_typeof("payload"->'name') = 'string' AND btrim("payload"->>'name') <> '' AND length("payload"->>'name') <= 120;
--> statement-breakpoint
UPDATE "reviewItems" SET "comment" = "payload"->>'comment' WHERE "comment" IS NULL AND jsonb_typeof("payload"->'comment') = 'string' AND btrim("payload"->>'comment') <> '';
--> statement-breakpoint
UPDATE "reviewItems" SET "comment" = "payload"->>'note' WHERE "comment" IS NULL AND jsonb_typeof("payload"->'note') = 'string' AND btrim("payload"->>'note') <> '';
--> statement-breakpoint
UPDATE "reviewItems" SET "propertyAddress" = "payload"->>'property' WHERE "propertyAddress" IS NULL AND jsonb_typeof("payload"->'property') = 'string' AND btrim("payload"->>'property') <> '';
--> statement-breakpoint
-- geoAuditReports: the engines' standing, from the words our code (and the public audit) wrote, one fixed list
UPDATE "geoAuditReports" SET "chatgptStanding" = CASE "chatgptVisibility" WHEN 'Not Found' THEN 'not_found' WHEN 'Rarely Mentioned' THEN 'rarely_mentioned' WHEN 'Sometimes Mentioned' THEN 'sometimes_mentioned'
    WHEN 'Frequently Cited' THEN 'frequently_cited' WHEN 'Not analyzed yet' THEN 'not_analyzed' WHEN 'Mentioned' THEN 'mentioned' WHEN 'Featured' THEN 'featured' END
  WHERE "chatgptStanding" IS NULL AND "chatgptVisibility" IN ('Not Found', 'Rarely Mentioned', 'Sometimes Mentioned', 'Frequently Cited', 'Not analyzed yet', 'Mentioned', 'Featured');
--> statement-breakpoint
UPDATE "geoAuditReports" SET "perplexityStanding" = CASE "perplexityVisibility" WHEN 'Not Found' THEN 'not_found' WHEN 'Rarely Mentioned' THEN 'rarely_mentioned' WHEN 'Sometimes Mentioned' THEN 'sometimes_mentioned'
    WHEN 'Frequently Cited' THEN 'frequently_cited' WHEN 'Not analyzed yet' THEN 'not_analyzed' WHEN 'Mentioned' THEN 'mentioned' WHEN 'Featured' THEN 'featured' END
  WHERE "perplexityStanding" IS NULL AND "perplexityVisibility" IN ('Not Found', 'Rarely Mentioned', 'Sometimes Mentioned', 'Frequently Cited', 'Not analyzed yet', 'Mentioned', 'Featured');
--> statement-breakpoint
UPDATE "geoAuditReports" SET "googleAiStanding" = CASE "googleAiVisibility" WHEN 'Not Found' THEN 'not_found' WHEN 'Rarely Mentioned' THEN 'rarely_mentioned' WHEN 'Sometimes Mentioned' THEN 'sometimes_mentioned'
    WHEN 'Frequently Cited' THEN 'frequently_cited' WHEN 'Not analyzed yet' THEN 'not_analyzed' WHEN 'Mentioned' THEN 'mentioned' WHEN 'Featured' THEN 'featured' END
  WHERE "googleAiStanding" IS NULL AND "googleAiVisibility" IN ('Not Found', 'Rarely Mentioned', 'Sometimes Mentioned', 'Frequently Cited', 'Not analyzed yet', 'Mentioned', 'Featured');
--> statement-breakpoint
UPDATE "geoAuditReports" SET "topIssueLines" = ARRAY(SELECT e.v FROM jsonb_array_elements_text("geoAuditReports"."topIssues") WITH ORDINALITY e(v, n) ORDER BY e.n)
  WHERE "topIssueLines" IS NULL AND jsonb_typeof("topIssues") = 'array' AND jsonb_array_length("topIssues") > 0
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("geoAuditReports"."topIssues") x WHERE jsonb_typeof(x) <> 'string');
--> statement-breakpoint
UPDATE "geoAuditReports" SET "quickWinLines" = ARRAY(SELECT e.v FROM jsonb_array_elements_text("geoAuditReports"."quickWins") WITH ORDINALITY e(v, n) ORDER BY e.n)
  WHERE "quickWinLines" IS NULL AND jsonb_typeof("quickWins") = 'array' AND jsonb_array_length("quickWins") > 0
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements("geoAuditReports"."quickWins") x WHERE jsonb_typeof(x) <> 'string');
--> statement-breakpoint
-- ===== THE COUNT: every value still only in JSON (or words) is listed and counted; any at all stops the release =====
DO $$
DECLARE
  r record;
  cnt integer;
  total integer := 0;
BEGIN
  -- missions.context
  cnt := 0;
  FOR r IN SELECT m."id", e.k, e.v FROM "missions" m, jsonb_each(CASE WHEN jsonb_typeof(m."context") = 'object' THEN m."context" ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND NOT (
      (e.k = 'autopilot' AND m."autopilot" IS NOT NULL) OR e.k IN ('composition', 'autoProposed', 'starter')) LOOP
    RAISE NOTICE 'leftover missions.context #%: % = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT m."id", e.k, e.v FROM "missions" m, jsonb_each(CASE WHEN jsonb_typeof(m."context"->'composition') = 'object' THEN m."context"->'composition' ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND NOT (
      (e.k = 'goal' AND m."composedGoal" IS NOT NULL) OR (e.k = 'vertical' AND m."composedVertical" IS NOT NULL)
      OR (e.k = 'monthIndex' AND m."composedMonthIndex" IS NOT NULL) OR (e.k = 'months' AND jsonb_typeof(e.v) = 'array')) LOOP
    RAISE NOTICE 'leftover missions.context #%: composition.% = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT m."id", e.n, e.v FROM "missions" m, jsonb_array_elements(CASE WHEN jsonb_typeof(m."context"->'composition'->'months') = 'array' THEN m."context"->'composition'->'months' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE NOT EXISTS (SELECT 1 FROM "goalPlanMonths" c WHERE c."missionId" = m."id" AND c."position" = e.n - 1) LOOP
    RAISE NOTICE 'leftover missions.context #%: composition.months[%] = %', r.id, r.n - 1, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT m."id", e.k, e.v FROM "missions" m, jsonb_each(CASE WHEN jsonb_typeof(m."context"->'autoProposed') = 'object' THEN m."context"->'autoProposed' ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '""'::jsonb) AND NOT ((e.k = 'subgoal' AND m."proposedSubgoal" IS NOT NULL) OR (e.k = 'gap' AND m."proposedGap" IS NOT NULL)) LOOP
    RAISE NOTICE 'leftover missions.context #%: autoProposed.% = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT m."id", e.k, e.v FROM "missions" m, jsonb_each(CASE WHEN jsonb_typeof(m."context"->'starter') = 'object' THEN m."context"->'starter' ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb) AND NOT ((e.k = 'subgoal' AND m."starterSubgoal" IS NOT NULL) OR (e.k = 'omitted' AND jsonb_typeof(e.v) = 'array')) LOOP
    RAISE NOTICE 'leftover missions.context #%: starter.% = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT m."id", e.n, e.v FROM "missions" m, jsonb_array_elements(CASE WHEN jsonb_typeof(m."context"->'starter'->'omitted') = 'array' THEN m."context"->'starter'->'omitted' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE NOT EXISTS (SELECT 1 FROM "goalOmittedTactics" c WHERE c."missionId" = m."id" AND c."position" = e.n - 1) LOOP
    RAISE NOTICE 'leftover missions.context #%: starter.omitted[%] = %', r.id, r.n - 1, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT "id", "context" AS v FROM "missions" WHERE "context" IS NOT NULL AND jsonb_typeof("context") NOT IN ('object', 'null') LOOP
    RAISE NOTICE 'leftover missions.context #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'missions.context: % leftover', cnt; total := total + cnt;

  -- missionMoves.actions
  cnt := 0;
  FOR r IN SELECT "id", "actions" AS v FROM "missionMoves"
    WHERE "actions" IS NOT NULL AND "actions" NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND "actionNames" IS NULL LOOP
    RAISE NOTICE 'leftover missionMoves.actions #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'missionMoves.actions: % leftover', cnt; total := total + cnt;

  -- missionMoves.brief
  cnt := 0;
  FOR r IN SELECT mm."id", e.k, e.v FROM "missionMoves" mm, jsonb_each(CASE WHEN jsonb_typeof(mm."brief") = 'object' THEN mm."brief" ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND NOT (
      (e.k = 'verdict' AND mm."briefVerdict" IS NOT NULL) OR (e.k = 'headline' AND mm."briefHeadline" IS NOT NULL)
      OR (e.k = 'confidence' AND mm."briefConfidence" IS NOT NULL) OR (e.k = 'wouldChange' AND mm."briefWouldChange" IS NOT NULL)
      OR (e.k = 'nextMoves' AND mm."briefNextMoves" IS NOT NULL) OR (e.k IN ('reasons', 'blockers', 'stepSummaries', 'tiles') AND jsonb_typeof(e.v) = 'array')
      OR (e.k = 'numbers' AND jsonb_typeof(e.v) = 'object')) LOOP
    RAISE NOTICE 'leftover missionMoves.brief #%: % = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT mm."id", e.k, e.v FROM "missionMoves" mm, jsonb_each(CASE WHEN jsonb_typeof(mm."brief"->'numbers') = 'object' THEN mm."brief"->'numbers' ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '""'::jsonb) AND NOT ((e.k = 'setup' AND mm."briefSetup" IS NOT NULL) OR (e.k = 'price' AND mm."briefPrice" IS NOT NULL) OR (e.k = 'breakEven' AND mm."briefBreakEven" IS NOT NULL)) LOOP
    RAISE NOTICE 'leftover missionMoves.brief #%: numbers.% = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  -- each line, at its place in the brief's order
  FOR r IN SELECT x."id", x.pos, x.v FROM (
      SELECT mm."id", e.n - 1 AS pos, e.v FROM "missionMoves" mm, jsonb_array_elements(CASE WHEN jsonb_typeof(mm."brief"->'reasons') = 'array' THEN mm."brief"->'reasons' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      UNION ALL
      SELECT mm."id", (CASE WHEN jsonb_typeof(mm."brief"->'reasons') = 'array' THEN jsonb_array_length(mm."brief"->'reasons') ELSE 0 END) + e.n - 1, e.v
      FROM "missionMoves" mm, jsonb_array_elements(CASE WHEN jsonb_typeof(mm."brief"->'blockers') = 'array' THEN mm."brief"->'blockers' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      UNION ALL
      SELECT mm."id", (CASE WHEN jsonb_typeof(mm."brief"->'reasons') = 'array' THEN jsonb_array_length(mm."brief"->'reasons') ELSE 0 END)
        + (CASE WHEN jsonb_typeof(mm."brief"->'blockers') = 'array' THEN jsonb_array_length(mm."brief"->'blockers') ELSE 0 END) + e.n - 1, e.v
      FROM "missionMoves" mm, jsonb_array_elements(CASE WHEN jsonb_typeof(mm."brief"->'stepSummaries') = 'array' THEN mm."brief"->'stepSummaries' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      UNION ALL
      SELECT mm."id", (CASE WHEN jsonb_typeof(mm."brief"->'reasons') = 'array' THEN jsonb_array_length(mm."brief"->'reasons') ELSE 0 END)
        + (CASE WHEN jsonb_typeof(mm."brief"->'blockers') = 'array' THEN jsonb_array_length(mm."brief"->'blockers') ELSE 0 END)
        + (CASE WHEN jsonb_typeof(mm."brief"->'stepSummaries') = 'array' THEN jsonb_array_length(mm."brief"->'stepSummaries') ELSE 0 END) + e.n - 1, e.v
      FROM "missionMoves" mm, jsonb_array_elements(CASE WHEN jsonb_typeof(mm."brief"->'tiles') = 'array' THEN mm."brief"->'tiles' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    ) x WHERE NOT EXISTS (SELECT 1 FROM "goalStepBriefLines" c WHERE c."moveId" = x."id" AND c."position" = x.pos) LOOP
    RAISE NOTICE 'leftover missionMoves.brief #%: line % = %', r.id, r.pos, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT "id", "brief" AS v FROM "missionMoves" WHERE "brief" IS NOT NULL AND jsonb_typeof("brief") NOT IN ('object', 'null') LOOP
    RAISE NOTICE 'leftover missionMoves.brief #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'missionMoves.brief: % leftover', cnt; total := total + cnt;

  -- opportunities.sourceRef
  cnt := 0;
  FOR r IN SELECT o."id", e.k, e.v FROM "opportunities" o, jsonb_each(CASE WHEN jsonb_typeof(o."sourceRef") = 'object' THEN o."sourceRef" ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND NOT (
      (e.k = 'kind' AND o."refKind" IS NOT NULL) OR (e.k = 'id' AND o."refId" IS NOT NULL) OR (e.k = 'ids' AND o."refIds" IS NOT NULL)
      OR (e.k = 'count' AND o."refCount" IS NOT NULL) OR (e.k = 'source' AND o."refSource" IS NOT NULL) OR (e.k = 'url' AND o."refUrl" IS NOT NULL)
      OR (e.k = 'entity' AND jsonb_typeof(e.v) = 'object') OR (e.k = 'distanceMiles' AND o."distanceMiles" IS NOT NULL)
      OR (e.k = 'startsAt' AND o."startsAt" IS NOT NULL) OR (e.k = 'publishedAt' AND o."publishedAt" IS NOT NULL)
      OR (e.k = 'actionable' AND o."actionable" IS NOT NULL) OR (e.k = 'story' AND o."story" IS NOT NULL)) LOOP
    RAISE NOTICE 'leftover opportunities.sourceRef #%: % = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT o."id", e.k, e.v FROM "opportunities" o, jsonb_each(CASE WHEN jsonb_typeof(o."sourceRef"->'entity') = 'object' THEN o."sourceRef"->'entity' ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '""'::jsonb) AND NOT (
      (e.k = 'name' AND o."entityName" IS NOT NULL) OR (e.k = 'placeId' AND o."entityPlaceId" IS NOT NULL)
      OR (e.k = 'consumerFacing' AND o."entityConsumerFacing" IS NOT NULL)
      OR (e.k = 'distanceMiles' AND jsonb_typeof(e.v) = 'number' AND o."distanceMiles" = (e.v #>> '{}')::float8)) LOOP
    RAISE NOTICE 'leftover opportunities.sourceRef #%: entity.% = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT "id", "sourceRef" AS v FROM "opportunities" WHERE "sourceRef" IS NOT NULL AND jsonb_typeof("sourceRef") NOT IN ('object', 'null') LOOP
    RAISE NOTICE 'leftover opportunities.sourceRef #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'opportunities.sourceRef: % leftover', cnt; total := total + cnt;

  -- opportunities.outcome
  cnt := 0;
  FOR r IN SELECT o."id", e.k, e.v FROM "opportunities" o, jsonb_each(CASE WHEN jsonb_typeof(o."outcome") = 'object' THEN o."outcome" ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND NOT (
      (e.k = 'status' AND o."outcomeStatus" IS NOT NULL) OR (e.k = 'detail' AND o."outcomeDetail" IS NOT NULL) OR (e.k = 'taskId' AND o."outcomeTaskId" IS NOT NULL)
      OR (e.k = 'goalKey' AND o."outcomeGoalKey" IS NOT NULL) OR (e.k = 'via' AND o."outcomeVia" IS NOT NULL) OR (e.k = 'action' AND o."outcomeAction" IS NOT NULL)
      OR (e.k = 'at' AND o."outcomeAt" IS NOT NULL)) LOOP
    RAISE NOTICE 'leftover opportunities.outcome #%: % = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT "id", "outcome" AS v FROM "opportunities" WHERE "outcome" IS NOT NULL AND jsonb_typeof("outcome") NOT IN ('object', 'null') LOOP
    RAISE NOTICE 'leftover opportunities.outcome #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'opportunities.outcome: % leftover', cnt; total := total + cnt;

  -- growthIntel.payload
  cnt := 0;
  FOR r IN SELECT g."id", e.k, e.v FROM "growthIntel" g, jsonb_each(CASE WHEN jsonb_typeof(g."payload") = 'object' THEN g."payload" ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '{}'::jsonb) AND NOT (e.k IN ('week', 'any') AND jsonb_typeof(e.v) = 'object') LOOP
    RAISE NOTICE 'leftover growthIntel.payload #%: % = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT g."id", w.w, e.k, e.v FROM "growthIntel" g, (VALUES ('week'), ('any')) w(w),
      jsonb_each(CASE WHEN jsonb_typeof(g."payload"->w.w) = 'object' THEN g."payload"->w.w ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND NOT (
      (e.k = 'generatedAt' AND (CASE WHEN w.w = 'week' THEN g."weekGeneratedAt" ELSE g."anyGeneratedAt" END) IS NOT NULL)
      OR (e.k = 'country' AND (CASE WHEN w.w = 'week' THEN g."weekCountry" ELSE g."anyCountry" END) IS NOT NULL)
      OR (e.k IN ('news', 'opportunities') AND jsonb_typeof(e.v) = 'array')) LOOP
    RAISE NOTICE 'leftover growthIntel.payload #%: %.% = %', r.id, r.w, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT g."id", w.w, e.n, e.v FROM "growthIntel" g, (VALUES ('week'), ('any')) w(w),
      jsonb_array_elements(CASE WHEN jsonb_typeof(g."payload"->w.w->'news') = 'array' THEN g."payload"->w.w->'news' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE NOT EXISTS (SELECT 1 FROM "growthReadNews" c WHERE c."growthIntelId" = g."id" AND c."window" = w.w AND c."position" = e.n - 1) LOOP
    RAISE NOTICE 'leftover growthIntel.payload #%: %.news[%] = %', r.id, r.w, r.n - 1, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT g."id", w.w, e.n, e.v FROM "growthIntel" g, (VALUES ('week'), ('any')) w(w),
      jsonb_array_elements(CASE WHEN jsonb_typeof(g."payload"->w.w->'opportunities') = 'array' THEN g."payload"->w.w->'opportunities' ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE NOT EXISTS (SELECT 1 FROM "growthReadIdeas" c WHERE c."growthIntelId" = g."id" AND c."window" = w.w AND c."position" = e.n - 1) LOOP
    RAISE NOTICE 'leftover growthIntel.payload #%: %.opportunities[%] = %', r.id, r.w, r.n - 1, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'growthIntel.payload: % leftover', cnt; total := total + cnt;

  -- reviewItems.payload: the values read out of it (leaks, findings, paragraphs and dropped are its verbatim rows)
  cnt := 0;
  FOR r IN SELECT ri."id", e.k, e.v FROM "reviewItems" ri, jsonb_each(CASE WHEN jsonb_typeof(ri."payload") = 'object' THEN ri."payload" ELSE '{}'::jsonb END) e(k, v)
    WHERE e.v NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND NOT (
      (e.k = 'fileKey' AND ri."fileKey" IS NOT NULL) OR (e.k = 'decision' AND ri."decision" IS NOT NULL) OR (e.k = 'reaction' AND ri."reaction" IS NOT NULL)
      OR (e.k = 'name' AND ri."fromName" IS NOT NULL) OR (e.k IN ('comment', 'note') AND ri."comment" = e.v #>> '{}')
      OR (e.k = 'property' AND ri."propertyAddress" IS NOT NULL) OR e.k IN ('leaks', 'findings', 'paragraphs', 'dropped')) LOOP
    RAISE NOTICE 'leftover reviewItems.payload #%: % = %', r.id, r.k, r.v; cnt := cnt + 1;
  END LOOP;
  FOR r IN SELECT "id", "payload" AS v FROM "reviewItems" WHERE "payload" IS NOT NULL AND jsonb_typeof("payload") NOT IN ('object', 'null') LOOP
    RAISE NOTICE 'leftover reviewItems.payload #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'reviewItems.payload: % leftover', cnt; total := total + cnt;

  -- geoAuditReports: topIssues, quickWins, and the three engines' words
  cnt := 0;
  FOR r IN SELECT "id", "topIssues" AS v FROM "geoAuditReports" WHERE "topIssues" IS NOT NULL AND "topIssues" NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND "topIssueLines" IS NULL LOOP
    RAISE NOTICE 'leftover geoAuditReports.topIssues #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'geoAuditReports.topIssues: % leftover', cnt; total := total + cnt;
  cnt := 0;
  FOR r IN SELECT "id", "quickWins" AS v FROM "geoAuditReports" WHERE "quickWins" IS NOT NULL AND "quickWins" NOT IN ('null'::jsonb, '[]'::jsonb, '""'::jsonb, '{}'::jsonb) AND "quickWinLines" IS NULL LOOP
    RAISE NOTICE 'leftover geoAuditReports.quickWins #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'geoAuditReports.quickWins: % leftover', cnt; total := total + cnt;
  cnt := 0;
  FOR r IN SELECT "id", "chatgptVisibility" AS v FROM "geoAuditReports" WHERE btrim(coalesce("chatgptVisibility", '')) <> '' AND "chatgptStanding" IS NULL LOOP
    RAISE NOTICE 'leftover geoAuditReports.chatgptVisibility #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'geoAuditReports.chatgptVisibility: % leftover', cnt; total := total + cnt;
  cnt := 0;
  FOR r IN SELECT "id", "perplexityVisibility" AS v FROM "geoAuditReports" WHERE btrim(coalesce("perplexityVisibility", '')) <> '' AND "perplexityStanding" IS NULL LOOP
    RAISE NOTICE 'leftover geoAuditReports.perplexityVisibility #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'geoAuditReports.perplexityVisibility: % leftover', cnt; total := total + cnt;
  cnt := 0;
  FOR r IN SELECT "id", "googleAiVisibility" AS v FROM "geoAuditReports" WHERE btrim(coalesce("googleAiVisibility", '')) <> '' AND "googleAiStanding" IS NULL LOOP
    RAISE NOTICE 'leftover geoAuditReports.googleAiVisibility #%: %', r.id, r.v; cnt := cnt + 1;
  END LOOP;
  RAISE NOTICE 'geoAuditReports.googleAiVisibility: % leftover', cnt; total := total + cnt;

  IF total > 0 THEN
    RAISE EXCEPTION '0055_plan_reading_values: % value(s) could not be typed (listed above); nothing was applied', total;
  END IF;
END $$;
