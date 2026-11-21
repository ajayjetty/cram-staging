-- 0011 made tasks."completedAt" and "doneLog"."createdAt" plain timestamps; every other time in
-- the schema is a timestamp with time zone (drizzle/schema.ts, ts()). Values written so far are
-- UTC (the server and the database run in UTC), so they are read as UTC. Safe to run twice: a
-- column already with a zone is left as it is.
DO $$ BEGIN
  IF (SELECT data_type FROM information_schema.columns WHERE table_name = 'tasks' AND column_name = 'completedAt') = 'timestamp without time zone' THEN
    ALTER TABLE "tasks" ALTER COLUMN "completedAt" TYPE timestamp with time zone USING "completedAt" AT TIME ZONE 'UTC';
  END IF;
  IF (SELECT data_type FROM information_schema.columns WHERE table_name = 'doneLog' AND column_name = 'createdAt') = 'timestamp without time zone' THEN
    ALTER TABLE "doneLog" ALTER COLUMN "createdAt" TYPE timestamp with time zone USING "createdAt" AT TIME ZONE 'UTC';
  END IF;
END $$;
