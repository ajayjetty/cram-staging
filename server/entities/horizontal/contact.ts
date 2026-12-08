/**
 * THE CONTACT, ONE CONTRACT (G3.4 contacts and companies, 10-17). Horizontal: every business's book of people.
 *
 * Every fact a contact row keeps, each typed and bound to its column of `customers`: who they are, how to reach them
 * (an email checked as one, a number as he wrote it with its whole international form beside it), where they are (the
 * address and its town, state and ZIP code), his tags, the group he set by hand, a plan's end, their visits, whether
 * they said no to email or texts and when, and the marks a contact carries when it is taken off the list or merged into
 * another (never deleted, rule 5). His notes are words, never a fact above.
 *
 * COMPANIES ARE CONTACTS (the decision of G3.4): an entity a person has (an LLC, a trust) is a contact of its own, with
 * its own phone, email and deals, as it has been since #3527. The tie between a person and an entity is a row of its own
 * on both contacts (step 6, 10-19: CONTACT_TIE below, table contactTies; it was a JSON list on the row), each by the other
 * contact's #id with the role, written only through CONTACT_TIE_STORE by the contact door's op tie and a merge
 * (server/contactEntities.ts), each tie and untie its own line on the record of changes.
 *
 * Pure: no database here. The store is entities/horizontal/index.ts; the one door every write goes through is
 * server/contacts.ts.
 */
import { z } from "zod";
import { contactTies, customers } from "../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../defineEntity";
import { entityStore } from "../store";
import { fact, type TextFact } from "../facts";
import { toE164 } from "../../phoneFormat";

/** The groups he may set a contact in by hand (the Customers screen's persona override). */
const CONTACT_PERSONAS = ["new", "regular", "occasional", "lapsed", "lost"] as const;
/** A contact's type (0114, L30): the list every business starts from; a word his business adds is kept (open list "contact_type"). */
export const CONTACT_TYPES = ["client", "lead", "tenant", "broker", "vendor"] as const;

/** An email address, checked as one, kept in lower case (the table's unique rule compares it as kept). */
const emailFact = (o: { label: string; describe: string }): TextFact => ({
  ...fact.text({ label: o.label, describe: o.describe, column: customers.email, maxLength: 320 }),
  schema: z.string().trim().toLowerCase().email({ pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ }).max(320).describe(o.describe), // Hotfix 11-03: zod's own email pattern has lookaheads, which Anthropic refuses in a tool's schema (every turn failed); this pattern has none.
});

/**
 * WORDS KEPT IN A COLUMN WITH NO LENGTH (a text column): no length is put on them here either (rule 1, no new cap). The
 * fact's maxLength 0 says "none" to the binding test, which checks a length only against a varchar.
 */
function uncapped<F extends { schema: z.ZodString; describe: string; maxLength: number }>(f: F): F {
  return { ...f, maxLength: 0, schema: z.string().trim().min(1).describe(f.describe) };
}

/** A whole international number, as E.164 keeps one ("+15105550133"). parse-only: the form of an E.164 number. */
const E164 = /^\+[1-9]\d{7,14}$/;


/** The number's whole international form, when it makes one; null when it does not (letters, an extension, too few digits). */
function phoneE164Of(phone: unknown): string | null {
  if (typeof phone !== "string" || !phone.trim()) return null;
  const e = toE164(phone, "+1");
  // parse-only: the form of an E.164 number
  return E164.test(e) ? e : null;
}

/** The day each "no" was said, set with the choice itself: a no keeps the day it was first said, a yes clears it. */
function optOutDays(f: Record<string, unknown>, changed: string[] | null, now = new Date()): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const day = (choice: string, at: string, key: string) => {
    if (changed && changed.indexOf(choice) < 0) return;
    if (f[choice] === false) { if (f[at] == null) out[key] = now; }
    else if (f[choice] === true) out[key] = null;
  };
  day("optInEmail", "emailOptOutAt", "emailOptOutAt");
  day("optInSms", "smsOptOutAt", "smsOptOutAt");
  return out;
}

/** A contact's facts but his notes (the notes may hold none of them). */
const CONTACT_FACTS = {
  name: fact.text({ label: "name", column: customers.name, maxLength: 255, describe: "Their whole name as he said it (a person's or a company's)." }),
  email: emailFact({ label: "email", describe: "Their email address." }),
  phone: fact.text({ label: "number", column: customers.phone, maxLength: 32, describe: "Their phone number, as he said it (\"510 555 0133\")." }),
  phoneE164: { ...fact.text({ label: "number as a whole international number", column: customers.phoneE164, maxLength: 16, describe: "Worked out from their number on every write; never passed." }),
    // parse-only: the form of an E.164 number
    schema: z.string().regex(E164).describe("Worked out from their number on every write; never passed.") },
  address: { ...uncapped(fact.text({ label: "address", column: customers.address, maxLength: 1, describe: "Their street address (or the whole address) as he said it: a company's office, a person's mailing address." })), ownOf: "where the person or company is, kept on their contact; a building's or a space's address is the building's own" },
  city: { ...fact.text({ label: "town", column: customers.city, maxLength: 120, describe: "Their town, as he said it, when he said one." }), ownOf: "the town of the person's own address; a building's town is the building's own" },
  state: { ...fact.text({ label: "state", column: customers.state, maxLength: 32, describe: "Their state, when he said one." }), ownOf: "the state of the person's own address; a building's is the building's own" },
  postalCode: { ...fact.text({ label: "ZIP code", column: customers.postalCode, maxLength: 16, describe: "Their ZIP code, when he said one." }), ownOf: "the ZIP of the person's own address; a building's is the building's own" },
  keptApartFrom: fact.list({ label: "kept apart from", column: customers.keptApartFrom, item: z.number().int().positive(), describe: "The contacts he said are not this one, by #id: never taken for this one, whatever email they share." }),
  // ONE NAME THE CONTACT RULE COULD NOT TELL APART (Flow 11, 0149): recorded by the upload's save; asked once, answered by merge or keptApartFrom.
  mayBeSameAs: { ...fact.list({ label: "may be the same person as", column: customers.mayBeSameAs, item: z.number().int().positive(), describe: "The contacts of this one's name that no email or number told apart, by #id: recorded by an upload's save, asked of him once; never a search." }), ownOf: "the contacts this one may be, for his check; a space's are spaces" },
  sameAskedAt: fact.datetime({ label: "asked if the same person on", column: customers.sameAskedAt, describe: "When he was asked whether this contact and the ones of its name are one person; set when it is asked." }),
  // ONE EMAIL, SEVERAL NAMES (D5, 0151): recorded by the upload's save; asked once; his answer kept.
  namesPrinted: fact.list({ label: "names printed with its email", column: customers.namesPrinted, item: z.string().trim().min(1).max(200), describe: "Every person name an upload printed with this contact's email, each once, as printed: recorded by an upload's save; never a search." }),
  inboxAskedAt: fact.datetime({ label: "asked if a shared inbox on", column: customers.inboxAskedAt, describe: "When he was asked whether this contact's email is one person or a shared inbox; set when it is asked." }),
  sharedInbox: fact.boolean({ label: "shared inbox", column: customers.sharedInbox, describe: "His answer: true when he says the email is a shared inbox of several people; false when one person." }),
  otherPhones: fact.list({ label: "other numbers", column: customers.otherPhones, item: z.string().trim().min(1).max(40), describe: "Their other phone numbers, each as printed or said: a file that prints another number for them adds it here (one email is one contact)." }),
  tags: fact.list({ label: "tags", column: customers.tags, item: z.string().trim().min(1), describe: "His labels for them (\"VIP\", \"Past client\"), each as he said it." }),
  // WHAT KIND OF CONTACT THEY ARE (0114, L30): counts and lists split by it; a report's leasing contacts are brokers.
  contactType: fact.enum({ label: "type", column: customers.contactType, vocabulary: CONTACT_TYPES, open: "contact_type", describe: "What they are to him: client, lead, tenant, broker (a listing or leasing broker, as a report's leasing contacts are) or vendor; a word of his own when none fits." }),
  // A COMPANY OR A PERSON (0200, BUILD-1031 W1): set by code from the slot the contact came in (a client company, a person), never read off a name.
  kind: fact.enum({ label: "company or person", column: customers.kind, vocabulary: ["company", "person"] as const, describe: "company or person, as the contact was named: a client company, or a person. Absent: not on file." }),
  persona: fact.enum({ label: "group", column: customers.persona, vocabulary: CONTACT_PERSONAS, describe: "The group he put them in by hand; absent, the group is worked out from their visits." }),
  membershipEndsAt: fact.datetime({ label: "plan ends", column: customers.membershipEndsAt, describe: "When their plan or membership ends, as he gave it; never worked out from a visit." }),
  optInSms: fact.boolean({ label: "texts allowed", column: customers.optInSms, describe: "False when they asked for no texts." }),
  optInEmail: fact.boolean({ label: "email allowed", column: customers.optInEmail, describe: "False when they asked for no email." }),
  emailOptOutAt: fact.datetime({ label: "asked for no email on", column: customers.emailOptOutAt, describe: "When they asked for no email; set with the choice." }),
  smsOptOutAt: fact.datetime({ label: "asked for no texts on", column: customers.smsOptOutAt, describe: "When they asked for no texts; set with the choice." }),
  lastVisitDate: fact.datetime({ label: "last visit", column: customers.lastVisitDate, describe: "When they last came in." }),
  totalVisits: fact.integer({ label: "visits", column: customers.totalVisits, unit: "count", min: 0, describe: "How many times they have come in." }),
  referralCode: fact.text({ label: "referral code", column: customers.referralCode, maxLength: 32, describe: "Their own referral code, given by the referral program." }),
  removedAt: fact.datetime({ label: "taken off the list on", column: customers.deletedAt, describe: "When he took them off his list; they keep everything and can come back." }),
  mergedIntoId: fact.ref({ label: "merged into", column: customers.mergedIntoId, to: "contact", describe: "The contact this one was merged into." }),
};

/**
 * WHAT THE UPLOAD PIPELINE KEEPS ON A CONTACT IT READ FROM A DOCUMENT (0096): the document and page, the company and the name as
 * printed, and which pipeline wrote it. Written only by the pipeline's save (a domain write); in no chat form, never searched.
 */
const PIPELINE_FACTS = {
  sourceDocumentId: fact.ref({ label: "read from", column: customers.sourceDocumentId, to: "upload", describe: "The upload it was read from." }),
  sourcePage: { ...fact.integer({ label: "page", column: customers.sourcePage, unit: "count", min: 1, describe: "The page it was read from." }), ownOf: "the page this contact was read from; each record keeps its own" },
  company: fact.text({ label: "company", column: customers.company, maxLength: 200, describe: "The company the document names for them." }),
  nameRaw: uncapped(fact.text({ label: "name as printed", column: customers.nameRaw, maxLength: 1, describe: "Their name exactly as printed." })),
  pipeline: { ...fact.enum({ label: "written by", column: customers.pipeline, vocabulary: ["upload_v2"] as const, describe: "The pipeline that wrote it." }), ownOf: "the pipeline that wrote this contact; each record keeps which wrote it" },
  parserVersion: { ...fact.integer({ label: "parser", column: customers.parserVersion, unit: "count", min: 0, describe: "The parser that read it." }), ownOf: "the parser that read this contact; each record keeps its own" },
  pipelineJobId: { ...fact.integer({ label: "job", column: customers.pipelineJobId, unit: "count", min: 0, describe: "The job that wrote it." }), ownOf: "the job that wrote this contact; each record keeps its own" },
};
const BY_THE_PIPELINE = "written only by the upload pipeline's save";
const PIPELINE_ONLY = Object.fromEntries(Object.keys(PIPELINE_FACTS).map((k) => [k, BY_THE_PIPELINE])) as Record<keyof typeof PIPELINE_FACTS, string>;

export const CONTACT = defineEntity({
  name: "contact",
  label: "contact",
  owner: "horizontal",
  table: customers,
  version: customers.version,
  unread: [customers.oldEntities, customers.oldTags],
  idColumn: customers.id,
  tenantColumn: customers.businessId,
  // The name the record of changes has always logged a contact's changes under (records/horizontal.ts), so a line written
  // before the store is put back by it.
  changeKind: "customer",
  // The save's typed question and when it was asked (Flow 11, 0149): kept on the record of changes, never a change on his card (rule 9).
  cardLeavesOut: ["mayBeSameAs", "sameAskedAt", "namesPrinted", "inboxAskedAt"],
  labelField: "name", identity: ["name"], wordBy: "kind",
  facts: {
    // KEPT BY ITS OWN DOORS (BUILD-1031 rule 1B, declared): written by code, never passed by Claude or a form.
    source: fact.text({ label: "source", column: customers.source, maxLength: 64, describe: "Source: kept by the record's own doors, never passed." }),
    ...CONTACT_FACTS,
    // His notes hold none of the facts above, by their names on the contract itself: a fact added is kept out of the notes too.
    notes: uncapped(fact.words({ label: "notes", column: customers.notes, maxLength: 1, notFor: Object.keys(CONTACT_FACTS), describe: "His words about them that are no fact above: never a number, an email, an address, a day or a figure." })),
    ...PIPELINE_FACTS,
  },
  keptByDoors: { source: "kept by the record's own doors (the code that writes it), never passed" },
  create: {
    required: ["name"],
    forbidden: {
      phoneE164: "worked out from the number on every write",
      emailOptOutAt: "set with the choice for email itself",
      smsOptOutAt: "set with the choice for texts itself",
      referralCode: "given by the referral program",
      removedAt: "a new contact is on the list",
      mergedIntoId: "set only by a merge",
      ...PIPELINE_ONLY,
    },
    derive: (f) => ({ phoneE164: phoneE164Of(f.phone), ...optOutDays(f, null) }),
  },
  update: {
    forbidden: {
      phoneE164: "worked out from the number on every write",
      emailOptOutAt: "set with the choice for email itself",
      smsOptOutAt: "set with the choice for texts itself",
      referralCode: "given by the referral program",
      removedAt: "taken off by removing them, put back by bringing them back",
      mergedIntoId: "set only by a merge",
      ...PIPELINE_ONLY,
    },
    derive: (f, changed) => ({
      ...(changed.indexOf("phone") >= 0 ? { phoneE164: phoneE164Of(f.phone) } : {}),
      ...optOutDays(f, changed),
    }),
  },
  // THE CONTACT'S CARD IN A LIST (rule 9; W4's screens and the phone read it in place of hand summary lines): how to reach
  // them, their town and his tags; the record whole is one tap away.
  display: { card: ["phone", "email", "city", "tags"], hide: { pipeline: "the record's own machinery", parserVersion: "the record's own machinery", pipelineJobId: "the record's own machinery", sourceDocumentId: "the record's own machinery" } },
  search: {
    exclude: {
      removedAt: "a list of contacts is of those on the list; one taken off is brought back by name",
      mergedIntoId: "a merged contact is the one it was merged into",
      keptApartFrom: "his word that two contacts are not one, read by the contact rule; never a search",
      mayBeSameAs: "the save's typed question, asked of him once; never a search",
      sameAskedAt: "when that question was asked; never a search",
      namesPrinted: "the save's typed record of names printed with the email, read by Claude for its question; never a search",
      inboxAskedAt: "when that question was asked; never a search",
      ...PIPELINE_ONLY,
    },
  },
});

/**
 * ONE TIE BETWEEN TWO CONTACTS (step 6, 10-19; table contactTies): on the person's row the company or entity they have, on
 * the company's row the person it belongs to (ofCompany), by the other's #id, with the role in his words. Written only
 * through CONTACT_TIE_STORE (server/contactEntities.ts: the contact door's op tie, and a merge); an untie is marked removed.
 */
/**
 * WHAT A PERSON IS AT A CLIENT COMPANY, TYPED (the plan 11-02, step 4; the desk's ruling Q2 (a)): the kind of role, his words kept beside it in
 * role. "other" is a role none of these names, his words saying it. A tie kept before 0223 has none: its role is not typed, his words shown.
 */
export const TIE_ROLE_KINDS = ["representative", "broker", "decision_maker", "finance", "operations", "other"] as const;
export type TieRoleKind = typeof TIE_ROLE_KINDS[number];

export const CONTACT_TIE = defineEntity({
  name: "contact_tie",
  label: "tie",
  owner: "horizontal",
  table: contactTies,
  idColumn: contactTies.id,
  tenantColumn: contactTies.businessId,
  changeKind: "contact_tie",
  labelField: "role", identity: ["role"],
  parent: { fact: "customerId", to: () => CONTACT as unknown as EntityContract, read: "whole" },
  facts: {
    customerId: fact.ref({ label: "contact", column: contactTies.customerId, to: "contact", describe: "The contact whose row it is on, by #id." }),
    position: fact.integer({ label: "place", column: contactTies.position, unit: "count", min: 0, describe: "Its place among the contact's ties, from 0." }),
    tiedContactId: fact.ref({ label: "tied to", column: contactTies.tiedContactId, to: "contact", describe: "The other contact, by #id: the company on a person's row, the person on a company's." }),
    // A person's role AT A COMPANY (a client), not on a deal: its own home (BUILD-1031 rule 5, the desk's ruling 10-30).
    role: { ...fact.text({ label: "role", column: contactTies.role, maxLength: 80, describe: "The role, in his words (\"managing member\"); none when he gave none." }), ownOf: "a person's role at a company (a client), not on a deal: a different fact from a deal party's role" },
    roleKind: fact.enum({ label: "kind of role", column: contactTies.roleKind, vocabulary: TIE_ROLE_KINDS, describe: "The kind of role: representative, broker, decision_maker, finance, operations, or other; none on a tie kept before it was typed." }),
    ofCompany: fact.boolean({ label: "on the company's row", column: contactTies.ofCompany, describe: "True on the company's row: the tied contact is a person the company belongs to." }),
  },
  create: { required: ["customerId", "position", "tiedContactId", "ofCompany"] },
  update: { forbidden: { customerId: "a tie stays on the row it was made on", position: "a tie keeps its place", ofCompany: "a tie's side does not change" } },
  removable: { column: contactTies.removedAt, why: "an untie is marked, never deleted (rule 5)" },
});

export const CONTACT_TIE_STORE = entityStore(CONTACT_TIE);
