-- A DEAL MARKED OFF-MARKET, AS A TYPED DAY (deals rebuilt on the descriptions, 10-18; the owner's rule 14: values are typed
-- columns). Was a "[off-market]" line written into the deal's notes. Additive only: one new NULLABLE column on "deals".
-- Nothing is dropped, renamed, deleted or rewritten. Safe to run twice. The row policy on "deals" covers the new column.
-- The deals already marked in their notes are filled once, ONLY where the new column is empty, with the day the deal was
-- last changed (the day it was marked is not kept anywhere else); their notes are left exactly as they are.
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "offMarketOn" date;
--> statement-breakpoint
UPDATE "deals" SET "offMarketOn" = ("updatedAt")::date WHERE "offMarketOn" IS NULL AND "notes" ~* '\[off[\s-]?market\]';
