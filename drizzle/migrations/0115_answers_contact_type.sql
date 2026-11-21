-- A CONTACT'S TYPE IN THE ANSWERS' VIEW (L30, the desk's go 10-22): answers.v_contacts gains contact_type (customers."contactType",
-- migration 0114: client, lead, tenant, broker, vendor, or a word his business adds; none when not typed), after every column
-- 0097 made, in its order. CREATE OR REPLACE VIEW keeps the view's owner cram_answers and every grant as 0097 left them; the
-- table's row policy still binds the owner, so the view shows only the business the read is scoped to.
-- DEPENDS ON 0097_answers_by_sql and 0114_contact_type: run both first. Changes the one view only; no table, no data. Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0115_answers_contact_type
CREATE OR REPLACE VIEW answers.v_contacts AS
SELECT
  c."id" AS contact_id,
  c."name" AS name,
  c."nameRaw" AS name_raw,
  c."company" AS company,
  c."email" AS email,
  c."phone" AS phone,
  c."address" AS address,
  c."city" AS town,
  c."state" AS state,
  c."postalCode" AS zip,
  c."tagList" AS tags,
  c."persona" AS persona,
  c."source" AS source,
  c."totalVisits" AS total_visits,
  c."lastVisitDate" AS last_visit_at,
  c."emailOptOutAt" IS NOT NULL AS email_opted_out,
  c."smsOptOutAt" IS NOT NULL AS sms_opted_out,
  c."sourceDocumentId" AS document_id,
  d."fileName" AS document_name,
  c."sourcePage" AS source_page,
  c."createdAt" AS created_at,
  c."contactType" AS contact_type
FROM "customers" c
LEFT JOIN "businessDocuments" d ON d."id" = c."sourceDocumentId"
WHERE c."deletedAt" IS NULL AND c."mergedIntoId" IS NULL;
