-- A POST MADE FROM AN EVENT OF HIS, ONCE (the owner, 10-24, website item 2): "just listed" when a listing of his goes on his site,
-- "just leased" when a listing of his is won. "microsites" gains "madeFromKind" (varchar: just_listed or just_leased) and
-- "madeFromId" (integer: the deal's #id), and one index makes a second post of the same event impossible.
-- Additive: two empty columns and a unique index over rows that carry them (none today). Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0165_page_made_from
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "madeFromKind" varchar(24);
--> statement-breakpoint
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "madeFromId" integer;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "microsites_made_from_once" ON "microsites" ("businessId", "madeFromKind", "madeFromId") WHERE "madeFromKind" IS NOT NULL;
--> statement-breakpoint
COMMENT ON COLUMN "microsites"."madeFromKind" IS 'The event a post was made from: just_listed or just_leased (website item 2, 0165); once per event.';
