/**
 * A LEASE AS READ, ITS TERMS TYPED (step 6, 10-19; the owner's rule 14), TWO CONTRACTS.
 *
 * lease_terms reads a lease for a tenancy, or for a client's follow-up after the close, and keeps it (leaseTerms.ts): each
 * term with the lease's own words and page, the day it was read, the amendments read into it, an unsigned amendment kept
 * beside it as proposed, and each term a later read or an amendment replaced, kept as it was. It was one JSON value on the
 * tenancy (tenancies.terms) and on the follow-up (followUpRecords.lease). Now the lease as read is one row (LEASE_READ,
 * leaseRecords: whose, the day read, the amendments) and each term is a row of its own (LEASE_READ_TERM,
 * leaseRecordTerms), every part typed: a day a date, a figure a number, a choice from its list.
 *
 * Written and read only by leaseRecordStore.ts, in the write of the tenancy or the follow-up it belongs to; nothing is
 * deleted (a term a later write no longer has is marked removedAt). Pure: no database here.
 */
import { leaseRecords, leaseRecordTerms } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { z } from "zod";

const WHOLE = Number.MAX_SAFE_INTEGER;
const words = (label: string, column: never, describe: string) => fact.words({ label, column, maxLength: WHOLE, notFor: [], describe });

/** What kind of term a row is (leaseTerms.ts LeaseTerms), and optionNotice for an option's notice day that was replaced. */
export const LEASE_TERM_KINDS = ["start", "end", "nnn", "deposit", "insurance", "premises", "dated", "rentStep", "option", "repair", "optionNotice"] as const;
export type LeaseTermKind = (typeof LEASE_TERM_KINDS)[number];
export const LEASE_TERM_SOURCES = ["lease", "amendment"] as const;
export const LEASE_TERM_ORIGINS = ["upload", "chat"] as const;
export const RENT_PERS = ["month", "year"] as const;

export const LEASE_READ = defineEntity({
  name: "leaseRead",
  label: "lease as read", plural: "leases as read",
  owner: "realestate",
  table: leaseRecords,
  idColumn: leaseRecords.id,
  tenantColumn: leaseRecords.businessId,
  changeKind: "lease_read",
  labelField: "readOn", identity: [],
  facts: {
    tenancyId: fact.ref({ label: "tenancy", column: leaseRecords.tenancyId, to: "tenancy", describe: "The tenancy whose lease it is, by #id; none for a client's lease." }),
    followUpId: fact.ref({ label: "follow-up", column: leaseRecords.followUpId, to: "followUp", describe: "The follow-up whose client's lease it is, by #id; none for a tenancy's." }),
    readOn: fact.date({ label: "read on", column: leaseRecords.readOn, precision: leaseRecords.readOnPrecision, describe: "The day the lease was last read, YYYY-MM-DD." }),
    amendmentIds: fact.list({ label: "amendments read", column: leaseRecords.amendmentIds, item: z.number().int().positive().describe("An amendment's upload #id."), describe: "The amendments read into it, by their upload #ids." }),
  },
  create: { required: ["readOn"] },
  update: { forbidden: { tenancyId: "a lease stays with its tenancy", followUpId: "a lease stays with its follow-up" } },
  search: { exclude: { amendmentIds: "uploads' #ids, not values" } },
  removable: { column: leaseRecords.removedAt, why: "an undo takes the lease as read back to none; kept, never deleted (rule 5)" },
});

export const LEASE_READ_TERM = defineEntity({
  name: "leaseReadTerm",
  label: "term of a lease as read", plural: "terms of a lease as read",
  owner: "realestate",
  table: leaseRecordTerms,
  idColumn: leaseRecordTerms.id,
  tenantColumn: leaseRecordTerms.businessId,
  changeKind: "lease_read_term",
  labelField: "term", identity: [],
  parent: { fact: "leaseReadId", to: () => LEASE_READ as unknown as EntityContract, read: "whole" },
  facts: {
    leaseReadId: fact.ref({ label: "lease as read", column: leaseRecordTerms.leaseRecordId, to: "leaseRead", describe: "The lease as read, by #id." }),
    position: fact.integer({ label: "place", column: leaseRecordTerms.position, unit: "count", min: 0, describe: "Its place among the lease's terms, from 0." }),
    setNo: fact.integer({ label: "set", column: leaseRecordTerms.setNo, unit: "count", min: 0, describe: "0: the lease itself; 1, 2...: an amendment kept beside it as proposed." }),
    proposedOn: fact.date({ label: "proposed on", column: leaseRecordTerms.proposedOn, precision: leaseRecordTerms.proposedOnPrecision, describe: "The day the proposed amendment was said, YYYY-MM-DD." }),
    term: fact.enum({ label: "term", column: leaseRecordTerms.term, vocabulary: LEASE_TERM_KINDS, describe: "Which term it is." }),
    replacedOn: fact.date({ label: "replaced on", column: leaseRecordTerms.replacedOn, precision: leaseRecordTerms.replacedOnPrecision, describe: "The day a later read or an amendment replaced it, YYYY-MM-DD; none: in force." }),
    value: words("value", leaseRecordTerms.value as never, "The value as written: a date, a figure, words."),
    quote: words("lease's words", leaseRecordTerms.quote as never, "The lease's own words that state it, VERBATIM."),
    page: fact.integer({ label: "page", column: leaseRecordTerms.page, unit: "count", min: 1, describe: "The page it is on." }),
    source: fact.enum({ label: "stated by", column: leaseRecordTerms.source, vocabulary: LEASE_TERM_SOURCES, describe: "lease or amendment." }),
    origin: fact.enum({ label: "came from", column: leaseRecordTerms.origin, vocabulary: LEASE_TERM_ORIGINS, describe: "upload (read from a file) or chat (he said it)." }),
    scanned: fact.boolean({ label: "read off a scan", column: leaseRecordTerms.scanned, describe: "true when read off a scanned page." }),
    signed: fact.boolean({ label: "signed", column: leaseRecordTerms.signed, describe: "true when the document or he said it is signed." }),
    readOn: fact.date({ label: "read on", column: leaseRecordTerms.readOn, precision: leaseRecordTerms.readOnPrecision, describe: "The day it was read from a file, YYYY-MM-DD." }),
    verified: fact.boolean({ label: "verified", column: leaseRecordTerms.verified, describe: "true for a term quoted from a file passed as signed, with its page." }),
    onDay: fact.date({ label: "day", column: leaseRecordTerms.onDay, precision: leaseRecordTerms.onDayPrecision, describe: "The start's or the end's own day, YYYY-MM-DD." }),
    stepFrom: words("step from", leaseRecordTerms.stepFrom as never, "A rent step's start, as written."),
    stepFromOn: fact.date({ label: "step from day", column: leaseRecordTerms.stepFromOn, precision: leaseRecordTerms.stepFromOnPrecision, describe: "A rent step's start day, YYYY-MM-DD." }),
    stepReplaces: fact.list({ label: "steps it replaces", column: leaseRecordTerms.stepReplaces, item: z.string().describe("A replaced step's start, as kept."), describe: "On an amendment's step: the lease's steps it replaces, by their start as kept." }),
    stepReplacedBy: words("replaced by the step from", leaseRecordTerms.stepReplacedBy as never, "On a lease's step: the start of the amendment's step that replaced it."),
    rentAmount: fact.number({ label: "rent", column: leaseRecordTerms.rentAmount, unit: "usd", min: 0, describe: "A rent step's amount in dollars." }),
    rentPer: fact.enum({ label: "rent per", column: leaseRecordTerms.rentPer, vocabulary: RENT_PERS, describe: "month or year." }),
    rentYearlyRisePct: fact.number({ label: "yearly rise", column: leaseRecordTerms.rentYearlyRisePct, unit: "percent", min: 0, describe: "A fixed yearly increase, in percent." }),
    optionKind: words("option", leaseRecordTerms.optionKind as never, "An option's kind."),
    noticeDays: fact.integer({ label: "notice", column: leaseRecordTerms.noticeDays, unit: "days", min: 0, describe: "An option's notice, in days." }),
    noticeBy: fact.date({ label: "notice by", column: leaseRecordTerms.noticeBy, precision: leaseRecordTerms.noticeByPrecision, describe: "An option's notice day, YYYY-MM-DD." }),
    nnnCap: words("NNN cap", leaseRecordTerms.nnnCap as never, "The NNN cap, as written."),
    renewBy: fact.date({ label: "insurance renew by", column: leaseRecordTerms.renewBy, precision: leaseRecordTerms.renewByPrecision, describe: "The insurance's renewal day, YYYY-MM-DD." }),
    repairItem: words("repair item", leaseRecordTerms.repairItem as never, "What the repair term is about."),
    repairWho: words("who repairs it", leaseRecordTerms.repairWho as never, "Who does it."),
    premisesSf: fact.number({ label: "premises size", column: leaseRecordTerms.premisesSf, unit: "sq_ft", min: 0, describe: "The premises' square feet, when written." }),
  },
  create: { required: ["leaseReadId", "position", "term", "value", "quote"] },
  update: { forbidden: { leaseReadId: "a term stays on its lease", position: "a term keeps its place" } },
  search: { exclude: { stepReplaces: "steps' starts as kept, not values" } },
  removable: { column: leaseRecordTerms.removedAt, why: "a term a later write no longer has is kept, marked taken off (rule 5)" },
});
