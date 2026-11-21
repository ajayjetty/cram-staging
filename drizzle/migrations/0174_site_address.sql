-- HIS SITE'S READABLE ADDRESS (the owner, 10-25: "the /p/<account id>/ URLs are replaced with readable ones").
--   businesses."siteSlug": the words of his site's address (/<siteSlug>/), made from the business name: lower case letters and digits,
--     the rest one hyphen, unique across accounts (a second one with the same name gets -2, -3, ...); his to change in Settings.
--   businesses."sitePriorSlugs": the addresses it had before, each redirected to the current one.
-- Old /p/<id>/ addresses answer a redirect to the new one only while that page is public (sitePublic.ts); otherwise 404.
-- The backfill gives every account its address now from its name as on file; nothing else changes. A name that makes no words, or
-- one the app uses itself, gets "business" with its number in turn (no account id is used).
-- DEPENDS ON nothing new. Additive: two columns, one unique index, a backfill of the first. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0174_site_address
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "siteSlug" varchar(80);
--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "sitePriorSlugs" text[];
--> statement-breakpoint
-- The app's own first path words (sitePublic.ts RESERVED_SLUGS, the one list; copied here as it stands on 10-25).
WITH made AS (
  SELECT id, CASE WHEN w = '' OR w IN ('404', 'about', 'activity', 'admin', 'agent-inbox', 'api', 'app', 'appointments', 'assets', 'assistant', 'assistant-old', 'audit', 'blog', 'co-marketing', 'cockpit', 'contacts', 'd', 'dashboard', 'deals', 'deals-old', 'deliverables', 'design', 'design-studio', 'embed', 'garage', 'geo-seo', 'help', 'home', 'inspection', 'invite', 'j', 'join', 'library', 'library-old', 'live', 'login', 'logout', 'loyalty', 'manus-storage', 'marketer', 'mcp', 'microsites', 'o', 'offers', 'onboarding', 'opportunities', 'p', 'paid-ads', 'pricing', 'print', 'privacy', 'public', 'receptionist', 'reputation', 'resources', 'review', 'review-requests', 'reviews', 's', 'settings', 'settings-old', 'signin', 'signup', 'social-calendar', 'social-media', 'space', 'spaces', 'src', 'staff', 'static', 'super-admin', 'support', 'support-ops', 'task-queue', 'team', 'terms', 'u', 'web-assistant', 'www') THEN 'business' ELSE w END AS w
  FROM (SELECT id, left(trim(both '-' from regexp_replace(lower(coalesce(name, '')), '[^a-z0-9]+', '-', 'g')), 70) AS w
        FROM "businesses" WHERE "siteSlug" IS NULL) x
), numbered AS (
  SELECT id, w, row_number() OVER (PARTITION BY w ORDER BY id) AS n,
    (SELECT count(*) FROM "businesses" t WHERE t."siteSlug" = m.w OR t."siteSlug" LIKE m.w || '-%') AS had
  FROM made m
)
UPDATE "businesses" b SET "siteSlug" = CASE WHEN n.n = 1 AND n.had = 0 AND n.w <> 'business' THEN n.w ELSE n.w || '-' || (n.n + n.had)::text END
FROM numbered n WHERE n.id = b.id;
--> statement-breakpoint
-- A name that was itself "acme-2" beside a second "Acme": the later one gets four letters of its own instead (never its id).
UPDATE "businesses" b SET "siteSlug" = left(b."siteSlug", 74) || '-' || substr(md5('site:' || b.id::text), 1, 4)
FROM (SELECT id, row_number() OVER (PARTITION BY "siteSlug" ORDER BY id) AS k FROM "businesses" WHERE "siteSlug" IS NOT NULL) d
WHERE d.id = b.id AND d.k > 1;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "businesses_siteSlug_uq" ON "businesses" ("siteSlug") WHERE "siteSlug" IS NOT NULL;
