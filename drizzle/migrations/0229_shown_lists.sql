-- 2.8 (IMPACT-2.8, passed): one resolver + context. Additive: one new table, one new column, two backfills; no row is changed or removed.

-- The lists shown in a conversation, one row per record (server/resolver.ts reads them for "the second one").
CREATE TABLE IF NOT EXISTS "shownListRows" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "thread" integer DEFAULT 0 NOT NULL,
  "shownAt" timestamp with time zone NOT NULL,
  "listNo" integer NOT NULL,
  "position" integer NOT NULL,
  "kind" varchar(64) NOT NULL,
  "recordId" integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shownListRows_conv_shown_idx" ON "shownListRows" USING btree ("businessId","thread","shownAt");
--> statement-breakpoint
-- Rule 18: each conversation's last list kept today (conversationState key "lastList", one entry per kind with its time) becomes its
-- shown list: the kind shown last, its ids in their order. Run before the wall below; a conversation that already has rows is skipped,
-- so the statement can run again. The conversationState rows are kept as they are.
INSERT INTO "shownListRows" ("businessId", "thread", "shownAt", "listNo", "position", "kind", "recordId")
SELECT cs."businessId", cs."thread", to_timestamp((e.value->>'at')::bigint / 1000.0), 1, ids.ord::int, e.key, ids.id::int
FROM "conversationState" cs
CROSS JOIN LATERAL (
  SELECT j.key, j.value FROM jsonb_each(cs.value) j
  WHERE jsonb_typeof(j.value) = 'object' AND jsonb_typeof(j.value->'ids') = 'array' AND (j.value->>'at') IS NOT NULL
  ORDER BY (j.value->>'at')::bigint DESC LIMIT 1
) e
CROSS JOIN LATERAL jsonb_array_elements_text(e.value->'ids') WITH ORDINALITY AS ids(id, ord)
WHERE cs."key" = 'lastList' AND jsonb_typeof(cs.value) = 'object'
  AND NOT EXISTS (SELECT 1 FROM "shownListRows" s WHERE s."businessId" = cs."businessId" AND s."thread" = cs."thread");
--> statement-breakpoint
ALTER TABLE "shownListRows" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "shownListRows" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "shownListRows_tenant" ON "shownListRows";
--> statement-breakpoint
CREATE POLICY "shownListRows_tenant" ON "shownListRows" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
GRANT SELECT, INSERT ON "shownListRows" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "shownListRows_id_seq" TO cram_app;
--> statement-breakpoint
-- The assistant an imported chat history came from: a typed mark in place of the label's words.
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "chatSource" varchar(16);
--> statement-breakpoint
-- Rule 18: old histories by an exact compare of the label with the three labels code writes (chatExport.ts chatHistoryLabel); no prefix.
UPDATE "businessDocuments" SET "chatSource" = CASE "label"
  WHEN 'Chat history (ChatGPT)' THEN 'ChatGPT' WHEN 'Chat history (Claude)' THEN 'Claude' WHEN 'Chat history (Gemini)' THEN 'Gemini' END
WHERE "chatSource" IS NULL AND "label" IN ('Chat history (ChatGPT)', 'Chat history (Claude)', 'Chat history (Gemini)');
--> statement-breakpoint
-- What a conversation summary names, one row per mention (IMPACT-2.8 section 9): a record's kind and #id, or his words for one not on file.
CREATE TABLE IF NOT EXISTS "summaryMentions" (
  "id" serial PRIMARY KEY NOT NULL,
  "businessId" integer NOT NULL,
  "noteId" integer NOT NULL,
  "said" text,
  "kind" varchar(64),
  "recordId" integer,
  "onFile" boolean NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "summaryMentions_note_idx" ON "summaryMentions" USING btree ("noteId");
--> statement-breakpoint
ALTER TABLE "summaryMentions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "summaryMentions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "summaryMentions_tenant" ON "summaryMentions";
--> statement-breakpoint
CREATE POLICY "summaryMentions_tenant" ON "summaryMentions" USING ("businessId" = current_business_id()) WITH CHECK ("businessId" = current_business_id());
--> statement-breakpoint
GRANT SELECT, INSERT ON "summaryMentions" TO cram_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "summaryMentions_id_seq" TO cram_app;
