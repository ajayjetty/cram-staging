-- EVERY FIELD OF A KIND ON ITS ANSWERS VIEW (build-1031 Rule 1B, the owner's brief 10-30: one complete read per kind, views generated
-- from the registry). WRITTEN BY scripts/gen-kind-views.ts from the contracts; not edited by hand. Each view whose rows are one kind
-- keeps its hand-written columns, by the same names and in the same order (moved, whole, to schema answers_hand, which query_sql
-- cannot read), and adds each field of its kind's contract that SQL does not read, by the field's own column (the door counts on
-- v_suites among them). Additive: no column renamed or dropped, no table changed, no row touched. Safe to run twice. Run BEFORE the code.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0222_kind_views_contig_of
CREATE SCHEMA IF NOT EXISTS answers_hand;
--> statement-breakpoint
GRANT USAGE, CREATE ON SCHEMA answers_hand TO cram_answers;
--> statement-breakpoint
DO $$ BEGIN IF to_regclass('answers_hand.v_contacts') IS NULL THEN ALTER VIEW answers.v_contacts SET SCHEMA answers_hand; END IF; END $$;
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_contacts AS
SELECT h.*, r."phoneE164" AS phone_e164, r."keptApartFrom" AS kept_apart_from, r."mayBeSameAs" AS may_be_same_as, r."sameAskedAt" AS same_asked_at, r."namesPrinted" AS names_printed, r."inboxAskedAt" AS inbox_asked_at, r."sharedInbox" AS shared_inbox, r."otherPhones" AS other_phones, r."kind" AS kind, r."membershipEndsAt" AS membership_ends_at, r."optInSms" AS opt_in_sms, r."optInEmail" AS opt_in_email, r."referralCode" AS referral_code, r."notes" AS notes, r."pipeline" AS pipeline, r."parserVersion" AS parser_version, r."pipelineJobId" AS pipeline_job_id
FROM answers_hand.v_contacts h LEFT JOIN "customers" r ON r."id" = h.contact_id;
--> statement-breakpoint
ALTER VIEW answers.v_contacts OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_contacts TO cram_reader;
--> statement-breakpoint
REVOKE ALL ON answers_hand.v_contacts FROM cram_reader;
--> statement-breakpoint
DO $$ BEGIN IF to_regclass('answers_hand.v_suites') IS NULL THEN ALTER VIEW answers.v_suites SET SCHEMA answers_hand; END IF; END $$;
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_suites AS
SELECT h.*, r."streetKey" AS street_key, r."gradeDoors" AS grade_doors, r."gradeDoorCount" AS grade_door_count, r."timeOnMarket" AS time_on_market, r."opexMonth" AS opex_month, r."salePrice" AS sale_price, r."divisible" AS divisible, r."rentUnit" AS rent_unit, r."meantYes" AS meant_yes, r."meantNo" AS meant_no, r."maxContigSf" AS max_contig_sf, r."townSource" AS town_source, r."reader" AS reader, r."pipeline" AS pipeline, r."parserVersion" AS parser_version, r."pipelineJobId" AS pipeline_job_id, r."reportPage" AS report_page, r."reportListing" AS report_listing, r."reportPlace" AS report_place, r."lat" AS lat, r."lon" AS lon, r."geo" AS geo, r."inFiles" AS in_files, r."files" AS files, r."notInFileAt" AS not_in_file_at, r."notInLatestDocId" AS not_in_latest_doc_id, r."notInLatestSince" AS not_in_latest_since, r."sameAsAt" AS same_as_at, r."sourceAsOf" AS source_as_of, r."offMarketOn" AS off_market_on, r."offMarketCheckId" AS off_market_check_id, r."sourcesDifferDocId" AS sources_differ_doc_id, r."sameDayDiffer" AS same_day_differ, r."sameDayDifferDocId" AS same_day_differ_doc_id, r."leaseKind" AS lease_kind, r."subleaseEndsOn" AS sublease_ends_on, r."gradeDoorsSource" AS grade_doors_source, r."gradeDoorsVia" AS grade_doors_via, r."gradeDoorCountSource" AS grade_door_count_source, r."gradeDoorCountVia" AS grade_door_count_via, r."dockDoorsSource" AS dock_doors_source, r."dockDoorsVia" AS dock_doors_via, r."clearHeightFtSource" AS clear_height_ft_source, r."clearHeightFtVia" AS clear_height_ft_via, r."powerAmpsSource" AS power_amps_source, r."powerAmpsVia" AS power_amps_via, r."subleaseEndsOnPrecision" AS sublease_ends_on_precision, r."notInLatestSincePrecision" AS not_in_latest_since_precision, r."offMarketOnPrecision" AS off_market_on_precision, r."maxContigSfOf" AS max_contig_sf_of
FROM answers_hand.v_suites h LEFT JOIN "listings" r ON r."id" = h.suite_id;
--> statement-breakpoint
ALTER VIEW answers.v_suites OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_suites TO cram_reader;
--> statement-breakpoint
REVOKE ALL ON answers_hand.v_suites FROM cram_reader;
--> statement-breakpoint
DO $$ BEGIN IF to_regclass('answers_hand.v_properties') IS NULL THEN ALTER VIEW answers.v_properties SET SCHEMA answers_hand; END IF; END $$;
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_properties AS
SELECT h.*, r."apn" AS apn, r."ownerContactId" AS owner_contact_id, r."notes" AS notes, r."sourceAsOf" AS source_as_of, r."pipeline" AS pipeline, r."parserVersion" AS parser_version, r."pipelineJobId" AS pipeline_job_id, r."streetKey" AS street_key, r."addressKey" AS address_key, r."externalRef" AS external_ref, r."importedFromDocumentId" AS imported_from_document_id
FROM answers_hand.v_properties h LEFT JOIN "properties" r ON r."id" = h.property_id;
--> statement-breakpoint
ALTER VIEW answers.v_properties OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_properties TO cram_reader;
--> statement-breakpoint
REVOKE ALL ON answers_hand.v_properties FROM cram_reader;
--> statement-breakpoint
DO $$ BEGIN IF to_regclass('answers_hand.v_tenancies') IS NULL THEN ALTER VIEW answers.v_tenancies SET SCHEMA answers_hand; END IF; END $$;
--> statement-breakpoint
CREATE OR REPLACE VIEW answers.v_tenancies AS
SELECT h.*, r."rentRateValue" AS rent_rate_value, r."rentRateUnit" AS rent_rate_unit, r."rentRateBasis" AS rent_rate_basis, r."source" AS source, r."balanceSince" AS balance_since, r."lateChargePercent" AS late_charge_percent, r."lateChargeAfterDay" AS late_charge_after_day, r."lateChargeOnNnn" AS late_charge_on_nnn, r."lateChargeSaidOn" AS late_charge_said_on, r."bed" AS bed, r."guarantorName" AS guarantor_name, r."guarantorContact" AS guarantor_contact, r."certifiedOn" AS certified_on, r."recertifyBy" AS recertify_by, r."noticeGiven" AS notice_given, r."noticeOn" AS notice_on, r."moveOutOn" AS move_out_on, r."moveOutTurnTaskId" AS move_out_turn_task_id, r."noticeFrom" AS notice_from, r."signedDealId" AS signed_deal_id, r."signedOn" AS signed_on, r."fellThroughOn" AS fell_through_on, r."leaseDocumentId" AS lease_document_id, r."externalRef" AS external_ref, r."importedFromDocumentId" AS imported_from_document_id, r."notes" AS notes, r."leaseStartOnPrecision" AS lease_start_on_precision, r."leaseEndOnPrecision" AS lease_end_on_precision, r."balanceAsOfPrecision" AS balance_as_of_precision, r."balanceSincePrecision" AS balance_since_precision, r."lateChargeSaidOnPrecision" AS late_charge_said_on_precision, r."certifiedOnPrecision" AS certified_on_precision, r."recertifyByPrecision" AS recertify_by_precision, r."noticeOnPrecision" AS notice_on_precision, r."moveOutOnPrecision" AS move_out_on_precision, r."signedOnPrecision" AS signed_on_precision, r."fellThroughOnPrecision" AS fell_through_on_precision
FROM answers_hand.v_tenancies h LEFT JOIN "tenancies" r ON r."id" = h.tenancy_id;
--> statement-breakpoint
ALTER VIEW answers.v_tenancies OWNER TO cram_answers;
--> statement-breakpoint
GRANT SELECT ON answers.v_tenancies TO cram_reader;
--> statement-breakpoint
REVOKE ALL ON answers_hand.v_tenancies FROM cram_reader;
