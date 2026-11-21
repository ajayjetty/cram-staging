-- EASY INTAKE (plan item d, the owner's order 10-24: "email-in and the overnight queue first").
--   businesses."readReportsTonight" (off unless he says) and "readTonightHour" (22 until he says another, his time): read my reports
--     overnight. On, a report or flyer he adds waits and is read after hours.
--   businessDocuments."readAfter": when a waiting report's read starts; none once it started or when read at once.
-- Reports emailed to his reports address need no column: the upload's uploadedVia says email.
-- DEPENDS ON 0150. Additive: three columns, no data changed; every account reads at once as today until he says. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0188_intake_overnight
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "readReportsTonight" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "readTonightHour" integer NOT NULL DEFAULT 22;
--> statement-breakpoint
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "readAfter" timestamp with time zone;
