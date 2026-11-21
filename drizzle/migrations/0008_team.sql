-- The team on the profile: names, roles and a way to reach them. No logins.
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "team" jsonb;
