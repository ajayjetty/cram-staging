-- THE ASKING'S NUMBER AND UNIT FROM ITS OWN TYPED ROUND (the owner's 10-16 test of -37: deal 377 showed "$2.10 a foot NNN"
-- as words while askingValue and askingUnit were empty). Each listing's asking round ("The listing's asking.") already
-- holds the figure typed in dealTerms.figures ({ value, unit }). This copies that typed value into the deal's columns.
-- No text is read. Fills only empty columns; safe to run twice. The basis (NNN, gross...) is not typed anywhere old,
-- so it stays empty and the app asks for it. Nothing is deleted. The owner runs it.
UPDATE "deals" d SET
  "askingValue" = r.v,
  "askingUnit" = r.u
FROM (
  SELECT DISTINCT ON (t."dealId") t."dealId",
    (COALESCE(t.figures->'baseRate', t.figures->'purchasePrice')->>'value')::numeric AS v,
    CASE COALESCE(t.figures->'baseRate', t.figures->'purchasePrice')->>'unit'
      WHEN 'usd_per_sf_month' THEN 'per_sf_month'
      WHEN 'usd_per_sf_year' THEN 'per_sf_year'
      WHEN 'usd_per_month' THEN 'per_month'
      WHEN 'usd' THEN 'total'
    END AS u
  FROM "dealTerms" t
  WHERE t.note = 'The listing''s asking.'
    AND COALESCE(t.figures->'baseRate', t.figures->'purchasePrice') ? 'value'
  ORDER BY t."dealId", t.id DESC
) r
WHERE d.id = r."dealId" AND d."askingValue" IS NULL AND r.u IS NOT NULL;
