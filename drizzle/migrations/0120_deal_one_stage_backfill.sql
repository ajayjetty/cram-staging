-- A DEAL'S ONE STAGE, STEP 2 OF 2 (L29, the owner's design 10-22; shared/dealStage.ts): one stored stage per deal on its kind's one list,
--   tenant rep:                         prospect, touring, offer, negotiating, terms_agreed, closing, won, lost
--   a listing and the companies' deals: prospect, marketing, offer, negotiating, terms_agreed, closing, won, lost
--   purchase (buyer rep):               prospect, offer_drafted, negotiating, under_contract, closing, won, lost
--   management:                         prospect, active, ended
-- the outcome only won or lost, and an archived deal its own mark.
--   1. deals."stageBefore0119": the stage as stored before this step, kept once, as history (never read for the stage).
--   2. deals."archivedAt": the archived mark. A deal archived before (outcome "withdrawn") is marked at its closing day, else its
--      last change; its outcome is left as it is (read as archived, never written again).
--   3. Each deal's stage from its own history, only on a deal still at the stage it had before this step:
--      management: ended when lost, active when it was closed, engaged or active, else prospect;
--      lost when its stage or outcome is lost; won when it was closed; closing when a closing of it is open;
--      terms agreed when a round of it is accepted (a purchase: under contract); a purchase under contract stays so, any other
--      deal under contract is closing; negotiating when a round is on the table (sent, countered, or theirs); our own offer
--      drafted and not sent: offer (a purchase: offer drafted); then its stage as it was (touring a tenant's, marketing a
--      listing's; engaged: a listing's marketing, else prospect); prospect otherwise.
--      A round withdrawn, and a listing's asking kept as a round (its note begins "The listing's asking"), count as none.
-- DEPENDS ON 0119_deal_one_stage (stageBefore0119). Sets the stage from the deal's own rows; no row deleted, nothing dropped. Safe to run twice.
-- Run AFTER the code that reads these stages is live (it reads both the old words and these).
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0120_deal_one_stage_backfill
WITH r AS (
  SELECT d."id",
    coalesce(bool_or(t."status" = 'accepted'), false) AS agreed,
    coalesce(bool_or(t."status" IN ('sent', 'countered') OR (t."authoredBy" = 'them' AND t."status" NOT IN ('superseded', 'declined'))), false) AS on_table,
    coalesce(bool_or(t."authoredBy" <> 'them' AND t."status" = 'draft'), false) AS our_draft
  FROM "deals" d
  LEFT JOIN "dealTerms" t ON t."dealId" = d."id" AND t."businessId" = d."businessId" AND t."status" <> 'withdrawn'
    AND coalesce(t."note", '') NOT LIKE 'The listing''s asking%'
  GROUP BY d."id"
), open_closing AS (
  SELECT DISTINCT "dealId", "businessId" FROM "closingRecords" WHERE "endedOn" IS NULL
)
UPDATE "deals" d SET "stage" = CASE
  WHEN d."kind" = 'management' THEN CASE WHEN d."stage" = 'lost' OR d."outcome" = 'lost' THEN 'ended' WHEN d."stage" IN ('closed', 'engaged', 'active') THEN 'active' ELSE 'prospect' END
  WHEN d."stage" = 'lost' OR d."outcome" = 'lost' THEN 'lost'
  WHEN d."stage" = 'closed' THEN 'won'
  WHEN EXISTS (SELECT 1 FROM open_closing c WHERE c."dealId" = d."id" AND c."businessId" = d."businessId") THEN 'closing'
  WHEN r.agreed THEN CASE WHEN d."kind" = 'buyer_rep' THEN 'under_contract' ELSE 'terms_agreed' END
  WHEN d."stage" = 'under_contract' THEN CASE WHEN d."kind" = 'buyer_rep' THEN 'under_contract' ELSE 'closing' END
  WHEN r.on_table THEN 'negotiating'
  WHEN r.our_draft THEN CASE WHEN d."kind" = 'buyer_rep' THEN 'offer_drafted' ELSE 'offer' END
  WHEN d."stage" = 'negotiating' THEN 'negotiating'
  WHEN d."stage" = 'touring' THEN CASE WHEN d."kind" = 'tenant_rep' THEN 'touring' WHEN d."kind" IN ('listing_lease', 'listing_sale') THEN 'marketing' ELSE 'prospect' END
  WHEN d."stage" IN ('marketing', 'engaged') THEN CASE WHEN d."kind" IN ('listing_lease', 'listing_sale') THEN 'marketing' ELSE 'prospect' END
  ELSE 'prospect' END
FROM r WHERE r."id" = d."id" AND d."stage" = d."stageBefore0119";
