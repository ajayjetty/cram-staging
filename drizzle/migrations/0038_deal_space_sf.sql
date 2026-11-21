-- The size of the space a deal is on, as its own number (the owner, 10-16: Suite A's 2,400 SF was kept as a line of
-- text in the deal's notes and the flyer printed the building's 6,000 from a note). The owner runs it on live.
--
-- One new column, nullable. Nothing is removed: the old "Suite size: N SF" lines stay in the notes as they are (rule 5);
-- their number is copied into the column once. Safe to run again.
ALTER TABLE "deals" ADD COLUMN IF NOT EXISTS "spaceSf" integer;
--> statement-breakpoint
-- parse-only: our own written marker ("Suite size: 2,400 SF"), the last one on the deal, read once to copy it.
UPDATE "deals" SET "spaceSf" = (
  SELECT replace((regexp_match(line, '^Suite size: ([0-9][0-9,]*) SF'))[1], ',', '')::integer
  FROM unnest(string_to_array("notes", chr(10))) WITH ORDINALITY AS l(line, n)
  WHERE line ~ '^Suite size: [0-9][0-9,]* SF'
  ORDER BY n DESC LIMIT 1
)
WHERE "spaceSf" IS NULL AND "notes" ~ '(^|\n)Suite size: [0-9]';
