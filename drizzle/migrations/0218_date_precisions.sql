-- EVERY DATE AS EXACT AS HE SAID IT, TYPED (FIX3, the owner's rule 10-31, the desk's ruling: "every date the model can pass takes a precision,
-- and a month is always accepted; a day stays a day only when he said a day"; rule 14: a new kind of value is a new typed column). Beside
-- each date column of the registry with no precision yet, its precision: day, month, season, quarter, half, third or year (datePrecision.ts
-- DATE_PRECISIONS), the period's first day kept in the date as it already is for a listing's availability (0096), a search's move-in
-- (0172) and a task's due day (0182). Also entityAttributeValues.valueDatePrecision, for a date field of his own (set_field). None (every
-- row kept before 0218) is a day, as it was kept: no row changes meaning. Additive: nullable columns and their CHECKs only, no row changed.
-- Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0218_date_precisions
ALTER TABLE "businessDocuments" ADD COLUMN IF NOT EXISTS "reportDatePrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "businessHours" ADD COLUMN IF NOT EXISTS "closedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "businessHours" ADD COLUMN IF NOT EXISTS "closedUntilPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "businessLearnings" ADD COLUMN IF NOT EXISTS "dayPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "channelSignals" ADD COLUMN IF NOT EXISTS "dayOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "closingRecords" ADD COLUMN IF NOT EXISTS "endedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "closingStepFiles" ADD COLUMN IF NOT EXISTS "receivedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "closingSteps" ADD COLUMN IF NOT EXISTS "doneOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "closingSteps" ADD COLUMN IF NOT EXISTS "dueOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "comps" ADD COLUMN IF NOT EXISTS "dealOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "dealShowings" ADD COLUMN IF NOT EXISTS "dayPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "dealShowings" ADD COLUMN IF NOT EXISTS "recordedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "dealTerms" ADD COLUMN IF NOT EXISTS "acceptedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "agreementEndPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "agreementStartPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "availableOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "clientNeedsBySaidOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "consentedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "leaseStartsOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "offMarketOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "spaceGoneOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "deliverableRequirements" ADD COLUMN IF NOT EXISTS "moveInByPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "deliverableSurveyRows" ADD COLUMN IF NOT EXISTS "availableAsOfPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "exchangeItems" ADD COLUMN IF NOT EXISTS "backOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "exchangeItems" ADD COLUMN IF NOT EXISTS "dueOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "exchangeItems" ADD COLUMN IF NOT EXISTS "onDayPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "followUpRecords" ADD COLUMN IF NOT EXISTS "nextCheckInPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "followUpRecords" ADD COLUMN IF NOT EXISTS "referralOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "followUpRecords" ADD COLUMN IF NOT EXISTS "reviewOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "intakeItems" ADD COLUMN IF NOT EXISTS "haveOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "intakeRecords" ADD COLUMN IF NOT EXISTS "closedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leadNotes" ADD COLUMN IF NOT EXISTS "noteOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leadRecords" ADD COLUMN IF NOT EXISTS "agreementEndsOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leadRecords" ADD COLUMN IF NOT EXISTS "agreementFiledOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leadRecords" ADD COLUMN IF NOT EXISTS "agreementStartsOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leadRecords" ADD COLUMN IF NOT EXISTS "lastTouchOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leadRecords" ADD COLUMN IF NOT EXISTS "nextStepOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leadRecords" ADD COLUMN IF NOT EXISTS "openedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leadSteps" ADD COLUMN IF NOT EXISTS "stepOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leaseRecordTerms" ADD COLUMN IF NOT EXISTS "noticeByPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leaseRecordTerms" ADD COLUMN IF NOT EXISTS "onDayPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leaseRecordTerms" ADD COLUMN IF NOT EXISTS "proposedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leaseRecordTerms" ADD COLUMN IF NOT EXISTS "readOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leaseRecordTerms" ADD COLUMN IF NOT EXISTS "renewByPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leaseRecordTerms" ADD COLUMN IF NOT EXISTS "replacedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leaseRecordTerms" ADD COLUMN IF NOT EXISTS "stepFromOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leaseRecords" ADD COLUMN IF NOT EXISTS "readOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leasingProspectNotes" ADD COLUMN IF NOT EXISTS "onPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leasingProspects" ADD COLUMN IF NOT EXISTS "addedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leasingProspects" ADD COLUMN IF NOT EXISTS "lastTouchOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leasingProspects" ADD COLUMN IF NOT EXISTS "nextStepOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leasingProspects" ADD COLUMN IF NOT EXISTS "releasedNextStepOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "leasingShowings" ADD COLUMN IF NOT EXISTS "releasedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "listingHistory" ADD COLUMN IF NOT EXISTS "subleaseEndsOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "notInLatestSincePrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "offMarketOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "subleaseEndsOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "endDatePrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "microsites" ADD COLUMN IF NOT EXISTS "startDatePrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "moveInItems" ADD COLUMN IF NOT EXISTS "doneOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "moveInRecords" ADD COLUMN IF NOT EXISTS "depositReturnByPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "moveInRecords" ADD COLUMN IF NOT EXISTS "depositReturnByBeforePrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "moveInRecords" ADD COLUMN IF NOT EXISTS "fellThroughOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "moveInRecords" ADD COLUMN IF NOT EXISTS "moveInOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "moveInRecords" ADD COLUMN IF NOT EXISTS "moveOutOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "moveInRecords" ADD COLUMN IF NOT EXISTS "noticeOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "repairs" ADD COLUMN IF NOT EXISTS "costPaidOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "repairs" ADD COLUMN IF NOT EXISTS "finishByPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "repairs" ADD COLUMN IF NOT EXISTS "scheduledForPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "repairs" ADD COLUMN IF NOT EXISTS "toldScheduledForPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "repeatJobRecords" ADD COLUMN IF NOT EXISTS "nextOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "searchRankingRows" ADD COLUMN IF NOT EXISTS "goneOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "searchRankings" ADD COLUMN IF NOT EXISTS "sourceAsOfPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "searchSays" ADD COLUMN IF NOT EXISTS "moveInPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "searches" ADD COLUMN IF NOT EXISTS "moveInBySaidOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "signatureWords" ADD COLUMN IF NOT EXISTS "acceptedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "signatureWords" ADD COLUMN IF NOT EXISTS "toldOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "aboutDayPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "dueDaySaidOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "recurrenceEndsOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "balanceAsOfPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "balanceSincePrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "certifiedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "fellThroughOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "lateChargeSaidOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "leaseEndOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "leaseStartOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "moveOutOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "noticeOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "recertifyByPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancies" ADD COLUMN IF NOT EXISTS "signedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancyCharges" ADD COLUMN IF NOT EXISTS "closedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancyCharges" ADD COLUMN IF NOT EXISTS "correctedOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancyCharges" ADD COLUMN IF NOT EXISTS "dueOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancyPayments" ADD COLUMN IF NOT EXISTS "paidOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancyPromises" ADD COLUMN IF NOT EXISTS "byOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancyPromises" ADD COLUMN IF NOT EXISTS "saidOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "tenancyRenewals" ADD COLUMN IF NOT EXISTS "newEndOnPrecision" varchar(8);
--> statement-breakpoint
ALTER TABLE "entityAttributeValues" ADD COLUMN IF NOT EXISTS "valueDatePrecision" varchar(8);
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'business_documents_report_date_precision_known') THEN
    ALTER TABLE "businessDocuments" ADD CONSTRAINT "business_documents_report_date_precision_known" CHECK ("reportDatePrecision" IS NULL OR "reportDatePrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'business_hours_closed_on_precision_known') THEN
    ALTER TABLE "businessHours" ADD CONSTRAINT "business_hours_closed_on_precision_known" CHECK ("closedOnPrecision" IS NULL OR "closedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'business_hours_closed_until_precision_known') THEN
    ALTER TABLE "businessHours" ADD CONSTRAINT "business_hours_closed_until_precision_known" CHECK ("closedUntilPrecision" IS NULL OR "closedUntilPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'business_learnings_day_precision_known') THEN
    ALTER TABLE "businessLearnings" ADD CONSTRAINT "business_learnings_day_precision_known" CHECK ("dayPrecision" IS NULL OR "dayPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'channel_signals_day_on_precision_known') THEN
    ALTER TABLE "channelSignals" ADD CONSTRAINT "channel_signals_day_on_precision_known" CHECK ("dayOnPrecision" IS NULL OR "dayOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'closing_records_ended_on_precision_known') THEN
    ALTER TABLE "closingRecords" ADD CONSTRAINT "closing_records_ended_on_precision_known" CHECK ("endedOnPrecision" IS NULL OR "endedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'closing_step_files_received_on_precision_known') THEN
    ALTER TABLE "closingStepFiles" ADD CONSTRAINT "closing_step_files_received_on_precision_known" CHECK ("receivedOnPrecision" IS NULL OR "receivedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'closing_steps_done_on_precision_known') THEN
    ALTER TABLE "closingSteps" ADD CONSTRAINT "closing_steps_done_on_precision_known" CHECK ("doneOnPrecision" IS NULL OR "doneOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'closing_steps_due_on_precision_known') THEN
    ALTER TABLE "closingSteps" ADD CONSTRAINT "closing_steps_due_on_precision_known" CHECK ("dueOnPrecision" IS NULL OR "dueOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'comps_deal_on_precision_known') THEN
    ALTER TABLE "comps" ADD CONSTRAINT "comps_deal_on_precision_known" CHECK ("dealOnPrecision" IS NULL OR "dealOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deal_showings_day_precision_known') THEN
    ALTER TABLE "dealShowings" ADD CONSTRAINT "deal_showings_day_precision_known" CHECK ("dayPrecision" IS NULL OR "dayPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deal_showings_recorded_on_precision_known') THEN
    ALTER TABLE "dealShowings" ADD CONSTRAINT "deal_showings_recorded_on_precision_known" CHECK ("recordedOnPrecision" IS NULL OR "recordedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deal_terms_accepted_on_precision_known') THEN
    ALTER TABLE "dealTerms" ADD CONSTRAINT "deal_terms_accepted_on_precision_known" CHECK ("acceptedOnPrecision" IS NULL OR "acceptedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_agreement_end_precision_known') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_agreement_end_precision_known" CHECK ("agreementEndPrecision" IS NULL OR "agreementEndPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_agreement_start_precision_known') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_agreement_start_precision_known" CHECK ("agreementStartPrecision" IS NULL OR "agreementStartPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_available_on_precision_known') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_available_on_precision_known" CHECK ("availableOnPrecision" IS NULL OR "availableOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_client_needs_by_said_on_precision_known') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_client_needs_by_said_on_precision_known" CHECK ("clientNeedsBySaidOnPrecision" IS NULL OR "clientNeedsBySaidOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_consented_on_precision_known') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_consented_on_precision_known" CHECK ("consentedOnPrecision" IS NULL OR "consentedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_lease_starts_on_precision_known') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_lease_starts_on_precision_known" CHECK ("leaseStartsOnPrecision" IS NULL OR "leaseStartsOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_off_market_on_precision_known') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_off_market_on_precision_known" CHECK ("offMarketOnPrecision" IS NULL OR "offMarketOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deals_space_gone_on_precision_known') THEN
    ALTER TABLE "deals" ADD CONSTRAINT "deals_space_gone_on_precision_known" CHECK ("spaceGoneOnPrecision" IS NULL OR "spaceGoneOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deliverable_requirements_move_in_by_precision_known') THEN
    ALTER TABLE "deliverableRequirements" ADD CONSTRAINT "deliverable_requirements_move_in_by_precision_known" CHECK ("moveInByPrecision" IS NULL OR "moveInByPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'deliverable_survey_rows_available_as_of_precision_known') THEN
    ALTER TABLE "deliverableSurveyRows" ADD CONSTRAINT "deliverable_survey_rows_available_as_of_precision_known" CHECK ("availableAsOfPrecision" IS NULL OR "availableAsOfPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exchange_items_back_on_precision_known') THEN
    ALTER TABLE "exchangeItems" ADD CONSTRAINT "exchange_items_back_on_precision_known" CHECK ("backOnPrecision" IS NULL OR "backOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exchange_items_due_on_precision_known') THEN
    ALTER TABLE "exchangeItems" ADD CONSTRAINT "exchange_items_due_on_precision_known" CHECK ("dueOnPrecision" IS NULL OR "dueOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'exchange_items_on_day_precision_known') THEN
    ALTER TABLE "exchangeItems" ADD CONSTRAINT "exchange_items_on_day_precision_known" CHECK ("onDayPrecision" IS NULL OR "onDayPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'follow_up_records_next_check_in_precision_known') THEN
    ALTER TABLE "followUpRecords" ADD CONSTRAINT "follow_up_records_next_check_in_precision_known" CHECK ("nextCheckInPrecision" IS NULL OR "nextCheckInPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'follow_up_records_referral_on_precision_known') THEN
    ALTER TABLE "followUpRecords" ADD CONSTRAINT "follow_up_records_referral_on_precision_known" CHECK ("referralOnPrecision" IS NULL OR "referralOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'follow_up_records_review_on_precision_known') THEN
    ALTER TABLE "followUpRecords" ADD CONSTRAINT "follow_up_records_review_on_precision_known" CHECK ("reviewOnPrecision" IS NULL OR "reviewOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'intake_items_have_on_precision_known') THEN
    ALTER TABLE "intakeItems" ADD CONSTRAINT "intake_items_have_on_precision_known" CHECK ("haveOnPrecision" IS NULL OR "haveOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'intake_records_closed_on_precision_known') THEN
    ALTER TABLE "intakeRecords" ADD CONSTRAINT "intake_records_closed_on_precision_known" CHECK ("closedOnPrecision" IS NULL OR "closedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_notes_note_on_precision_known') THEN
    ALTER TABLE "leadNotes" ADD CONSTRAINT "lead_notes_note_on_precision_known" CHECK ("noteOnPrecision" IS NULL OR "noteOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_records_agreement_ends_on_precision_known') THEN
    ALTER TABLE "leadRecords" ADD CONSTRAINT "lead_records_agreement_ends_on_precision_known" CHECK ("agreementEndsOnPrecision" IS NULL OR "agreementEndsOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_records_agreement_filed_on_precision_known') THEN
    ALTER TABLE "leadRecords" ADD CONSTRAINT "lead_records_agreement_filed_on_precision_known" CHECK ("agreementFiledOnPrecision" IS NULL OR "agreementFiledOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_records_agreement_starts_on_precision_known') THEN
    ALTER TABLE "leadRecords" ADD CONSTRAINT "lead_records_agreement_starts_on_precision_known" CHECK ("agreementStartsOnPrecision" IS NULL OR "agreementStartsOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_records_last_touch_on_precision_known') THEN
    ALTER TABLE "leadRecords" ADD CONSTRAINT "lead_records_last_touch_on_precision_known" CHECK ("lastTouchOnPrecision" IS NULL OR "lastTouchOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_records_next_step_on_precision_known') THEN
    ALTER TABLE "leadRecords" ADD CONSTRAINT "lead_records_next_step_on_precision_known" CHECK ("nextStepOnPrecision" IS NULL OR "nextStepOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_records_opened_on_precision_known') THEN
    ALTER TABLE "leadRecords" ADD CONSTRAINT "lead_records_opened_on_precision_known" CHECK ("openedOnPrecision" IS NULL OR "openedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lead_steps_step_on_precision_known') THEN
    ALTER TABLE "leadSteps" ADD CONSTRAINT "lead_steps_step_on_precision_known" CHECK ("stepOnPrecision" IS NULL OR "stepOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lease_record_terms_notice_by_precision_known') THEN
    ALTER TABLE "leaseRecordTerms" ADD CONSTRAINT "lease_record_terms_notice_by_precision_known" CHECK ("noticeByPrecision" IS NULL OR "noticeByPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lease_record_terms_on_day_precision_known') THEN
    ALTER TABLE "leaseRecordTerms" ADD CONSTRAINT "lease_record_terms_on_day_precision_known" CHECK ("onDayPrecision" IS NULL OR "onDayPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lease_record_terms_proposed_on_precision_known') THEN
    ALTER TABLE "leaseRecordTerms" ADD CONSTRAINT "lease_record_terms_proposed_on_precision_known" CHECK ("proposedOnPrecision" IS NULL OR "proposedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lease_record_terms_read_on_precision_known') THEN
    ALTER TABLE "leaseRecordTerms" ADD CONSTRAINT "lease_record_terms_read_on_precision_known" CHECK ("readOnPrecision" IS NULL OR "readOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lease_record_terms_renew_by_precision_known') THEN
    ALTER TABLE "leaseRecordTerms" ADD CONSTRAINT "lease_record_terms_renew_by_precision_known" CHECK ("renewByPrecision" IS NULL OR "renewByPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lease_record_terms_replaced_on_precision_known') THEN
    ALTER TABLE "leaseRecordTerms" ADD CONSTRAINT "lease_record_terms_replaced_on_precision_known" CHECK ("replacedOnPrecision" IS NULL OR "replacedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lease_record_terms_step_from_on_precision_known') THEN
    ALTER TABLE "leaseRecordTerms" ADD CONSTRAINT "lease_record_terms_step_from_on_precision_known" CHECK ("stepFromOnPrecision" IS NULL OR "stepFromOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lease_records_read_on_precision_known') THEN
    ALTER TABLE "leaseRecords" ADD CONSTRAINT "lease_records_read_on_precision_known" CHECK ("readOnPrecision" IS NULL OR "readOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leasing_prospect_notes_on_precision_known') THEN
    ALTER TABLE "leasingProspectNotes" ADD CONSTRAINT "leasing_prospect_notes_on_precision_known" CHECK ("onPrecision" IS NULL OR "onPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leasing_prospects_added_on_precision_known') THEN
    ALTER TABLE "leasingProspects" ADD CONSTRAINT "leasing_prospects_added_on_precision_known" CHECK ("addedOnPrecision" IS NULL OR "addedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leasing_prospects_last_touch_on_precision_known') THEN
    ALTER TABLE "leasingProspects" ADD CONSTRAINT "leasing_prospects_last_touch_on_precision_known" CHECK ("lastTouchOnPrecision" IS NULL OR "lastTouchOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leasing_prospects_next_step_on_precision_known') THEN
    ALTER TABLE "leasingProspects" ADD CONSTRAINT "leasing_prospects_next_step_on_precision_known" CHECK ("nextStepOnPrecision" IS NULL OR "nextStepOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leasing_prospects_released_next_step_on_precision_known') THEN
    ALTER TABLE "leasingProspects" ADD CONSTRAINT "leasing_prospects_released_next_step_on_precision_known" CHECK ("releasedNextStepOnPrecision" IS NULL OR "releasedNextStepOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leasing_showings_released_on_precision_known') THEN
    ALTER TABLE "leasingShowings" ADD CONSTRAINT "leasing_showings_released_on_precision_known" CHECK ("releasedOnPrecision" IS NULL OR "releasedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listing_history_sublease_ends_on_precision_known') THEN
    ALTER TABLE "listingHistory" ADD CONSTRAINT "listing_history_sublease_ends_on_precision_known" CHECK ("subleaseEndsOnPrecision" IS NULL OR "subleaseEndsOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_not_in_latest_since_precision_known') THEN
    ALTER TABLE "listings" ADD CONSTRAINT "listings_not_in_latest_since_precision_known" CHECK ("notInLatestSincePrecision" IS NULL OR "notInLatestSincePrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_off_market_on_precision_known') THEN
    ALTER TABLE "listings" ADD CONSTRAINT "listings_off_market_on_precision_known" CHECK ("offMarketOnPrecision" IS NULL OR "offMarketOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_sublease_ends_on_precision_known') THEN
    ALTER TABLE "listings" ADD CONSTRAINT "listings_sublease_ends_on_precision_known" CHECK ("subleaseEndsOnPrecision" IS NULL OR "subleaseEndsOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'microsites_end_date_precision_known') THEN
    ALTER TABLE "microsites" ADD CONSTRAINT "microsites_end_date_precision_known" CHECK ("endDatePrecision" IS NULL OR "endDatePrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'microsites_start_date_precision_known') THEN
    ALTER TABLE "microsites" ADD CONSTRAINT "microsites_start_date_precision_known" CHECK ("startDatePrecision" IS NULL OR "startDatePrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'move_in_items_done_on_precision_known') THEN
    ALTER TABLE "moveInItems" ADD CONSTRAINT "move_in_items_done_on_precision_known" CHECK ("doneOnPrecision" IS NULL OR "doneOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'move_in_records_deposit_return_by_precision_known') THEN
    ALTER TABLE "moveInRecords" ADD CONSTRAINT "move_in_records_deposit_return_by_precision_known" CHECK ("depositReturnByPrecision" IS NULL OR "depositReturnByPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'move_in_records_deposit_return_by_before_precision_known') THEN
    ALTER TABLE "moveInRecords" ADD CONSTRAINT "move_in_records_deposit_return_by_before_precision_known" CHECK ("depositReturnByBeforePrecision" IS NULL OR "depositReturnByBeforePrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'move_in_records_fell_through_on_precision_known') THEN
    ALTER TABLE "moveInRecords" ADD CONSTRAINT "move_in_records_fell_through_on_precision_known" CHECK ("fellThroughOnPrecision" IS NULL OR "fellThroughOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'move_in_records_move_in_on_precision_known') THEN
    ALTER TABLE "moveInRecords" ADD CONSTRAINT "move_in_records_move_in_on_precision_known" CHECK ("moveInOnPrecision" IS NULL OR "moveInOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'move_in_records_move_out_on_precision_known') THEN
    ALTER TABLE "moveInRecords" ADD CONSTRAINT "move_in_records_move_out_on_precision_known" CHECK ("moveOutOnPrecision" IS NULL OR "moveOutOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'move_in_records_notice_on_precision_known') THEN
    ALTER TABLE "moveInRecords" ADD CONSTRAINT "move_in_records_notice_on_precision_known" CHECK ("noticeOnPrecision" IS NULL OR "noticeOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'repairs_cost_paid_on_precision_known') THEN
    ALTER TABLE "repairs" ADD CONSTRAINT "repairs_cost_paid_on_precision_known" CHECK ("costPaidOnPrecision" IS NULL OR "costPaidOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'repairs_finish_by_precision_known') THEN
    ALTER TABLE "repairs" ADD CONSTRAINT "repairs_finish_by_precision_known" CHECK ("finishByPrecision" IS NULL OR "finishByPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'repairs_scheduled_for_precision_known') THEN
    ALTER TABLE "repairs" ADD CONSTRAINT "repairs_scheduled_for_precision_known" CHECK ("scheduledForPrecision" IS NULL OR "scheduledForPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'repairs_told_scheduled_for_precision_known') THEN
    ALTER TABLE "repairs" ADD CONSTRAINT "repairs_told_scheduled_for_precision_known" CHECK ("toldScheduledForPrecision" IS NULL OR "toldScheduledForPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'repeat_job_records_next_on_precision_known') THEN
    ALTER TABLE "repeatJobRecords" ADD CONSTRAINT "repeat_job_records_next_on_precision_known" CHECK ("nextOnPrecision" IS NULL OR "nextOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'search_ranking_rows_gone_on_precision_known') THEN
    ALTER TABLE "searchRankingRows" ADD CONSTRAINT "search_ranking_rows_gone_on_precision_known" CHECK ("goneOnPrecision" IS NULL OR "goneOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'search_rankings_source_as_of_precision_known') THEN
    ALTER TABLE "searchRankings" ADD CONSTRAINT "search_rankings_source_as_of_precision_known" CHECK ("sourceAsOfPrecision" IS NULL OR "sourceAsOfPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'search_says_move_in_precision_known') THEN
    ALTER TABLE "searchSays" ADD CONSTRAINT "search_says_move_in_precision_known" CHECK ("moveInPrecision" IS NULL OR "moveInPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'searches_move_in_by_said_on_precision_known') THEN
    ALTER TABLE "searches" ADD CONSTRAINT "searches_move_in_by_said_on_precision_known" CHECK ("moveInBySaidOnPrecision" IS NULL OR "moveInBySaidOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'signature_words_accepted_on_precision_known') THEN
    ALTER TABLE "signatureWords" ADD CONSTRAINT "signature_words_accepted_on_precision_known" CHECK ("acceptedOnPrecision" IS NULL OR "acceptedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'signature_words_told_on_precision_known') THEN
    ALTER TABLE "signatureWords" ADD CONSTRAINT "signature_words_told_on_precision_known" CHECK ("toldOnPrecision" IS NULL OR "toldOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_about_day_precision_known') THEN
    ALTER TABLE "tasks" ADD CONSTRAINT "tasks_about_day_precision_known" CHECK ("aboutDayPrecision" IS NULL OR "aboutDayPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_due_day_said_on_precision_known') THEN
    ALTER TABLE "tasks" ADD CONSTRAINT "tasks_due_day_said_on_precision_known" CHECK ("dueDaySaidOnPrecision" IS NULL OR "dueDaySaidOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_recurrence_ends_on_precision_known') THEN
    ALTER TABLE "tasks" ADD CONSTRAINT "tasks_recurrence_ends_on_precision_known" CHECK ("recurrenceEndsOnPrecision" IS NULL OR "recurrenceEndsOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancies_balance_as_of_precision_known') THEN
    ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_balance_as_of_precision_known" CHECK ("balanceAsOfPrecision" IS NULL OR "balanceAsOfPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancies_balance_since_precision_known') THEN
    ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_balance_since_precision_known" CHECK ("balanceSincePrecision" IS NULL OR "balanceSincePrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancies_certified_on_precision_known') THEN
    ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_certified_on_precision_known" CHECK ("certifiedOnPrecision" IS NULL OR "certifiedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancies_fell_through_on_precision_known') THEN
    ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_fell_through_on_precision_known" CHECK ("fellThroughOnPrecision" IS NULL OR "fellThroughOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancies_late_charge_said_on_precision_known') THEN
    ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_late_charge_said_on_precision_known" CHECK ("lateChargeSaidOnPrecision" IS NULL OR "lateChargeSaidOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancies_lease_end_on_precision_known') THEN
    ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_lease_end_on_precision_known" CHECK ("leaseEndOnPrecision" IS NULL OR "leaseEndOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancies_lease_start_on_precision_known') THEN
    ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_lease_start_on_precision_known" CHECK ("leaseStartOnPrecision" IS NULL OR "leaseStartOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancies_move_out_on_precision_known') THEN
    ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_move_out_on_precision_known" CHECK ("moveOutOnPrecision" IS NULL OR "moveOutOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancies_notice_on_precision_known') THEN
    ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_notice_on_precision_known" CHECK ("noticeOnPrecision" IS NULL OR "noticeOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancies_recertify_by_precision_known') THEN
    ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_recertify_by_precision_known" CHECK ("recertifyByPrecision" IS NULL OR "recertifyByPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancies_signed_on_precision_known') THEN
    ALTER TABLE "tenancies" ADD CONSTRAINT "tenancies_signed_on_precision_known" CHECK ("signedOnPrecision" IS NULL OR "signedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancy_charges_closed_on_precision_known') THEN
    ALTER TABLE "tenancyCharges" ADD CONSTRAINT "tenancy_charges_closed_on_precision_known" CHECK ("closedOnPrecision" IS NULL OR "closedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancy_charges_corrected_on_precision_known') THEN
    ALTER TABLE "tenancyCharges" ADD CONSTRAINT "tenancy_charges_corrected_on_precision_known" CHECK ("correctedOnPrecision" IS NULL OR "correctedOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancy_charges_due_on_precision_known') THEN
    ALTER TABLE "tenancyCharges" ADD CONSTRAINT "tenancy_charges_due_on_precision_known" CHECK ("dueOnPrecision" IS NULL OR "dueOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancy_payments_paid_on_precision_known') THEN
    ALTER TABLE "tenancyPayments" ADD CONSTRAINT "tenancy_payments_paid_on_precision_known" CHECK ("paidOnPrecision" IS NULL OR "paidOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancy_promises_by_on_precision_known') THEN
    ALTER TABLE "tenancyPromises" ADD CONSTRAINT "tenancy_promises_by_on_precision_known" CHECK ("byOnPrecision" IS NULL OR "byOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancy_promises_said_on_precision_known') THEN
    ALTER TABLE "tenancyPromises" ADD CONSTRAINT "tenancy_promises_said_on_precision_known" CHECK ("saidOnPrecision" IS NULL OR "saidOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenancy_renewals_new_end_on_precision_known') THEN
    ALTER TABLE "tenancyRenewals" ADD CONSTRAINT "tenancy_renewals_new_end_on_precision_known" CHECK ("newEndOnPrecision" IS NULL OR "newEndOnPrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'entity_attribute_values_value_date_precision_known') THEN
    ALTER TABLE "entityAttributeValues" ADD CONSTRAINT "entity_attribute_values_value_date_precision_known" CHECK ("valueDatePrecision" IS NULL OR "valueDatePrecision" IN ('day', 'month', 'season', 'quarter', 'half', 'third', 'year'));
  END IF;
END $$;
