-- ONE TYPED POWER COLUMN (#93, the owner's engineer, 10-22): a suite's electrical service in amps on its listing, and a building's on
-- its building, each a typed figure (unit amps, the contract's). A suite with none takes its building's. Chat writes go to these
-- columns; the upload's extras.power and the fields added in chat (powerAmps) stay where they are, nothing is moved out or deleted.
--   1. The columns: listings."powerAmps", listingHistory."powerAmps" (a reading keeps what it stated), properties."powerAmps".
--   2. Copies, each only into an empty column, the old value kept where it is:
--      a. a listing's or building's added field powerAmps (his word in chat, current value, unit amps) into its column;
--      b. then extras.power whose value is a number and whose unit is written as amps (A, amp, amps, ampere, amperes) into the
--         column of the same record (a reading's into its reading). A value in another unit, or with none, is not copied.
-- Additive: new empty columns, then copies into them; nothing dropped or changed elsewhere. Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0110_power_amps_typed
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "powerAmps" double precision;
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "powerAmps" double precision;
--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN IF NOT EXISTS "powerAmps" double precision;
--> statement-breakpoint
UPDATE "listings" l SET "powerAmps" = v."valueNumber"
  FROM "entityAttributeValues" v JOIN "entityAttributeDefs" d ON d."id" = v."defId"
  WHERE v."recordId" = l."id" AND v."businessId" = l."businessId" AND d."businessId" = l."businessId" AND d."entity" = 'market_listing'
    AND d."key" = 'powerAmps' AND d."retiredAt" IS NULL AND v."current" AND v."valueNumber" IS NOT NULL
    AND coalesce(v."valueUnit", d."unit") = 'amps' AND l."powerAmps" IS NULL;
--> statement-breakpoint
UPDATE "properties" p SET "powerAmps" = v."valueNumber"
  FROM "entityAttributeValues" v JOIN "entityAttributeDefs" d ON d."id" = v."defId"
  WHERE v."recordId" = p."id" AND v."businessId" = p."businessId" AND d."businessId" = p."businessId" AND d."entity" = 'property'
    AND d."key" = 'powerAmps' AND d."retiredAt" IS NULL AND v."current" AND v."valueNumber" IS NOT NULL
    AND coalesce(v."valueUnit", d."unit") = 'amps' AND p."powerAmps" IS NULL;
--> statement-breakpoint
UPDATE "properties" SET "powerAmps" = ("extras"->'power'->>'value')::double precision
  WHERE "powerAmps" IS NULL AND jsonb_typeof("extras"->'power'->'value') = 'number'
    AND lower(coalesce("extras"->'power'->>'unit', '')) IN ('a', 'amp', 'amps', 'ampere', 'amperes');
--> statement-breakpoint
UPDATE "listings" SET "powerAmps" = ("extras"->'power'->>'value')::double precision
  WHERE "powerAmps" IS NULL AND jsonb_typeof("extras"->'power'->'value') = 'number'
    AND lower(coalesce("extras"->'power'->>'unit', '')) IN ('a', 'amp', 'amps', 'ampere', 'amperes');
--> statement-breakpoint
UPDATE "listingHistory" SET "powerAmps" = ("extras"->'power'->>'value')::double precision
  WHERE "powerAmps" IS NULL AND jsonb_typeof("extras"->'power'->'value') = 'number'
    AND lower(coalesce("extras"->'power'->>'unit', '')) IN ('a', 'amp', 'amps', 'ampere', 'amperes');
