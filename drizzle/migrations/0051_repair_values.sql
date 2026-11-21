-- A REPAIR'S FILES AND WHAT THE VENDOR DID, AS ROWS OF THEIR OWN (step 6, 10-19; the owner's rule 14: values are typed).
-- "repairs" kept its photos ("photoFileIds"), the files added through the vendor's page ("vendorPageFileIds"), an earlier
-- vendor's files the page does not show ("vendorPageHiddenFileIds") and what the vendor did there ("vendorEvents") as four
-- JSON lists. Each item becomes a typed row: a file in "repairFiles" (its role, its place, the file by a real foreign key to
-- "businessDocuments"), an event in "repairVendorEvents" (when, what, the vendor's note).
-- Added: the tables "repairFiles" (id, businessId, repairId REFERENCES "repairs"("id"), role, position, fileId REFERENCES
-- "businessDocuments"("id"), removedAt, createdAt; unique ("repairId", "role", "position")) and "repairVendorEvents" (id,
-- businessId, repairId REFERENCES "repairs"("id"), position, at, what, note, removedAt, createdAt; unique ("repairId",
-- "position")), each with its business index and its row policy.
-- Additive only: nothing is dropped, renamed, deleted or rewritten; the four JSON columns stay exactly as they are (rule 5).
-- Safe to run twice: a row is added only where its place is empty (ON CONFLICT DO NOTHING).
-- What is copied, by SQL type tests only: a file id only where it is a whole number of a file on file of the same business;
-- an event only where its "at" is a moment and its "what" one of on_my_way, done, note, photo, invoice (its note as written,
-- a string, or none). The last statement counts every item that did not land and stops the release unless there are none.
-- The one command: npx tsx scripts/db-migrate.ts --only 0051_repair_values
CREATE TABLE IF NOT EXISTS "repairFiles" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "repairId" integer NOT NULL REFERENCES "repairs"("id"),
  "role" varchar(20) NOT NULL,
  "position" integer NOT NULL,
  "fileId" integer NOT NULL REFERENCES "businessDocuments"("id"),
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "repair_files_repair_role_position_uq" ON "repairFiles" USING btree ("repairId","role","position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "repair_files_business_idx" ON "repairFiles" USING btree ("businessId");
--> statement-breakpoint
ALTER TABLE "repairFiles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "repairFiles" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "repairFiles_tenant" ON "repairFiles";
--> statement-breakpoint
CREATE POLICY "repairFiles_tenant" ON "repairFiles" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "repairVendorEvents" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "repairId" integer NOT NULL REFERENCES "repairs"("id"),
  "position" integer NOT NULL,
  "at" timestamp with time zone NOT NULL,
  "what" varchar(16) NOT NULL,
  "note" text,
  "removedAt" timestamp with time zone,
  "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "repair_vendor_events_repair_position_uq" ON "repairVendorEvents" USING btree ("repairId","position");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "repair_vendor_events_business_idx" ON "repairVendorEvents" USING btree ("businessId");
--> statement-breakpoint
ALTER TABLE "repairVendorEvents" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "repairVendorEvents" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "repairVendorEvents_tenant" ON "repairVendorEvents";
--> statement-breakpoint
CREATE POLICY "repairVendorEvents_tenant" ON "repairVendorEvents" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
INSERT INTO "repairFiles" ("businessId", "repairId", "role", "position", "fileId")
SELECT r."businessId", r."id", 'photo', (e.n - 1)::int, (e.v #>> '{}')::int
FROM "repairs" r, jsonb_array_elements(CASE WHEN jsonb_typeof(r."photoFileIds") = 'array' THEN r."photoFileIds" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'number' AND (e.v #>> '{}') ~ '^[0-9]{1,9}$'
  AND EXISTS (SELECT 1 FROM "businessDocuments" d WHERE d."id" = (e.v #>> '{}')::int AND d."businessId" = r."businessId")
ON CONFLICT ("repairId", "role", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "repairFiles" ("businessId", "repairId", "role", "position", "fileId")
SELECT r."businessId", r."id", 'vendor_page', (e.n - 1)::int, (e.v #>> '{}')::int
FROM "repairs" r, jsonb_array_elements(CASE WHEN jsonb_typeof(r."vendorPageFileIds") = 'array' THEN r."vendorPageFileIds" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'number' AND (e.v #>> '{}') ~ '^[0-9]{1,9}$'
  AND EXISTS (SELECT 1 FROM "businessDocuments" d WHERE d."id" = (e.v #>> '{}')::int AND d."businessId" = r."businessId")
ON CONFLICT ("repairId", "role", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "repairFiles" ("businessId", "repairId", "role", "position", "fileId")
SELECT r."businessId", r."id", 'vendor_page_hidden', (e.n - 1)::int, (e.v #>> '{}')::int
FROM "repairs" r, jsonb_array_elements(CASE WHEN jsonb_typeof(r."vendorPageHiddenFileIds") = 'array' THEN r."vendorPageHiddenFileIds" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'number' AND (e.v #>> '{}') ~ '^[0-9]{1,9}$'
  AND EXISTS (SELECT 1 FROM "businessDocuments" d WHERE d."id" = (e.v #>> '{}')::int AND d."businessId" = r."businessId")
ON CONFLICT ("repairId", "role", "position") DO NOTHING;
--> statement-breakpoint
INSERT INTO "repairVendorEvents" ("businessId", "repairId", "position", "at", "what", "note")
SELECT r."businessId", r."id", (e.n - 1)::int, (e.v->>'at')::timestamptz, e.v->>'what',
  CASE WHEN jsonb_typeof(e.v->'note') = 'string' THEN e.v->>'note' ELSE NULL END
FROM "repairs" r, jsonb_array_elements(CASE WHEN jsonb_typeof(r."vendorEvents") = 'array' THEN r."vendorEvents" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
WHERE jsonb_typeof(e.v) = 'object' AND jsonb_typeof(e.v->'at') = 'string'
  AND (CASE WHEN (e.v->>'at') ~ ('^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' || 'T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9](\.[0-9]+)?)?(Z|[+-]([01][0-9]|2[0-3]):?[0-5][0-9])$') THEN to_char(make_date(substr(e.v->>'at', 1, 4)::int, substr(e.v->>'at', 6, 2)::int, 1) + (substr(e.v->>'at', 9, 2)::int - 1), 'YYYY-MM-DD') = substr(e.v->>'at', 1, 10) ELSE false END)
  AND (e.v->>'what') IN ('on_my_way', 'done', 'note', 'photo', 'invoice')
  AND (NOT (e.v ? 'note') OR jsonb_typeof(e.v->'note') IN ('string', 'null'))
ON CONFLICT ("repairId", "position") DO NOTHING;
--> statement-breakpoint
DO $$
DECLARE
  r record;
  n integer;
  total integer := 0;
BEGIN
  n := 0;
  FOR r IN
    SELECT x."id", x.col, x.pos, x.v FROM (
      SELECT rp."id", 'photoFileIds' AS col, 'photo' AS role, (e.n - 1)::int AS pos, e.v FROM "repairs" rp, jsonb_array_elements(CASE WHEN jsonb_typeof(rp."photoFileIds") = 'array' THEN rp."photoFileIds" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      UNION ALL
      SELECT rp."id", 'vendorPageFileIds', 'vendor_page', (e.n - 1)::int, e.v FROM "repairs" rp, jsonb_array_elements(CASE WHEN jsonb_typeof(rp."vendorPageFileIds") = 'array' THEN rp."vendorPageFileIds" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
      UNION ALL
      SELECT rp."id", 'vendorPageHiddenFileIds', 'vendor_page_hidden', (e.n - 1)::int, e.v FROM "repairs" rp, jsonb_array_elements(CASE WHEN jsonb_typeof(rp."vendorPageHiddenFileIds") = 'array' THEN rp."vendorPageHiddenFileIds" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    ) x
    WHERE jsonb_typeof(x.v) <> 'null' AND NOT EXISTS (SELECT 1 FROM "repairFiles" f WHERE f."repairId" = x."id" AND f."role" = x.role AND f."position" = x.pos)
    UNION ALL
    SELECT rp."id", c.col, -1, c.v FROM "repairs" rp, LATERAL (VALUES ('photoFileIds', rp."photoFileIds"), ('vendorPageFileIds', rp."vendorPageFileIds"), ('vendorPageHiddenFileIds', rp."vendorPageHiddenFileIds")) c(col, v)
    WHERE c.v IS NOT NULL AND jsonb_typeof(c.v) NOT IN ('array', 'null')
  LOOP
    RAISE NOTICE 'leftover repairs.% #%: [%] %', r.col, r."id", r.pos, r.v::text;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'repairs.photoFileIds, vendorPageFileIds, vendorPageHiddenFileIds: % leftover', n;
  total := total + n;
  n := 0;
  FOR r IN
    SELECT rp."id", (e.n - 1)::int AS pos, e.v FROM "repairs" rp, jsonb_array_elements(CASE WHEN jsonb_typeof(rp."vendorEvents") = 'array' THEN rp."vendorEvents" ELSE '[]'::jsonb END) WITH ORDINALITY e(v, n)
    WHERE jsonb_typeof(e.v) <> 'null' AND e.v <> '{}'::jsonb AND NOT EXISTS (SELECT 1 FROM "repairVendorEvents" ve WHERE ve."repairId" = rp."id" AND ve."position" = (e.n - 1)::int)
    UNION ALL
    SELECT rp."id", -1, rp."vendorEvents" FROM "repairs" rp WHERE rp."vendorEvents" IS NOT NULL AND jsonb_typeof(rp."vendorEvents") NOT IN ('array', 'null')
  LOOP
    RAISE NOTICE 'leftover repairs.vendorEvents #%: [%] %', r."id", r.pos, r.v::text;
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'repairs.vendorEvents: % leftover', n;
  total := total + n;
  IF total > 0 THEN
    RAISE EXCEPTION '0051_repair_values: % value(s) could not be typed (listed above); nothing was applied', total;
  END IF;
END $$;
