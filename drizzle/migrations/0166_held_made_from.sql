-- A HELD ITEM KNOWS THE EVENT IT WAS MADE FROM, AND IS WITHDRAWN WHEN THE EVENT NO LONGER STANDS (the owner, 10-24). "aiTasks" gains
-- "madeFromKind" (varchar: just_listed or just_leased) and "madeFromId" (integer: the deal's #id), set on the post's publish, its Google
-- profile post and its social post; and "withdrawnAt" (timestamptz): when it was withdrawn because its event no longer stands (the win
-- undone, the listing off his site). Withdrawn is a mark (status rejected, the reason in resolvedNote), never a delete.
-- Additive: three empty columns and an index; no data changed. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0166_held_made_from
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "madeFromKind" varchar(24);
--> statement-breakpoint
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "madeFromId" integer;
--> statement-breakpoint
ALTER TABLE "aiTasks" ADD COLUMN IF NOT EXISTS "withdrawnAt" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "aiTasks_made_from_idx" ON "aiTasks" ("businessId", "madeFromId") WHERE "madeFromKind" IS NOT NULL;
--> statement-breakpoint
COMMENT ON COLUMN "aiTasks"."withdrawnAt" IS 'When this held item was withdrawn because its event no longer stands (0166); a mark, never a delete.';
