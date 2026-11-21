-- FILES NO RECORD CLAIMS, MOVED OUT OF THE PUBLIC BUCKETS (the owner, 10-25: "61 public files with no record: move them to private
-- storage (no delete), list them, delete after 30 days if nothing claims them"). One row a file moved (scripts/filestore/quarantine.ts):
-- where it was, where it is now in the private bucket, its size and sha256, the account its path names (none for a path with no
-- account), when it was made and moved; when a record was found pointing at it (claimed) or it was put back (restored); and when its
-- copy was deleted, which happens only by the separate delete command he runs on or after 30 days (the row is kept).
-- Platform table (no account owns it: a file may name none). DEPENDS ON nothing. Additive: one table. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0183_storage_quarantine
CREATE TABLE IF NOT EXISTS "storageQuarantine" (
  "id" serial PRIMARY KEY,
  "fromBucket" text NOT NULL,
  "fromPath" text NOT NULL,
  "toKey" text NOT NULL,
  "sizeBytes" bigint NOT NULL,
  "sha256" varchar(64) NOT NULL,
  "accountId" integer,
  "madeAt" timestamp with time zone,
  "movedAt" timestamp with time zone NOT NULL DEFAULT now(),
  "claimedAt" timestamp with time zone,
  "claimedBy" text,
  "restoredAt" timestamp with time zone,
  "deletedAt" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "storageQuarantine_from_uq" ON "storageQuarantine" ("fromBucket", "fromPath");
