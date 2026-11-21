-- WHO IS THE MAIN ONE IN A ROLE IS HIS TO SAY (BUILD-1031 rule 4, the desk's ruling 10-30 on the owner's text: empty is unknown, never
-- counted as met). A person put on a deal from the deal screen was always made the main one, and code made the first holder of a role the
-- main one; neither was said. From now a party's isPrimary is true or false as he said it, and null when it is not set ("primary not
-- set"). Additive: the column takes null and has no default. Every stored row stays exactly as it is (rule 18): nothing is filled or
-- changed. The deals with a role that has no main one are listed for the owner by scripts/repair-1031-primary.ts.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0203_party_primary_unknown
ALTER TABLE "dealParties" ALTER COLUMN "isPrimary" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "dealParties" ALTER COLUMN "isPrimary" DROP NOT NULL;
