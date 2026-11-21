-- A CONTACT IS A COMPANY OR A PERSON, TYPED (BUILD-1031 W1 and rule 1C; the realtor's test 10-29: a company named as the client was saved as
-- its representative, the person, so the search belonged to the wrong contact). One typed column on the contact: "company" or "person", set
-- by code from the slot Claude passed it in (a client company, a person). Additive. The fill sets it only where a contact's own ties already
-- say it (contactTies, 0030): a contact other people are tied to as theirs (ofCompany true on its row) is a company; a contact tied to a
-- company as its person (ofCompany false) is a person; one tied both ways is left null. Every other contact keeps null: its kind is not on
-- file. Nothing else is changed. Safe to run twice (the fill sets only what is still null).
-- Old-shape count after: npx tsx scripts/repair-1031-contact-kind.ts <biz>
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0200_contact_kind
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "kind" varchar(16);
--> statement-breakpoint
UPDATE "customers" c SET "kind" = CASE WHEN t.company THEN 'company' ELSE 'person' END
  FROM (SELECT "customerId", bool_or("ofCompany") AS company, bool_and("ofCompany") = bool_or("ofCompany") AS one_way
          FROM "contactTies" WHERE "removedAt" IS NULL GROUP BY "customerId") t
 WHERE t."customerId" = c."id" AND t.one_way AND c."kind" IS NULL;
