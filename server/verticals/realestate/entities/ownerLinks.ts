/**
 * AN OWNER'S PAGE ADDRESS AND A TENANT TEXTING LINE: TWO CONTRACTS (step "every table has a definition", 10-19). The
 * brokerage's own.
 *
 *  - OWNER_PAGE (ownerPages): the private address of an owner's page (its slug) and the owner it is for (a contact, by
 *    #id); one per owner, written once, never changed.
 *  - TEXTING_LINE (textingLines): a number tenants text and the building it rings to (by #id), and whether it is the
 *    number's line now (a number moved to another building closes its old row, never deletes it). The notes row it was
 *    copied from once is bookkeeping.
 *
 * DESCRIBED, NOT YET THE DOOR (this step): the descriptions exist and load at start (the module's `described`); every read
 * and write still goes through ownerStore.ts, owners.ts and tenantOps.ts until step 4 moves them onto it.
 */
import { ownerPages, textingLines } from "../../../../drizzle/schema";
import { defineEntity } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { entityStore } from "../../../entities/store";

export const OWNER_PAGE = defineEntity({
  name: "owner_page",
  label: "owner's page address",
  owner: "realestate",
  table: ownerPages,
  idColumn: ownerPages.id,
  tenantColumn: ownerPages.businessId,
  changeKind: "owner_page_facts",
  labelField: "slug", identity: ["slug"],
  facts: {
    contactId: fact.ref({ label: "owner", column: ownerPages.contactId, to: "contact", describe: "The owner it is for, by #id." }),
    slug: fact.text({ label: "address", column: ownerPages.slug, maxLength: 80, match: "whole", describe: "The page's private address." }),
  },
  create: { required: ["contactId", "slug"] },
  update: { forbidden: { slug: "a page's address is written once and never changed", contactId: "a page is for one owner" } },
  display: { card: ["contactId", "slug"] },
});

/** The owner's page address's one write path (ownerStore.ts, contactMoves.ts): checked, scoped, each change logged. */
export const OWNER_PAGE_STORE = entityStore(OWNER_PAGE);

export const TEXTING_LINE = defineEntity({
  name: "texting_line",
  label: "tenant texting line",
  owner: "realestate",
  table: textingLines,
  idColumn: textingLines.id,
  tenantColumn: textingLines.businessId,
  changeKind: "texting_line_facts",
  labelField: "phoneE164", identity: ["phoneE164"],
  facts: {
    // KEPT BY ITS OWN DOORS (BUILD-1031 rule 1B, declared): written by code, never passed by Claude or a form.
    fromNoteId: fact.integer({ label: "from note id", column: textingLines.fromNoteId, unit: "count", describe: "From note id: kept by the record's own doors, never passed." }),
    phoneE164: fact.text({ label: "number", column: textingLines.phoneE164, maxLength: 20, match: "whole", describe: "The number tenants text, with its country code (+16505550100)." }),
    propertyId: fact.ref({ label: "building", column: textingLines.propertyId, to: "property", describe: "The building it rings to, by #id." }),
    active: fact.boolean({ label: "in use", column: textingLines.active, describe: "Whether it is the number's line now." }),
  },
  keptByDoors: { fromNoteId: "kept by the record's own doors (the code that writes it), never passed" },
  create: { required: ["phoneE164", "propertyId"] },
  update: {},
  display: { card: ["phoneE164", "propertyId", "active"] },
});
