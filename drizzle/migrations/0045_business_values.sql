-- EVERY VALUE ON THE BUSINESS ROW IN A TYPED HOME (step 6, 10-19; the owner's rule 14: values are typed columns, SQL stores
-- them and SQL reads them back). Nineteen JSON columns on "businesses" were read; each value in them now has a typed column on
-- "businesses" or a typed row of a child table, except the three page documents and the raw web reads, which stay JSON as
-- documents (listed below with why).
--
-- Run it with:   npx tsx scripts/db-migrate.ts --only 0045_business_values
--
-- NEW COLUMNS ON "businesses" (all NULLABLE):
--   goalKeys text[], toolsInUse text[], helpWantedKeys text[], languageCodes text[], brandPhotoUrls text[] (were goals,
--   toolsUsed, toolsWanted, languages, brandPhotos); prefersSms boolean, prefersEmail boolean (were preferredChannels);
--   voiceTone text[], voicePhrasesUse text[], voicePhrasesAvoid text[], voiceAudience text, voiceForbiddenClaims text[],
--   voiceSignoff text, voiceLessons text[], voiceUpdatedAt timestamptz (were voiceProfile);
--   keywordMapAt timestamptz, keywordServices text[], keywordAreas text[], keywordAskedOfEngines text[], keywordMessage text
--   (were keywordMap; its phrases are rows of keywordPhrases); recallDefaultDays integer (was serviceIntervals.defaultDays;
--   per service: rows of recallIntervals); referralGive text, referralGet text, referralStartedAt timestamptz (were
--   referralProgram); siteCrawledAt timestamptz, siteCrawlAddress text, siteCrawlBlocked boolean, siteCrawlRendered integer,
--   siteSourcesAt timestamptz, siteSourcesAddress text, siteSourcesFailed text[], siteSourcePhotos text[], sourceInstagram,
--   sourceFacebook, sourceLinkedin, sourceX, sourceYoutube, sourceTiktok, sourceYelp text (were inside siteContent).
-- NEW TABLES (each: id, "businessId" REFERENCES "businesses"("id"), "position", typed parts, "createdAt"; unique
-- ("businessId", "position"); the tenant wall as every account table):
--   "businessHours"     (was businesses.hours)            weekday, opensMinute, closesMinute, closedAllDay, closedOn, closedUntil, note, removedAt
--   "geoQueries"        (was businesses.geoQueries)       text, kind, reviewPhrase
--   "businessLearnings" (was businesses.learnings)        day, note
--   "liveBlocks"        (was businesses.livePageBlocks)   blockKey, kind, title, body, publishedAt, expiresAt, removedAt, updatedAt
--   "keywordPhrases"    (was businesses.keywordMap.phrases) service, area, phrase, removedAt
--   "recallIntervals"   (was businesses.serviceIntervals.byService) service, days, removedAt, updatedAt
--   businesses.team is the rows of "teamMembers" (G3.15b); anyone on it not yet there is added here, by their #id.
-- DOCUMENTS, NOT FACTS (stay JSON): siteDraft and siteLive (the website's words and photos as laid out: page documents,
-- rendered whole), siteHistory (the versions that were live before, kept verbatim, never read for a value), and in
-- siteContent the raw reads (its sources' text, public text and cited sources; its crawl's pages and structured lines).
-- siteContent's parts from before G3.14c (draft, live, draftAt, publishedAt, history) are copied into siteDraft..siteHistory.
--
-- Additive only: columns and tables added, nothing dropped, renamed or deleted, no existing column's type changed, the old
-- JSON columns left as they are (they go with the owner's yes, later). Each value is copied ONLY where its new home is
-- empty, typed by SQL type tests (jsonb_typeof, a day's shape, a vocabulary), and the hours lines by the stored hours format
-- (parse-only: Google's weekday lines, the compact day ranges, our own closure line), exactly as the app reads them
-- (server/hoursRows.ts). A column our own old code stored double-encoded (a JSON string holding the list or record) is
-- read as that list or record (pg_temp.oj_json, parse-only); the old column itself is not changed.
-- Safe to run twice: the second run fills nothing.
-- THE LAST STATEMENT COUNTS WHAT DID NOT LAND: every value still in the old JSON with no typed home is listed (a NOTICE
-- each), counted per column, and if any is left the whole migration stops and nothing is applied.
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "goalKeys" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "toolsInUse" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "helpWantedKeys" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "languageCodes" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "brandPhotoUrls" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "prefersSms" boolean;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "prefersEmail" boolean;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "voiceTone" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "voicePhrasesUse" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "voicePhrasesAvoid" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "voiceAudience" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "voiceForbiddenClaims" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "voiceSignoff" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "voiceLessons" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "voiceUpdatedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "keywordMapAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "keywordServices" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "keywordAreas" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "keywordAskedOfEngines" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "keywordMessage" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "recallDefaultDays" integer;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "referralGive" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "referralGet" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "referralStartedAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteCrawledAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteCrawlAddress" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteCrawlBlocked" boolean;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteCrawlRendered" integer;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteSourcesAt" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteSourcesAddress" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteSourcesFailed" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteSourcePhotos" text[];
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "sourceInstagram" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "sourceFacebook" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "sourceLinkedin" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "sourceX" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "sourceYoutube" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "sourceTiktok" text;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "sourceYelp" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "businessHours" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL REFERENCES "businesses"("id"),
  "position" integer NOT NULL,
  "weekday" varchar(9),
  "opensMinute" integer,
  "closesMinute" integer,
  "closedAllDay" boolean,
  "closedOn" date,
  "closedUntil" date,
  "note" text,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "businessHours_business_position_uq" ON "businessHours" USING btree ("businessId","position");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "businessHours" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "businessHours_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "businessHours" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "businessHours" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "businessHours_tenant" ON "businessHours";
--> statement-breakpoint
CREATE POLICY "businessHours_tenant" ON "businessHours" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "geoQueries" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL REFERENCES "businesses"("id"),
  "position" integer NOT NULL,
  "text" text NOT NULL,
  "kind" varchar(16) NOT NULL,
  "reviewPhrase" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "geoQueries_business_position_uq" ON "geoQueries" USING btree ("businessId","position");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "geoQueries" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "geoQueries_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "geoQueries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "geoQueries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "geoQueries_tenant" ON "geoQueries";
--> statement-breakpoint
CREATE POLICY "geoQueries_tenant" ON "geoQueries" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "businessLearnings" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL REFERENCES "businesses"("id"),
  "position" integer NOT NULL,
  "day" date NOT NULL,
  "note" text,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "businessLearnings_business_position_uq" ON "businessLearnings" USING btree ("businessId","position");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "businessLearnings" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "businessLearnings_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "businessLearnings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "businessLearnings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "businessLearnings_tenant" ON "businessLearnings";
--> statement-breakpoint
CREATE POLICY "businessLearnings_tenant" ON "businessLearnings" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "liveBlocks" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL REFERENCES "businesses"("id"),
  "position" integer NOT NULL,
  "blockKey" varchar(64) NOT NULL,
  "kind" varchar(16) NOT NULL,
  "title" text NOT NULL,
  "body" text NOT NULL,
  "publishedAt" timestamp with time zone NOT NULL,
  "expiresAt" timestamp with time zone,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "liveBlocks_business_position_uq" ON "liveBlocks" USING btree ("businessId","position");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "liveBlocks" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "liveBlocks_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "liveBlocks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "liveBlocks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "liveBlocks_tenant" ON "liveBlocks";
--> statement-breakpoint
CREATE POLICY "liveBlocks_tenant" ON "liveBlocks" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "keywordPhrases" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL REFERENCES "businesses"("id"),
  "position" integer NOT NULL,
  "service" text NOT NULL,
  "area" text,
  "phrase" text NOT NULL,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "keywordPhrases_business_position_uq" ON "keywordPhrases" USING btree ("businessId","position");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "keywordPhrases" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "keywordPhrases_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "keywordPhrases" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "keywordPhrases" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "keywordPhrases_tenant" ON "keywordPhrases";
--> statement-breakpoint
CREATE POLICY "keywordPhrases_tenant" ON "keywordPhrases" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "recallIntervals" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL REFERENCES "businesses"("id"),
  "position" integer NOT NULL,
  "service" text NOT NULL,
  "days" integer NOT NULL,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
  "updatedAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "recallIntervals_business_position_uq" ON "recallIntervals" USING btree ("businessId","position");
--> statement-breakpoint
-- The app's own role reads, adds and marks them; never deletes (rule 5).
GRANT SELECT, INSERT, UPDATE ON "recallIntervals" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "recallIntervals_id_seq" TO cram_app;
--> statement-breakpoint
ALTER TABLE "recallIntervals" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "recallIntervals" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "recallIntervals_tenant" ON "recallIntervals";
--> statement-breakpoint
CREATE POLICY "recallIntervals_tenant" ON "recallIntervals" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
-- Helpers for this migration only (pg_temp: they live for this session and are gone after it).
-- A moment as stored by our own code (ISO 8601), or null when it is not one.
CREATE OR REPLACE FUNCTION pg_temp.oj_moment(v jsonb) RETURNS timestamp with time zone LANGUAGE plpgsql AS $$
BEGIN
  IF v IS NULL OR jsonb_typeof(v) <> 'string' OR (v #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}(:?[0-9]{2})?)?)?$' THEN RETURN NULL; END IF;
  RETURN (v #>> '{}')::timestamp with time zone;
EXCEPTION WHEN others THEN RETURN NULL;
END $$;
--> statement-breakpoint
-- A day as stored by our own code (YYYY-MM-DD, or the first ten characters of a moment), or null when it is not one.
CREATE OR REPLACE FUNCTION pg_temp.oj_day(v jsonb) RETURNS date LANGUAGE plpgsql AS $$
BEGIN
  IF v IS NULL OR jsonb_typeof(v) <> 'string' OR (v #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' THEN RETURN NULL; END IF;
  RETURN left(v #>> '{}', 10)::date;
EXCEPTION WHEN others THEN RETURN NULL;
END $$;
--> statement-breakpoint
-- parse-only: our own old double-encoding. Some rows hold a list or a record that our own code stored a second time as a
-- JSON string (goals as "[\"get_more_listings\",...]"). A stored value that is a JSON string whose text parses as a JSON
-- array or object is that array or object; any other value is returned as stored. Read only; the old column is not changed.
CREATE OR REPLACE FUNCTION pg_temp.oj_json(v jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE p jsonb;
BEGIN
  IF v IS NULL OR jsonb_typeof(v) <> 'string' THEN RETURN v; END IF;
  BEGIN
    p := (v #>> '{}')::jsonb;
  EXCEPTION WHEN others THEN RETURN v;
  END;
  IF jsonb_typeof(p) IN ('array', 'object') THEN RETURN p; END IF;
  RETURN v;
END $$;
--> statement-breakpoint
-- A list of words as stored (a JSON array of strings, or our own double-encoded one), in order, empty strings left out;
-- null when it holds none.
CREATE OR REPLACE FUNCTION pg_temp.oj_words(v0 jsonb) RETURNS text[] LANGUAGE sql AS $$
  SELECT CASE WHEN jsonb_typeof(v) = 'array' THEN (
    SELECT nullif(array_agg(e.x #>> '{}' ORDER BY e.n), '{}')
    FROM jsonb_array_elements(v) WITH ORDINALITY e(x, n)
    WHERE jsonb_typeof(e.x) = 'string' AND btrim(e.x #>> '{}') <> '') END
  FROM (SELECT pg_temp.oj_json(v0) AS v) j
$$;
--> statement-breakpoint
-- The elements of a stored list that have no typed home in the array given: anything not a string, or a string not in it.
-- Empty strings and nulls are not values. A double-encoded list is read as its list (oj_json).
CREATE OR REPLACE FUNCTION pg_temp.oj_words_left(v0 jsonb, landed text[]) RETURNS SETOF jsonb LANGUAGE sql AS $$
  WITH j AS (SELECT pg_temp.oj_json(v0) AS v)
  SELECT CASE WHEN jsonb_typeof(v) = 'array' THEN NULL ELSE v END FROM j
  WHERE v IS NOT NULL AND jsonb_typeof(v) NOT IN ('array', 'null') AND NOT (jsonb_typeof(v) = 'string' AND btrim(v #>> '{}') = '') AND NOT (jsonb_typeof(v) = 'object' AND v = '{}'::jsonb)
  UNION ALL
  SELECT e.x FROM j, jsonb_array_elements(CASE WHEN jsonb_typeof(j.v) = 'array' THEN j.v ELSE '[]'::jsonb END) e(x)
  WHERE jsonb_typeof(e.x) <> 'null'
    AND NOT (jsonb_typeof(e.x) = 'string' AND btrim(e.x #>> '{}') = '')
    AND NOT (jsonb_typeof(e.x) = 'string' AND (e.x #>> '{}') = ANY (coalesce(landed, '{}')))
$$;
--> statement-breakpoint
-- A JSON value that holds something (not null, "", [], {}).
CREATE OR REPLACE FUNCTION pg_temp.oj_has(v jsonb) RETURNS boolean LANGUAGE sql AS $$
  SELECT v IS NOT NULL AND jsonb_typeof(v) <> 'null' AND v <> '""'::jsonb AND v <> '[]'::jsonb AND v <> '{}'::jsonb
    AND NOT (jsonb_typeof(v) = 'string' AND btrim(v #>> '{}') = '')
$$;
--> statement-breakpoint
-- parse-only: the stored hours format. A clock ("9:00 AM", "9am", "17:00", "5"), as minutes after midnight, or null.
-- A clock with no AM/PM takes the one given (Google writes "1:00 - 5:00 PM"); a closing hour of 7 or less with neither is PM
-- (the compact "9-5"), as hoursEdit.ts reads it.
CREATE OR REPLACE FUNCTION pg_temp.oj_clock(t text, ap_given text, closing boolean) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE m text[]; h integer; mi integer; ap text;
BEGIN
  m := regexp_match(lower(btrim(t)), '^([0-9]{1,2})(?::([0-9]{2}))?\s*(a\.?m\.?|p\.?m\.?)?$');
  IF m IS NULL THEN RETURN NULL; END IF;
  h := m[1]::integer; mi := coalesce(m[2]::integer, 0);
  IF h > 24 OR mi > 59 THEN RETURN NULL; END IF;
  ap := replace(coalesce(m[3], ap_given, ''), '.', '');
  IF ap = 'pm' AND h < 12 THEN h := h + 12;
  ELSIF ap = 'am' AND h = 12 THEN h := 0;
  ELSIF ap = '' AND closing AND h <= 7 AND h <> 12 THEN h := h + 12;
  END IF;
  RETURN h * 60 + mi;
END $$;
--> statement-breakpoint
-- parse-only: the AM/PM a clock carries, or null.
CREATE OR REPLACE FUNCTION pg_temp.oj_ap(t text) RETURNS text LANGUAGE sql AS $$
  SELECT replace((regexp_match(lower(btrim(t)), '(a\.?m\.?|p\.?m\.?)$'))[1], '.', '')
$$;
--> statement-breakpoint
-- parse-only: a day word (Monday, Mon, Tues, Thur.) as its full name, or null.
CREATE OR REPLACE FUNCTION pg_temp.oj_weekday(w text) RETURNS text LANGUAGE sql AS $$
  SELECT d FROM unnest(ARRAY['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']) WITH ORDINALITY x(d, i)
  WHERE lower(d) = lower(rtrim(btrim(w), '.')) OR (length(rtrim(btrim(w), '.')) >= 3 AND left(lower(d), 3) = left(lower(rtrim(btrim(w), '.')), 3))
  ORDER BY (lower(d) = lower(rtrim(btrim(w), '.'))) DESC, i LIMIT 1
$$;
--> statement-breakpoint
-- parse-only: one day's hours as stored ("9:00 AM - 5:00 PM", "Closed", "Open 24 hours", "9:00 AM - 12:00 PM, 1:00 - 5:00 PM",
-- "4pm-12am", "8am to 8pm", "8am-8pm by appointment") as its shifts; closed: one row with closed true; not read: no rows.
-- A time range is two clocks joined by "-" or "to"; words after the second clock are his own, kept as written in the
-- shift's note ("by appointment"). A part whose two clocks do not read gives no rows (the line stays a leftover).
CREATE OR REPLACE FUNCTION pg_temp.oj_shifts(v text) RETURNS TABLE(k integer, opens integer, closes integer, closed boolean, note text) LANGUAGE plpgsql AS $$
DECLARE part text; m text[]; o integer; c integer; i integer := 0; rows_out integer[] := '{}'; notes text[] := '{}'; all_ok boolean := true;
BEGIN
  IF lower(btrim(v)) = 'closed' THEN k := 0; opens := NULL; closes := NULL; closed := true; note := NULL; RETURN NEXT; RETURN; END IF;
  IF lower(btrim(v)) IN ('open 24 hours', '24 hours', 'open 24/7', '24/7') THEN k := 0; opens := 0; closes := 1440; closed := false; note := NULL; RETURN NEXT; RETURN; END IF;
  FOREACH part IN ARRAY string_to_array(v, ',') LOOP
    m := regexp_match(btrim(part), '^([0-9]{1,2}(?::[0-9]{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)\s*(?:-|to)\s*([0-9]{1,2}(?::[0-9]{2})?\s*(?:a\.?m\.?|p\.?m\.?)?)(?:\s+(.+))?$', 'i');
    IF m IS NULL THEN all_ok := false; EXIT; END IF;
    c := pg_temp.oj_clock(m[2], NULL, true);
    o := pg_temp.oj_clock(m[1], pg_temp.oj_ap(m[2]), false);
    IF o IS NULL OR c IS NULL THEN all_ok := false; EXIT; END IF;
    -- A shift that closes at 12am closes at the day's end (midnight, 1440), never before it opened ("4pm-12am").
    IF c = 0 AND o > 0 THEN c := 1440; END IF;
    rows_out := rows_out || o || c;
    notes := notes || nullif(btrim(coalesce(m[3], '')), '');
  END LOOP;
  IF NOT all_ok OR cardinality(rows_out) = 0 THEN RETURN; END IF;
  WHILE i < cardinality(rows_out) / 2 LOOP
    k := i; opens := rows_out[i * 2 + 1]; closes := rows_out[i * 2 + 2]; closed := false; note := notes[i + 1]; RETURN NEXT; i := i + 1;
  END LOOP;
END $$;
--> statement-breakpoint
-- parse-only: one stored hours line as its typed rows. A day line ("Monday: 9:00 AM - 5:00 PM", "Mon-Fri 4pm-12am", "Sun closed")
-- gives a row per day and shift; our own closure line ("Closed Thu, Dec 24, 2026" with " to <last day>") its days; any other
-- line that names no day is his own words. ok false: a line that names a day and whose hours do not read (a leftover).
CREATE OR REPLACE FUNCTION pg_temp.oj_hours_line(raw text) RETURNS TABLE(sub integer, weekday text, opens integer, closes integer, closed boolean, closed_on date, closed_until date, note text, ok boolean) LANGUAGE plpgsql AS $$
DECLARE line text; m text[]; d1 text; d2 text; val text; s record; i integer; a integer; b integer; days text[] := ARRAY['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']; n integer := 0; got boolean := false;
BEGIN
  line := btrim(regexp_replace(translate(raw, E'   –—', '   --'), '\s+', ' ', 'g'));
  IF line = '' THEN RETURN; END IF;
  IF line ~* '^closed\M' THEN
    m := regexp_match(line, '^[Cc]losed [A-Za-z]{3}, ([A-Za-z]{3} [0-9]{1,2}, [0-9]{4})(?: to [A-Za-z]{3}, ([A-Za-z]{3} [0-9]{1,2}, [0-9]{4}))?$');
    IF m IS NOT NULL THEN
      BEGIN
        sub := 0; weekday := NULL; opens := NULL; closes := NULL; closed := NULL; note := NULL; ok := true;
        closed_on := to_date(m[1], 'Mon DD, YYYY'); closed_until := CASE WHEN m[2] IS NULL THEN NULL ELSE to_date(m[2], 'Mon DD, YYYY') END;
        RETURN NEXT; RETURN;
      EXCEPTION WHEN others THEN NULL;
      END;
    END IF;
    sub := 0; weekday := NULL; opens := NULL; closes := NULL; closed := NULL; closed_on := NULL; closed_until := NULL; note := line; ok := true;
    RETURN NEXT; RETURN;
  END IF;
  -- Shape 1: "Monday: <hours>".
  m := regexp_match(line, '^([A-Za-z.]+)\s*:\s*(.+)$');
  IF m IS NOT NULL AND pg_temp.oj_weekday(m[1]) IS NOT NULL THEN
    d1 := pg_temp.oj_weekday(m[1]); d2 := d1; val := m[2];
  ELSE
    -- Shape 2: "Mon-Fri 4pm-12am", "Saturday 10-4", "Sun closed".
    m := regexp_match(line, '^([A-Za-z.]+)(?:\s*(?:-|to|through|thru)\s*([A-Za-z.]+))?\s+(.+)$', 'i');
    IF m IS NULL OR pg_temp.oj_weekday(m[1]) IS NULL THEN
      -- A line whose first word is a day and whose hours do not read is a leftover; any other is his own words.
      sub := 0; weekday := NULL; opens := NULL; closes := NULL; closed := NULL; closed_on := NULL; closed_until := NULL;
      IF pg_temp.oj_weekday((regexp_match(line, '^([A-Za-z.]+)'))[1]) IS NOT NULL THEN note := NULL; ok := false; ELSE note := line; ok := true; END IF;
      RETURN NEXT; RETURN;
    END IF;
    d1 := pg_temp.oj_weekday(m[1]);
    d2 := CASE WHEN m[2] IS NULL THEN d1 ELSE pg_temp.oj_weekday(m[2]) END;
    val := m[3];
    IF d2 IS NULL THEN
      sub := 0; weekday := NULL; opens := NULL; closes := NULL; closed := NULL; closed_on := NULL; closed_until := NULL; note := NULL; ok := false; RETURN NEXT; RETURN;
    END IF;
  END IF;
  a := array_position(days, d1) - 1; b := array_position(days, d2) - 1;
  FOR i IN 0 .. ((b - a + 7) % 7) LOOP
    FOR s IN SELECT * FROM pg_temp.oj_shifts(val) LOOP
      got := true;
      sub := n; n := n + 1; weekday := days[((a + i) % 7) + 1]; opens := s.opens; closes := s.closes; closed := s.closed;
      closed_on := NULL; closed_until := NULL; note := s.note; ok := true;
      RETURN NEXT;
    END LOOP;
  END LOOP;
  IF NOT got THEN
    sub := 0; weekday := NULL; opens := NULL; closes := NULL; closed := NULL; closed_on := NULL; closed_until := NULL; note := NULL; ok := false; RETURN NEXT;
  END IF;
END $$;
--> statement-breakpoint
-- ===== the lists of words and keys =====
UPDATE "businesses" SET "goalKeys" = pg_temp.oj_words(pg_temp.oj_json("goals")) WHERE "goalKeys" IS NULL AND jsonb_typeof(pg_temp.oj_json("goals")) = 'array' AND pg_temp.oj_words(pg_temp.oj_json("goals")) IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "toolsInUse" = pg_temp.oj_words(pg_temp.oj_json("toolsUsed")) WHERE "toolsInUse" IS NULL AND jsonb_typeof(pg_temp.oj_json("toolsUsed")) = 'array' AND pg_temp.oj_words(pg_temp.oj_json("toolsUsed")) IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "helpWantedKeys" = pg_temp.oj_words(pg_temp.oj_json("toolsWanted")) WHERE "helpWantedKeys" IS NULL AND jsonb_typeof(pg_temp.oj_json("toolsWanted")) = 'array' AND pg_temp.oj_words(pg_temp.oj_json("toolsWanted")) IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "languageCodes" = pg_temp.oj_words(pg_temp.oj_json("languages")) WHERE "languageCodes" IS NULL AND jsonb_typeof(pg_temp.oj_json("languages")) = 'array' AND pg_temp.oj_words(pg_temp.oj_json("languages")) IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "brandPhotoUrls" = pg_temp.oj_words(pg_temp.oj_json("brandPhotos")) WHERE "brandPhotoUrls" IS NULL AND jsonb_typeof(pg_temp.oj_json("brandPhotos")) = 'array' AND pg_temp.oj_words(pg_temp.oj_json("brandPhotos")) IS NOT NULL;
--> statement-breakpoint
-- ===== preferredChannels: a yes or no each =====
UPDATE "businesses" SET "prefersSms" = (pg_temp.oj_json("preferredChannels")->>'sms')::boolean WHERE "prefersSms" IS NULL AND jsonb_typeof(pg_temp.oj_json("preferredChannels")->'sms') = 'boolean';
--> statement-breakpoint
UPDATE "businesses" SET "prefersEmail" = (pg_temp.oj_json("preferredChannels")->>'email')::boolean WHERE "prefersEmail" IS NULL AND jsonb_typeof(pg_temp.oj_json("preferredChannels")->'email') = 'boolean';
--> statement-breakpoint
-- ===== voiceProfile: each part in its column =====
UPDATE "businesses" SET "voiceTone" = pg_temp.oj_words(pg_temp.oj_json("voiceProfile")->'tone') WHERE "voiceTone" IS NULL AND jsonb_typeof(pg_temp.oj_json("voiceProfile")) = 'object' AND pg_temp.oj_words(pg_temp.oj_json("voiceProfile")->'tone') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "voicePhrasesUse" = pg_temp.oj_words(pg_temp.oj_json("voiceProfile")->'phrasesUse') WHERE "voicePhrasesUse" IS NULL AND jsonb_typeof(pg_temp.oj_json("voiceProfile")) = 'object' AND pg_temp.oj_words(pg_temp.oj_json("voiceProfile")->'phrasesUse') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "voicePhrasesAvoid" = pg_temp.oj_words(pg_temp.oj_json("voiceProfile")->'phrasesAvoid') WHERE "voicePhrasesAvoid" IS NULL AND jsonb_typeof(pg_temp.oj_json("voiceProfile")) = 'object' AND pg_temp.oj_words(pg_temp.oj_json("voiceProfile")->'phrasesAvoid') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "voiceForbiddenClaims" = pg_temp.oj_words(pg_temp.oj_json("voiceProfile")->'forbiddenClaims') WHERE "voiceForbiddenClaims" IS NULL AND jsonb_typeof(pg_temp.oj_json("voiceProfile")) = 'object' AND pg_temp.oj_words(pg_temp.oj_json("voiceProfile")->'forbiddenClaims') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "voiceLessons" = pg_temp.oj_words(pg_temp.oj_json("voiceProfile")->'lessons') WHERE "voiceLessons" IS NULL AND jsonb_typeof(pg_temp.oj_json("voiceProfile")) = 'object' AND pg_temp.oj_words(pg_temp.oj_json("voiceProfile")->'lessons') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "voiceAudience" = pg_temp.oj_json("voiceProfile")->>'audience' WHERE "voiceAudience" IS NULL AND jsonb_typeof(pg_temp.oj_json("voiceProfile")->'audience') = 'string' AND btrim(pg_temp.oj_json("voiceProfile")->>'audience') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "voiceSignoff" = pg_temp.oj_json("voiceProfile")->>'signoff' WHERE "voiceSignoff" IS NULL AND jsonb_typeof(pg_temp.oj_json("voiceProfile")->'signoff') = 'string' AND btrim(pg_temp.oj_json("voiceProfile")->>'signoff') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "voiceUpdatedAt" = pg_temp.oj_moment(pg_temp.oj_json("voiceProfile")->'updatedAt') WHERE "voiceUpdatedAt" IS NULL AND pg_temp.oj_moment(pg_temp.oj_json("voiceProfile")->'updatedAt') IS NOT NULL;
--> statement-breakpoint
-- ===== keywordMap: its parts in columns, its phrases as rows =====
UPDATE "businesses" SET "keywordMapAt" = pg_temp.oj_moment(pg_temp.oj_json("keywordMap")->'generatedAt') WHERE "keywordMapAt" IS NULL AND pg_temp.oj_moment(pg_temp.oj_json("keywordMap")->'generatedAt') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "keywordServices" = pg_temp.oj_words(pg_temp.oj_json("keywordMap")->'services') WHERE "keywordServices" IS NULL AND jsonb_typeof(pg_temp.oj_json("keywordMap")) = 'object' AND pg_temp.oj_words(pg_temp.oj_json("keywordMap")->'services') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "keywordAreas" = pg_temp.oj_words(pg_temp.oj_json("keywordMap")->'areas') WHERE "keywordAreas" IS NULL AND jsonb_typeof(pg_temp.oj_json("keywordMap")) = 'object' AND pg_temp.oj_words(pg_temp.oj_json("keywordMap")->'areas') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "keywordAskedOfEngines" = pg_temp.oj_words(pg_temp.oj_json("keywordMap")->'askedOfEngines') WHERE "keywordAskedOfEngines" IS NULL AND jsonb_typeof(pg_temp.oj_json("keywordMap")) = 'object' AND pg_temp.oj_words(pg_temp.oj_json("keywordMap")->'askedOfEngines') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "keywordMessage" = pg_temp.oj_json("keywordMap")->>'message' WHERE "keywordMessage" IS NULL AND jsonb_typeof(pg_temp.oj_json("keywordMap")->'message') = 'string' AND btrim(pg_temp.oj_json("keywordMap")->>'message') <> '';
--> statement-breakpoint
INSERT INTO "keywordPhrases" ("businessId", "position", "service", "area", "phrase")
SELECT b."id", (e.n - 1)::integer, e.x->>'service', CASE WHEN jsonb_typeof(e.x->'area') = 'string' AND btrim(e.x->>'area') <> '' THEN e.x->>'area' END, e.x->>'phrase'
FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."keywordMap")->'phrases') = 'array' THEN pg_temp.oj_json(b."keywordMap")->'phrases' ELSE '[]'::jsonb END) WITH ORDINALITY e(x, n)
WHERE jsonb_typeof(e.x->'service') = 'string' AND jsonb_typeof(e.x->'phrase') = 'string' AND btrim(e.x->>'phrase') <> ''
  AND (e.x->'area' IS NULL OR jsonb_typeof(e.x->'area') IN ('string', 'null'))
  AND NOT EXISTS (SELECT 1 FROM "keywordPhrases" k WHERE k."businessId" = b."id")
ON CONFLICT ("businessId", "position") DO NOTHING;
--> statement-breakpoint
-- ===== serviceIntervals: the default days in a column, each service as a row =====
UPDATE "businesses" SET "recallDefaultDays" = round((pg_temp.oj_json("serviceIntervals")->>'defaultDays')::numeric)::integer
WHERE "recallDefaultDays" IS NULL
  AND (CASE WHEN jsonb_typeof(pg_temp.oj_json("serviceIntervals")->'defaultDays') = 'number' THEN (pg_temp.oj_json("serviceIntervals")->>'defaultDays')::numeric >= 1 AND (pg_temp.oj_json("serviceIntervals")->>'defaultDays')::numeric < 2147483647 ELSE false END);
--> statement-breakpoint
INSERT INTO "recallIntervals" ("businessId", "position", "service", "days")
SELECT b."id", (e.n - 1)::integer, e.k, round((e.v #>> '{}')::numeric)::integer
FROM "businesses" b, jsonb_each(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."serviceIntervals")->'byService') = 'object' THEN pg_temp.oj_json(b."serviceIntervals")->'byService' ELSE '{}'::jsonb END) WITH ORDINALITY e(k, v, n)
WHERE btrim(e.k) <> '' AND (CASE WHEN jsonb_typeof(e.v) = 'number' THEN (e.v #>> '{}')::numeric >= 1 AND (e.v #>> '{}')::numeric < 2147483647 ELSE false END)
  AND NOT EXISTS (SELECT 1 FROM "recallIntervals" r WHERE r."businessId" = b."id")
ON CONFLICT ("businessId", "position") DO NOTHING;
--> statement-breakpoint
-- ===== referralProgram: the two sides in his words and when it started =====
UPDATE "businesses" SET "referralGive" = pg_temp.oj_json("referralProgram")->>'give' WHERE "referralGive" IS NULL AND jsonb_typeof(pg_temp.oj_json("referralProgram")->'give') = 'string' AND btrim(pg_temp.oj_json("referralProgram")->>'give') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "referralGet" = pg_temp.oj_json("referralProgram")->>'get' WHERE "referralGet" IS NULL AND jsonb_typeof(pg_temp.oj_json("referralProgram")->'get') = 'string' AND btrim(pg_temp.oj_json("referralProgram")->>'get') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "referralStartedAt" = pg_temp.oj_moment(pg_temp.oj_json("referralProgram")->'startedAt') WHERE "referralStartedAt" IS NULL AND pg_temp.oj_moment(pg_temp.oj_json("referralProgram")->'startedAt') IS NOT NULL;
--> statement-breakpoint
-- ===== learnings: one row a week =====
INSERT INTO "businessLearnings" ("businessId", "position", "day", "note")
SELECT b."id", (e.n - 1)::integer, pg_temp.oj_day(e.x->'day'), CASE WHEN jsonb_typeof(e.x->'note') = 'string' AND btrim(e.x->>'note') <> '' THEN e.x->>'note' END
FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."learnings")) = 'array' THEN pg_temp.oj_json(b."learnings") ELSE '[]'::jsonb END) WITH ORDINALITY e(x, n)
WHERE pg_temp.oj_day(e.x->'day') IS NOT NULL AND (e.x->'note' IS NULL OR jsonb_typeof(e.x->'note') IN ('string', 'null'))
  AND NOT EXISTS (SELECT 1 FROM "businessLearnings" l WHERE l."businessId" = b."id")
ON CONFLICT ("businessId", "position") DO NOTHING;
--> statement-breakpoint
-- ===== livePageBlocks: one row a block =====
INSERT INTO "liveBlocks" ("businessId", "position", "blockKey", "kind", "title", "body", "publishedAt", "expiresAt")
SELECT b."id", (e.n - 1)::integer, e.x->>'id', e.x->>'kind', e.x->>'title', e.x->>'body', pg_temp.oj_moment(e.x->'publishedAt'), pg_temp.oj_moment(e.x->'expiresAt')
FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."livePageBlocks")) = 'array' THEN pg_temp.oj_json(b."livePageBlocks") ELSE '[]'::jsonb END) WITH ORDINALITY e(x, n)
WHERE jsonb_typeof(e.x->'id') = 'string' AND btrim(e.x->>'id') <> '' AND length(e.x->>'id') <= 64
  AND (e.x->>'kind') IN ('offer', 'announcement', 'update')
  AND jsonb_typeof(e.x->'title') = 'string' AND jsonb_typeof(e.x->'body') = 'string'
  AND pg_temp.oj_moment(e.x->'publishedAt') IS NOT NULL
  AND (NOT pg_temp.oj_has(e.x->'expiresAt') OR pg_temp.oj_moment(e.x->'expiresAt') IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM "liveBlocks" l WHERE l."businessId" = b."id")
ON CONFLICT ("businessId", "position") DO NOTHING;
--> statement-breakpoint
-- ===== geoQueries: one row a question =====
INSERT INTO "geoQueries" ("businessId", "position", "text", "kind", "reviewPhrase")
SELECT b."id", (e.n - 1)::integer, e.x->>'text', e.x->>'kind', CASE WHEN jsonb_typeof(e.x->'reviewPhrase') = 'string' AND btrim(e.x->>'reviewPhrase') <> '' THEN e.x->>'reviewPhrase' END
FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."geoQueries")) = 'array' THEN pg_temp.oj_json(b."geoQueries") ELSE '[]'::jsonb END) WITH ORDINALITY e(x, n)
WHERE jsonb_typeof(e.x->'text') = 'string' AND btrim(e.x->>'text') <> ''
  AND (e.x->>'kind') IN ('category', 'intent', 'comparison', 'brand')
  AND (e.x->'reviewPhrase' IS NULL OR jsonb_typeof(e.x->'reviewPhrase') IN ('string', 'null'))
  AND NOT EXISTS (SELECT 1 FROM "geoQueries" g WHERE g."businessId" = b."id")
ON CONFLICT ("businessId", "position") DO NOTHING;
--> statement-breakpoint
-- ===== team: anyone on businesses.team not yet in teamMembers, by their #id (profileKeptId), as G3.15b's copy numbers them:
-- their own #id when they have one, else the next free one in list order. A part too long for its column is not cut: that
-- person is left and counted below.
WITH el AS (
  SELECT b."id" AS bid, e.x, e.n,
    CASE WHEN jsonb_typeof(e.x->'id') = 'number' AND (e.x->>'id') ~ '^[0-9]{1,9}$' THEN nullif(greatest((e.x->>'id')::integer, 0), 0) END AS kept
  FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."team")) = 'array' THEN pg_temp.oj_json(b."team") ELSE '[]'::jsonb END) WITH ORDINALITY e(x, n)
  WHERE jsonb_typeof(e.x->'name') = 'string' AND btrim(e.x->>'name') <> ''
), mx AS (SELECT bid, coalesce(max(kept), 0) AS m FROM el GROUP BY bid),
people AS (
  SELECT el.bid, el.x, coalesce(el.kept, mx.m + (row_number() OVER (PARTITION BY el.bid, (el.kept IS NULL) ORDER BY el.n))::integer) AS pid
  FROM el JOIN mx ON mx.bid = el.bid
)
INSERT INTO "teamMembers" ("businessId", "name", "role", "phone", "email", "profileKeptId")
SELECT p.bid, btrim(p.x->>'name'),
  CASE WHEN jsonb_typeof(p.x->'role') = 'string' AND btrim(p.x->>'role') <> '' THEN btrim(p.x->>'role') END,
  CASE WHEN jsonb_typeof(p.x->'phone') = 'string' AND btrim(p.x->>'phone') <> '' THEN btrim(p.x->>'phone') END,
  CASE WHEN jsonb_typeof(p.x->'email') = 'string' AND btrim(p.x->>'email') <> '' THEN btrim(p.x->>'email') END,
  p.pid
FROM people p
WHERE length(btrim(p.x->>'name')) <= 120
  AND (jsonb_typeof(p.x->'role') IS DISTINCT FROM 'string' OR length(btrim(p.x->>'role')) <= 80)
  AND (jsonb_typeof(p.x->'phone') IS DISTINCT FROM 'string' OR length(btrim(p.x->>'phone')) <= 32)
  AND (jsonb_typeof(p.x->'email') IS DISTINCT FROM 'string' OR length(btrim(p.x->>'email')) <= 320)
ON CONFLICT ("businessId", "profileKeptId") DO NOTHING;
--> statement-breakpoint
-- ===== hours: each line as its typed rows (parse-only: the stored hours format), in order =====
INSERT INTO "businessHours" ("businessId", "position", "weekday", "opensMinute", "closesMinute", "closedAllDay", "closedOn", "closedUntil", "note")
SELECT r.bid, (row_number() OVER (PARTITION BY r.bid ORDER BY r.n, r.sub) - 1)::integer, r.weekday, r.opens, r.closes, r.closed, r.closed_on, r.closed_until, r.note
FROM (
  SELECT b."id" AS bid, e.n, h.*
  FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."hours")) = 'array' THEN pg_temp.oj_json(b."hours") ELSE '[]'::jsonb END) WITH ORDINALITY e(x, n),
    pg_temp.oj_hours_line(CASE WHEN jsonb_typeof(e.x) = 'string' THEN e.x #>> '{}' ELSE '' END) h
  WHERE h.ok AND NOT EXISTS (SELECT 1 FROM "businessHours" bh WHERE bh."businessId" = b."id")
) r
ON CONFLICT ("businessId", "position") DO NOTHING;
--> statement-breakpoint
-- ===== siteContent: the values read from the raw reads, each in its column; its pre-G3.14c parts into the website's columns =====
UPDATE "businesses" SET "siteCrawledAt" = pg_temp.oj_moment(pg_temp.oj_json("siteContent") #> '{crawl,at}') WHERE "siteCrawledAt" IS NULL AND pg_temp.oj_moment(pg_temp.oj_json("siteContent") #> '{crawl,at}') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "siteCrawlAddress" = pg_temp.oj_json("siteContent") #>> '{crawl,site}' WHERE "siteCrawlAddress" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent") #> '{crawl,site}') = 'string' AND btrim(pg_temp.oj_json("siteContent") #>> '{crawl,site}') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "siteCrawlBlocked" = (pg_temp.oj_json("siteContent") #>> '{crawl,blocked}')::boolean WHERE "siteCrawlBlocked" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent") #> '{crawl,blocked}') = 'boolean';
--> statement-breakpoint
UPDATE "businesses" SET "siteCrawlRendered" = round((pg_temp.oj_json("siteContent") #>> '{crawl,rendered}')::numeric)::integer WHERE "siteCrawlRendered" IS NULL AND (CASE WHEN jsonb_typeof(pg_temp.oj_json("siteContent") #> '{crawl,rendered}') = 'number' THEN (pg_temp.oj_json("siteContent") #>> '{crawl,rendered}')::numeric >= 0 AND (pg_temp.oj_json("siteContent") #>> '{crawl,rendered}')::numeric < 2147483647 ELSE false END);
--> statement-breakpoint
UPDATE "businesses" SET "siteSourcesAt" = pg_temp.oj_moment(pg_temp.oj_json("siteContent") #> '{sources,at}') WHERE "siteSourcesAt" IS NULL AND pg_temp.oj_moment(pg_temp.oj_json("siteContent") #> '{sources,at}') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "siteSourcesAddress" = pg_temp.oj_json("siteContent") #>> '{sources,site}' WHERE "siteSourcesAddress" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent") #> '{sources,site}') = 'string' AND btrim(pg_temp.oj_json("siteContent") #>> '{sources,site}') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "siteSourcesFailed" = pg_temp.oj_words(pg_temp.oj_json("siteContent") #> '{sources,failed}') WHERE "siteSourcesFailed" IS NULL AND pg_temp.oj_words(pg_temp.oj_json("siteContent") #> '{sources,failed}') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "siteSourcePhotos" = pg_temp.oj_words(pg_temp.oj_json("siteContent") #> '{sources,photos}') WHERE "siteSourcePhotos" IS NULL AND pg_temp.oj_words(pg_temp.oj_json("siteContent") #> '{sources,photos}') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "sourceInstagram" = pg_temp.oj_json("siteContent") #>> '{sources,social,instagram}' WHERE "sourceInstagram" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent") #> '{sources,social,instagram}') = 'string' AND btrim(pg_temp.oj_json("siteContent") #>> '{sources,social,instagram}') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "sourceFacebook" = pg_temp.oj_json("siteContent") #>> '{sources,social,facebook}' WHERE "sourceFacebook" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent") #> '{sources,social,facebook}') = 'string' AND btrim(pg_temp.oj_json("siteContent") #>> '{sources,social,facebook}') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "sourceLinkedin" = pg_temp.oj_json("siteContent") #>> '{sources,social,linkedin}' WHERE "sourceLinkedin" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent") #> '{sources,social,linkedin}') = 'string' AND btrim(pg_temp.oj_json("siteContent") #>> '{sources,social,linkedin}') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "sourceX" = pg_temp.oj_json("siteContent") #>> '{sources,social,x}' WHERE "sourceX" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent") #> '{sources,social,x}') = 'string' AND btrim(pg_temp.oj_json("siteContent") #>> '{sources,social,x}') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "sourceYoutube" = pg_temp.oj_json("siteContent") #>> '{sources,social,youtube}' WHERE "sourceYoutube" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent") #> '{sources,social,youtube}') = 'string' AND btrim(pg_temp.oj_json("siteContent") #>> '{sources,social,youtube}') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "sourceTiktok" = pg_temp.oj_json("siteContent") #>> '{sources,social,tiktok}' WHERE "sourceTiktok" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent") #> '{sources,social,tiktok}') = 'string' AND btrim(pg_temp.oj_json("siteContent") #>> '{sources,social,tiktok}') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "sourceYelp" = pg_temp.oj_json("siteContent") #>> '{sources,social,yelp}' WHERE "sourceYelp" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent") #> '{sources,social,yelp}') = 'string' AND btrim(pg_temp.oj_json("siteContent") #>> '{sources,social,yelp}') <> '';
--> statement-breakpoint
UPDATE "businesses" SET "siteDraft" = pg_temp.oj_json("siteContent")->'draft' WHERE "siteDraft" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent")->'draft') = 'object';
--> statement-breakpoint
UPDATE "businesses" SET "siteLive" = pg_temp.oj_json("siteContent")->'live' WHERE "siteLive" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent")->'live') = 'object';
--> statement-breakpoint
UPDATE "businesses" SET "siteHistory" = pg_temp.oj_json("siteContent")->'history' WHERE "siteHistory" IS NULL AND jsonb_typeof(pg_temp.oj_json("siteContent")->'history') = 'array' AND jsonb_array_length(pg_temp.oj_json("siteContent")->'history') > 0;
--> statement-breakpoint
UPDATE "businesses" SET "siteDraftAt" = pg_temp.oj_moment(pg_temp.oj_json("siteContent")->'draftAt') WHERE "siteDraftAt" IS NULL AND pg_temp.oj_moment(pg_temp.oj_json("siteContent")->'draftAt') IS NOT NULL;
--> statement-breakpoint
UPDATE "businesses" SET "sitePublishedAt" = pg_temp.oj_moment(pg_temp.oj_json("siteContent")->'publishedAt') WHERE "sitePublishedAt" IS NULL AND pg_temp.oj_moment(pg_temp.oj_json("siteContent")->'publishedAt') IS NOT NULL;
--> statement-breakpoint
-- ===== THE LEFTOVER COUNT (last): every value still in a moved JSON column with no typed home, listed and counted per
-- column. Any at all, and the migration stops: nothing above is applied.
DO $$
DECLARE lo record; n integer; total integer := 0;
BEGIN
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."goals"), b."goalKeys") x) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.goals #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.goals: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."toolsUsed"), b."toolsInUse") x) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.toolsUsed #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.toolsUsed: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."toolsWanted"), b."helpWantedKeys") x) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.toolsWanted #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.toolsWanted: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."languages"), b."languageCodes") x) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.languages #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.languages: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."brandPhotos"), b."brandPhotoUrls") x) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.brandPhotos #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.brandPhotos: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", e.key || ': ' || e.value::text FROM "businesses" b, jsonb_each(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."preferredChannels")) = 'object' THEN pg_temp.oj_json(b."preferredChannels") ELSE '{}'::jsonb END) e
  WHERE jsonb_typeof(e.value) <> 'null' AND NOT (CASE WHEN jsonb_typeof(e.value) <> 'boolean' THEN false WHEN e.key = 'sms' THEN b."prefersSms" IS NOT DISTINCT FROM (e.value #>> '{}')::boolean WHEN e.key = 'email' THEN b."prefersEmail" IS NOT DISTINCT FROM (e.value #>> '{}')::boolean ELSE false END)
  UNION ALL SELECT b."id", pg_temp.oj_json(b."preferredChannels")::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."preferredChannels")) AND jsonb_typeof(pg_temp.oj_json(b."preferredChannels")) <> 'object' ) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.preferredChannels #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.preferredChannels: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", 'tone: ' || x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."voiceProfile")->'tone', b."voiceTone") x WHERE jsonb_typeof(pg_temp.oj_json(b."voiceProfile")) = 'object'
  UNION ALL SELECT b."id", 'phrasesUse: ' || x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."voiceProfile")->'phrasesUse', b."voicePhrasesUse") x WHERE jsonb_typeof(pg_temp.oj_json(b."voiceProfile")) = 'object'
  UNION ALL SELECT b."id", 'phrasesAvoid: ' || x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."voiceProfile")->'phrasesAvoid', b."voicePhrasesAvoid") x WHERE jsonb_typeof(pg_temp.oj_json(b."voiceProfile")) = 'object'
  UNION ALL SELECT b."id", 'forbiddenClaims: ' || x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."voiceProfile")->'forbiddenClaims', b."voiceForbiddenClaims") x WHERE jsonb_typeof(pg_temp.oj_json(b."voiceProfile")) = 'object'
  UNION ALL SELECT b."id", 'lessons: ' || x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."voiceProfile")->'lessons', b."voiceLessons") x WHERE jsonb_typeof(pg_temp.oj_json(b."voiceProfile")) = 'object'
  UNION ALL SELECT b."id", 'audience: ' || (pg_temp.oj_json(b."voiceProfile")->'audience')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."voiceProfile")->'audience') AND b."voiceAudience" IS NULL
  UNION ALL SELECT b."id", 'signoff: ' || (pg_temp.oj_json(b."voiceProfile")->'signoff')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."voiceProfile")->'signoff') AND b."voiceSignoff" IS NULL
  UNION ALL SELECT b."id", 'updatedAt: ' || (pg_temp.oj_json(b."voiceProfile")->'updatedAt')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."voiceProfile")->'updatedAt') AND b."voiceUpdatedAt" IS NULL
  UNION ALL SELECT b."id", e.key || ': ' || e.value::text FROM "businesses" b, jsonb_each(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."voiceProfile")) = 'object' THEN pg_temp.oj_json(b."voiceProfile") ELSE '{}'::jsonb END) e WHERE e.key NOT IN ('tone','phrasesUse','phrasesAvoid','audience','forbiddenClaims','signoff','lessons','updatedAt') AND pg_temp.oj_has(e.value)
  UNION ALL SELECT b."id", pg_temp.oj_json(b."voiceProfile")::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."voiceProfile")) AND jsonb_typeof(pg_temp.oj_json(b."voiceProfile")) <> 'object' ) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.voiceProfile #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.voiceProfile: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", 'services: ' || x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."keywordMap")->'services', b."keywordServices") x WHERE jsonb_typeof(pg_temp.oj_json(b."keywordMap")) = 'object'
  UNION ALL SELECT b."id", 'areas: ' || x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."keywordMap")->'areas', b."keywordAreas") x WHERE jsonb_typeof(pg_temp.oj_json(b."keywordMap")) = 'object'
  UNION ALL SELECT b."id", 'askedOfEngines: ' || x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."keywordMap")->'askedOfEngines', b."keywordAskedOfEngines") x WHERE jsonb_typeof(pg_temp.oj_json(b."keywordMap")) = 'object'
  UNION ALL SELECT b."id", 'generatedAt: ' || (pg_temp.oj_json(b."keywordMap")->'generatedAt')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."keywordMap")->'generatedAt') AND b."keywordMapAt" IS NULL
  UNION ALL SELECT b."id", 'message: ' || (pg_temp.oj_json(b."keywordMap")->'message')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."keywordMap")->'message') AND b."keywordMessage" IS NULL
  UNION ALL SELECT b."id", 'phrase: ' || e.x::text FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."keywordMap")->'phrases') = 'array' THEN pg_temp.oj_json(b."keywordMap")->'phrases' ELSE '[]'::jsonb END) e(x)
    WHERE pg_temp.oj_has(e.x) AND NOT EXISTS (SELECT 1 FROM "keywordPhrases" k WHERE k."businessId" = b."id" AND k."phrase" = e.x->>'phrase' AND k."service" = e.x->>'service' AND k."area" IS NOT DISTINCT FROM (CASE WHEN jsonb_typeof(e.x->'area') = 'string' AND btrim(e.x->>'area') <> '' THEN e.x->>'area' END))
  UNION ALL SELECT b."id", 'phrases: ' || (pg_temp.oj_json(b."keywordMap")->'phrases')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."keywordMap")->'phrases') AND jsonb_typeof(pg_temp.oj_json(b."keywordMap")->'phrases') <> 'array' 
  UNION ALL SELECT b."id", e.key || ': ' || e.value::text FROM "businesses" b, jsonb_each(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."keywordMap")) = 'object' THEN pg_temp.oj_json(b."keywordMap") ELSE '{}'::jsonb END) e WHERE e.key NOT IN ('generatedAt','services','areas','phrases','askedOfEngines','message') AND pg_temp.oj_has(e.value)
  UNION ALL SELECT b."id", pg_temp.oj_json(b."keywordMap")::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."keywordMap")) AND jsonb_typeof(pg_temp.oj_json(b."keywordMap")) <> 'object' ) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.keywordMap #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.keywordMap: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", 'defaultDays: ' || (pg_temp.oj_json(b."serviceIntervals")->'defaultDays')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."serviceIntervals")->'defaultDays') AND b."recallDefaultDays" IS NULL
  UNION ALL SELECT b."id", 'byService ' || e.k || ': ' || e.v::text FROM "businesses" b, jsonb_each(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."serviceIntervals")->'byService') = 'object' THEN pg_temp.oj_json(b."serviceIntervals")->'byService' ELSE '{}'::jsonb END) e(k, v)
    WHERE jsonb_typeof(e.v) <> 'null' AND NOT EXISTS (SELECT 1 FROM "recallIntervals" r WHERE r."businessId" = b."id" AND r."service" = e.k)
  UNION ALL SELECT b."id", e.key || ': ' || e.value::text FROM "businesses" b, jsonb_each(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."serviceIntervals")) = 'object' THEN pg_temp.oj_json(b."serviceIntervals") ELSE '{}'::jsonb END) e WHERE e.key NOT IN ('defaultDays','byService') AND pg_temp.oj_has(e.value)
  UNION ALL SELECT b."id", pg_temp.oj_json(b."serviceIntervals")::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."serviceIntervals")) AND jsonb_typeof(pg_temp.oj_json(b."serviceIntervals")) <> 'object' ) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.serviceIntervals #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.serviceIntervals: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", 'give: ' || (pg_temp.oj_json(b."referralProgram")->'give')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."referralProgram")->'give') AND b."referralGive" IS NULL
  UNION ALL SELECT b."id", 'get: ' || (pg_temp.oj_json(b."referralProgram")->'get')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."referralProgram")->'get') AND b."referralGet" IS NULL
  UNION ALL SELECT b."id", 'startedAt: ' || (pg_temp.oj_json(b."referralProgram")->'startedAt')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."referralProgram")->'startedAt') AND b."referralStartedAt" IS NULL
  UNION ALL SELECT b."id", e.key || ': ' || e.value::text FROM "businesses" b, jsonb_each(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."referralProgram")) = 'object' THEN pg_temp.oj_json(b."referralProgram") ELSE '{}'::jsonb END) e WHERE e.key NOT IN ('give','get','startedAt') AND pg_temp.oj_has(e.value)
  UNION ALL SELECT b."id", pg_temp.oj_json(b."referralProgram")::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."referralProgram")) AND jsonb_typeof(pg_temp.oj_json(b."referralProgram")) <> 'object' ) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.referralProgram #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.referralProgram: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", e.x::text FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."learnings")) = 'array' THEN pg_temp.oj_json(b."learnings") ELSE '[]'::jsonb END) e(x)
    WHERE pg_temp.oj_has(e.x) AND (pg_temp.oj_has(e.x->'day') OR pg_temp.oj_has(e.x->'note')) AND NOT EXISTS (SELECT 1 FROM "businessLearnings" t WHERE t."businessId" = b."id" AND t."day" = pg_temp.oj_day(e.x->'day') AND t."note" IS NOT DISTINCT FROM (CASE WHEN jsonb_typeof(e.x->'note') = 'string' AND btrim(e.x->>'note') <> '' THEN e.x->>'note' END))
  UNION ALL SELECT b."id", pg_temp.oj_json(b."learnings")::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."learnings")) AND jsonb_typeof(pg_temp.oj_json(b."learnings")) <> 'array' ) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.learnings #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.learnings: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", e.x::text FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."livePageBlocks")) = 'array' THEN pg_temp.oj_json(b."livePageBlocks") ELSE '[]'::jsonb END) e(x)
    WHERE pg_temp.oj_has(e.x) AND NOT EXISTS (SELECT 1 FROM "liveBlocks" t WHERE t."businessId" = b."id" AND t."blockKey" = e.x->>'id' AND t."title" = e.x->>'title' AND t."body" = e.x->>'body' AND t."kind" = e.x->>'kind' )
  UNION ALL SELECT b."id", pg_temp.oj_json(b."livePageBlocks")::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."livePageBlocks")) AND jsonb_typeof(pg_temp.oj_json(b."livePageBlocks")) <> 'array' ) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.livePageBlocks #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.livePageBlocks: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", e.x::text FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."geoQueries")) = 'array' THEN pg_temp.oj_json(b."geoQueries") ELSE '[]'::jsonb END) e(x)
    WHERE pg_temp.oj_has(e.x) AND NOT EXISTS (SELECT 1 FROM "geoQueries" t WHERE t."businessId" = b."id" AND t."text" = e.x->>'text' AND t."kind" = e.x->>'kind' )
  UNION ALL SELECT b."id", pg_temp.oj_json(b."geoQueries")::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."geoQueries")) AND jsonb_typeof(pg_temp.oj_json(b."geoQueries")) <> 'array' ) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.geoQueries #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.geoQueries: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (WITH el AS (
  SELECT b."id" AS bid, e.x, e.n,
    CASE WHEN jsonb_typeof(e.x->'id') = 'number' AND (e.x->>'id') ~ '^[0-9]{1,9}$' THEN nullif(greatest((e.x->>'id')::integer, 0), 0) END AS kept
  FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."team")) = 'array' THEN pg_temp.oj_json(b."team") ELSE '[]'::jsonb END) WITH ORDINALITY e(x, n)
  WHERE jsonb_typeof(e.x->'name') = 'string' AND btrim(e.x->>'name') <> ''
), mx AS (SELECT bid, coalesce(max(kept), 0) AS m FROM el GROUP BY bid),
people AS (
  SELECT el.bid, el.x, coalesce(el.kept, mx.m + (row_number() OVER (PARTITION BY el.bid, (el.kept IS NULL) ORDER BY el.n))::integer) AS pid
  FROM el JOIN mx ON mx.bid = el.bid
)
  SELECT p.bid, p.x::text FROM people p WHERE NOT EXISTS (SELECT 1 FROM "teamMembers" t WHERE t."businessId" = p.bid AND t."profileKeptId" = p.pid)
  UNION ALL SELECT b."id", e.x::text FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."team")) = 'array' THEN pg_temp.oj_json(b."team") ELSE '[]'::jsonb END) e(x)
    WHERE pg_temp.oj_has(e.x) AND NOT (jsonb_typeof(e.x->'name') = 'string' AND btrim(e.x->>'name') <> '')
      AND (jsonb_typeof(e.x) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_each(e.x) f WHERE f.key <> 'id' AND pg_temp.oj_has(f.value)))
  UNION ALL SELECT b."id", pg_temp.oj_json(b."team")::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."team")) AND jsonb_typeof(pg_temp.oj_json(b."team")) <> 'array' ) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.team #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.team: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", e.x::text FROM "businesses" b, jsonb_array_elements(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."hours")) = 'array' THEN pg_temp.oj_json(b."hours") ELSE '[]'::jsonb END) e(x)
    WHERE pg_temp.oj_has(e.x) AND (jsonb_typeof(e.x) <> 'string' OR EXISTS (SELECT 1 FROM pg_temp.oj_hours_line(e.x #>> '{}') h WHERE NOT h.ok))
  UNION ALL SELECT b."id", pg_temp.oj_json(b."hours")::text FROM "businesses" b WHERE jsonb_typeof(pg_temp.oj_json(b."hours")) = 'array' AND EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.oj_json(b."hours")) e(x) WHERE jsonb_typeof(e.x) = 'string' AND btrim(e.x #>> '{}') <> '') AND NOT EXISTS (SELECT 1 FROM "businessHours" bh WHERE bh."businessId" = b."id")
  UNION ALL SELECT b."id", pg_temp.oj_json(b."hours")::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."hours")) AND jsonb_typeof(pg_temp.oj_json(b."hours")) <> 'array' ) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.hours #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.hours: % leftover', n;
  total := total + n;
  n := 0;
  FOR lo IN SELECT q.* FROM (SELECT b."id", 'crawl.at: ' || (pg_temp.oj_json(b."siteContent") #> '{crawl,at}')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent") #> '{crawl,at}') AND jsonb_typeof(pg_temp.oj_json(b."siteContent") #> '{crawl,at}') <> 'boolean' AND b."siteCrawledAt" IS NULL
  UNION ALL SELECT b."id", 'crawl.site: ' || (pg_temp.oj_json(b."siteContent") #> '{crawl,site}')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent") #> '{crawl,site}') AND jsonb_typeof(pg_temp.oj_json(b."siteContent") #> '{crawl,site}') <> 'boolean' AND b."siteCrawlAddress" IS NULL
  UNION ALL SELECT b."id", 'crawl.blocked: ' || (pg_temp.oj_json(b."siteContent") #> '{crawl,blocked}')::text FROM "businesses" b WHERE jsonb_typeof(pg_temp.oj_json(b."siteContent") #> '{crawl,blocked}') IS NOT NULL AND jsonb_typeof(pg_temp.oj_json(b."siteContent") #> '{crawl,blocked}') <> 'null' AND b."siteCrawlBlocked" IS NULL
  UNION ALL SELECT b."id", 'crawl.rendered: ' || (pg_temp.oj_json(b."siteContent") #> '{crawl,rendered}')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent") #> '{crawl,rendered}') AND jsonb_typeof(pg_temp.oj_json(b."siteContent") #> '{crawl,rendered}') <> 'boolean' AND b."siteCrawlRendered" IS NULL
  UNION ALL SELECT b."id", 'sources.at: ' || (pg_temp.oj_json(b."siteContent") #> '{sources,at}')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent") #> '{sources,at}') AND jsonb_typeof(pg_temp.oj_json(b."siteContent") #> '{sources,at}') <> 'boolean' AND b."siteSourcesAt" IS NULL
  UNION ALL SELECT b."id", 'sources.site: ' || (pg_temp.oj_json(b."siteContent") #> '{sources,site}')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent") #> '{sources,site}') AND jsonb_typeof(pg_temp.oj_json(b."siteContent") #> '{sources,site}') <> 'boolean' AND b."siteSourcesAddress" IS NULL
  UNION ALL SELECT b."id", 'sources.failed: ' || x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."siteContent") #> '{sources,failed}', b."siteSourcesFailed") x
  UNION ALL SELECT b."id", 'sources.photos: ' || x::text FROM "businesses" b, pg_temp.oj_words_left(pg_temp.oj_json(b."siteContent") #> '{sources,photos}', b."siteSourcePhotos") x
  UNION ALL SELECT b."id", 'sources.social.instagram: ' || (pg_temp.oj_json(b."siteContent") #> '{sources,social,instagram}')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent") #> '{sources,social,instagram}') AND b."sourceInstagram" IS NULL
  UNION ALL SELECT b."id", 'sources.social.facebook: ' || (pg_temp.oj_json(b."siteContent") #> '{sources,social,facebook}')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent") #> '{sources,social,facebook}') AND b."sourceFacebook" IS NULL
  UNION ALL SELECT b."id", 'sources.social.linkedin: ' || (pg_temp.oj_json(b."siteContent") #> '{sources,social,linkedin}')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent") #> '{sources,social,linkedin}') AND b."sourceLinkedin" IS NULL
  UNION ALL SELECT b."id", 'sources.social.x: ' || (pg_temp.oj_json(b."siteContent") #> '{sources,social,x}')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent") #> '{sources,social,x}') AND b."sourceX" IS NULL
  UNION ALL SELECT b."id", 'sources.social.youtube: ' || (pg_temp.oj_json(b."siteContent") #> '{sources,social,youtube}')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent") #> '{sources,social,youtube}') AND b."sourceYoutube" IS NULL
  UNION ALL SELECT b."id", 'sources.social.tiktok: ' || (pg_temp.oj_json(b."siteContent") #> '{sources,social,tiktok}')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent") #> '{sources,social,tiktok}') AND b."sourceTiktok" IS NULL
  UNION ALL SELECT b."id", 'sources.social.yelp: ' || (pg_temp.oj_json(b."siteContent") #> '{sources,social,yelp}')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent") #> '{sources,social,yelp}') AND b."sourceYelp" IS NULL
  UNION ALL SELECT b."id", 'sources.social.' || e.key || ': ' || e.value::text FROM "businesses" b, jsonb_each(CASE WHEN jsonb_typeof(pg_temp.oj_json(b."siteContent") #> '{sources,social}') = 'object' THEN pg_temp.oj_json(b."siteContent") #> '{sources,social}' ELSE '{}'::jsonb END) e WHERE e.key NOT IN ('instagram','facebook','linkedin','x','youtube','tiktok','yelp') AND pg_temp.oj_has(e.value)
  UNION ALL SELECT b."id", 'draft: ' || left((pg_temp.oj_json(b."siteContent")->'draft')::text, 200) FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent")->'draft') AND b."siteDraft" IS NULL
  UNION ALL SELECT b."id", 'live: ' || left((pg_temp.oj_json(b."siteContent")->'live')::text, 200) FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent")->'live') AND b."siteLive" IS NULL
  UNION ALL SELECT b."id", 'history: ' || left((pg_temp.oj_json(b."siteContent")->'history')::text, 200) FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent")->'history') AND b."siteHistory" IS NULL
  UNION ALL SELECT b."id", 'draftAt: ' || (pg_temp.oj_json(b."siteContent")->'draftAt')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent")->'draftAt') AND b."siteDraftAt" IS NULL
  UNION ALL SELECT b."id", 'publishedAt: ' || (pg_temp.oj_json(b."siteContent")->'publishedAt')::text FROM "businesses" b WHERE pg_temp.oj_has(pg_temp.oj_json(b."siteContent")->'publishedAt') AND b."sitePublishedAt" IS NULL) q(id, val)
  LOOP
    RAISE NOTICE 'leftover businesses.siteContent #%: %', lo.id, lo.val;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'businesses.siteContent: % leftover', n;
  total := total + n;
  IF total > 0 THEN RAISE EXCEPTION '0045_business_values: % value(s) could not be typed (listed above); nothing was applied', total; END IF;
END $$;
