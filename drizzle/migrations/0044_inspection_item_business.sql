-- AN INSPECTION ITEM CARRIES ITS BUSINESS (every table has a definition, 10-19; spec 4.5: every business table carries its
-- business column). "inspectionItems" had none: its business was found only through its inspection. Its description
-- (server/entities/horizontal/shopCare.ts INSPECTION_ITEM) scopes by its own column, as every other record does.
-- Additive only: one new NULLABLE column on "inspectionItems" and its index. Nothing is dropped, renamed, deleted or
-- rewritten. Safe to run twice. The rows already on file are filled once, ONLY where the new column is empty, from their
-- inspection's business. The row policy on "inspectionItems" (through its inspection) is left as it is.
ALTER TABLE "inspectionItems" ADD COLUMN IF NOT EXISTS "businessId" integer;
--> statement-breakpoint
UPDATE "inspectionItems" ii SET "businessId" = i."businessId" FROM "inspections" i WHERE i."id" = ii."inspectionId" AND ii."businessId" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inspectionItems_business_idx" ON "inspectionItems" ("businessId");
