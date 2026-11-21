-- NO VALUE OF A DOCUMENT'S OLD JSON WITHOUT A TYPED HOME (step 6, 10-19; the owner's rule 14). Run after 0061-0067.
-- Run with: npx tsx scripts/db-migrate.ts --only 0068_document_inputs_leftovers
--
-- 0061-0067 each list the values of the keys they type that did not land. This one lists every key of "deliverables"."inputs"
-- that none of them types (a key the product no longer knows, or one on a kind it does not belong to), and stops the release
-- (nothing applied) unless there are none. It changes nothing.
-- NOTICE ONLY, said: a market snapshot's "filters" (the listing filters Claude passed when it was made) is read by nothing and
-- has no typed home; it is listed as a notice and kept in the old JSON as it is, for the owner's call.
DO $$
DECLARE
  r record;
  n integer := 0;
  kept integer := 0;
BEGIN
  FOR r IN
    SELECT d.id, d."kind", k.key, k.value FROM "deliverables" d, jsonb_each(CASE WHEN jsonb_typeof(d."inputs") = 'object' THEN d."inputs" ELSE '{}'::jsonb END) k
    WHERE (k.value IS NOT NULL AND k.value NOT IN ('null'::jsonb, '""'::jsonb, '[]'::jsonb, '{}'::jsonb)) AND k.key NOT IN ('fileKey', 'fileName', 'dealId', 'propertyId', 'searchId', 'tenancyId', 'templateId', 'fromFileId', 'clientName', 'client', 'withdrawnFrom', 'withdrawnAt', 'replacedOn', 'supersededBy', 'supersededFrom', 'supersededAt', 'heldUntilShared', 'sharedAt', 'sharedBy', 'offMarket', 'links', 'dealIds', 'templateIds', 'listings', 'replacedBy', 'ndaAcknowledgments', 'blanks', 'onForm', 'addressedTo', 'leaseDated', 'packet', 'packetKind', 'documents', 'earlierFiles', 'fields', 'requirement')
      AND NOT (CASE d."kind"
        WHEN 'offering_memorandum' THEN k.key IN ('propertyName', 'address', 'askingPrice', 'buildingSf', 'landSf', 'occupancyPct', 'grossScheduledIncome', 'expenseRecoveries', 'operatingExpenses', 'notes', 'tenants', 'capitalImprovements', 'photoAssetIds')
        WHEN 'bov' THEN k.key IN ('propertyName', 'address', 'ownerName', 'propertyType', 'buildingSf', 'landSf', 'yearBuilt', 'occupancyPct', 'tenantCount', 'grossScheduledIncome', 'expenseRecoveries', 'otherIncome', 'operatingExpenses', 'capRates', 'noiBasis', 'effectiveDate', 'recommendedListPrice', 'listPriceRationale', 'notes', 'assumptions', 'comps')
        WHEN 'flyer' THEN k.key IN ('propertyName', 'address', 'purpose', 'askingPrice', 'availableSf', 'propertyType', 'features', 'leaveOff', 'contactName', 'contactPhone', 'contactEmail', 'licenseNumber', 'notes', 'highlights', 'photoAssetIds')
        WHEN 'property_report' THEN k.key IN ('propertyName', 'address', 'periodLabel', 'landlordName', 'managerName', 'managementFeePct', 'managementFeeFlat', 'openingBalance', 'notes', 'units', 'otherIncome', 'expenses', 'repairs', 'maintenance')
        WHEN 'availability_survey' THEN k.key IN ('presentedBy', 'criteria', 'source', 'basis', 'properties', 'title')
        WHEN 'client_page' THEN k.key IN ('source', 'fromSurvey')
        WHEN 'om_critique' THEN k.key IN ('sourceFile', 'claims')
        WHEN 'om_comparison' THEN k.key IN ('aSource', 'bSource')
        WHEN 'listing_report' THEN k.key IN ('listingKey', 'from', 'to')
        WHEN 'nnn_statement' THEN k.key IN ('key', 'property', 'period', 'audience')
        WHEN 'market_snapshot' THEN k.key IN ('scope')
        WHEN 'listing_package' THEN k.key IN ('draftLabel')
        ELSE false END)
    ORDER BY d.id, k.key
  LOOP
    IF r."kind" = 'market_snapshot' AND r.key = 'filters' THEN
      RAISE NOTICE 'kept in the old JSON, read by nothing (the owner''s call): deliverables #% filters = %', r.id, left(r.value::text, 400);
      kept := kept + 1;
    ELSE
      RAISE NOTICE 'leftover deliverables #% (%): % = %', r.id, r."kind", r.key, left(r.value::text, 400);
      n := n + 1;
    END IF;
  END LOOP;
  RAISE NOTICE '0068_document_inputs_leftovers: % leftover, % snapshot filters kept as they are', n, kept;
  IF n > 0 THEN
    RAISE EXCEPTION '0068_document_inputs_leftovers: % value(s) have no typed home (listed above); nothing was applied', n;
  END IF;
END $$;
