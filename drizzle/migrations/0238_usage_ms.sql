-- How long each model call took, in milliseconds (quality check J2). Additive; null on rows kept before it.
ALTER TABLE "aiUsage" ADD COLUMN IF NOT EXISTS "ms" integer;
