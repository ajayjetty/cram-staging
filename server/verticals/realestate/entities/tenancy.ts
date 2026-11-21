/**
 * THE TENANCY AND ITS LISTS, ONE CONTRACT EACH (entity contracts, G3.2, 10-17).
 *
 * A tenancy is a tenant in a unit of a building: who, where, the lease's days and rent as he said them and as typed, and the
 * facts g11 typed onto it (what they owe, the late charge he stated, a bed, a guarantor, certification days, a notice, the
 * deal that put them on file, a lease that fell through, the lease as read). Its lists are rows of their own, each its own
 * contract with the tenancy as its parent: the charges what is owed is made of, promises to pay, what they were told,
 * payments and write-offs, and the steps of a renewal. Every fact mirrors today's column, typed; every write goes through
 * its store (tenancyFacts.ts saveTenancy composes them in one change); nothing is deleted (a charge is cleared or corrected,
 * a promise replaced, a renewal closed: each a domain write of its status).
 *
 * The g11 guard is the store's: `factsVersion` is the tenancy's version (defineEntity version), so a write made on facts
 * read before another write is refused as stale, and every write that changes a tenancy raises it.
 */
import { nnnEntries, rentPayLinks, tenancies, tenancyCharges, tenancyMessages, tenancyPayments, tenancyPromises, tenancyRenewals } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract } from "../../../entities/defineEntity";
import { fact, type Col } from "../../../entities/facts";
import { contactNow } from "../../../entities/follows";
import { PROPERTY } from "./property";
import { LEASE_BASES, NNN_ENTRY_KINDS, CHARGE_KINDS, CHARGE_STATUSES, LATE_RENT_KINDS, NOTICE_SOURCES, PAYMENT_KINDS, RENEWAL_STATUSES, TENANCY_SOURCES, TENANCY_STATUSES } from "./vocabularies";

/*
 * THE LEASE AS READ (leaseTerms.ts, the lease read from its file) is its own typed rows, no fact of the tenancy's row
 * (step 6, 10-19; entities/leaseRecord.ts LEASE_READ and LEASE_READ_TERM, leaseRecordStore.ts): each term with the lease's
 * own words and page, the day it was read, the amendments read into it and the unsigned ones kept beside it as proposed.
 */

/**
 * The terms agreed on the deal whose signing put the tenant on file, as they were recorded there. Document, not a fact: a
 * verbatim copy of the agreed round's words at the signing, never read for a value; the agreed terms are typed on the deal's
 * round (dealTerms), reached by signedDealId (step 6, 10-19).
 */

/*
 * THE FACTS OF A TENANCY THAT HAVE AN OP OF THEIR OWN (rule 1, 10-20: the contract says which op writes a fact, so no op keeps
 * a hand list of the facts it takes): never put on a new tenant or corrected by update; each op writes them as a domain write.
 */
const OWED_BY_RENT = {
  balanceAmount: "what a tenant owes is set by the tenancy's op rent (charges, payments, a balance he states)",
  balanceAsOf: "the day what is owed was set is the tenancy's op rent's",
  balanceSince: "the day it has been owed from is the tenancy's op rent's",
  lateChargePercent: "a late charge he states is the tenancy's op rent's",
  lateChargeAfterDay: "a late charge he states is the tenancy's op rent's",
  lateChargeOnNnn: "a late charge he states is the tenancy's op rent's",
  lateChargeSaidOn: "a late charge he states is the tenancy's op rent's",
} as const;
const NOTICE_BY_ITS_OP = {
  noticeGiven: "a notice is given by the tenancy's op give_notice or the rent-roll import",
  noticeOn: "a notice is given by the tenancy's op give_notice, which opens the unit's turn",
  moveOutOn: "a move-out is set by the tenancy's op give_notice, which opens the unit's turn",
  moveOutTurnTaskId: "the unit's turn is opened by the tenancy's op give_notice",
  noticeFrom: "where a notice came from is set by op give_notice or the rent-roll import",
} as const;
const SIGNING_ONLY = {
  signedOn: "a signing puts its day on the tenancy (dealSigning.ts)",
} as const;

export const TENANCY = defineEntity({
  name: "tenancy",
  label: "tenancy", plural: "tenancies",
  owner: "realestate",
  table: tenancies,
  // RC1, the owner 10-23: no copies. The tenant's name as their contact holds it now, by its #id; the name as written where none is tied.
  follows: { tenantName: contactNow(tenancies.customerId, tenancies.businessId, "name", tenancies.tenantName) },
  idColumn: tenancies.id,
  tenantColumn: tenancies.businessId,
  changeKind: "tenancy_facts",
  labelField: "tenantName", identity: ["tenantName"],
  version: tenancies.factsVersion,
  parent: { fact: "propertyId", to: () => PROPERTY as unknown as EntityContract, read: { apart: "a building's tenancies are records of their own, each read by its kind" } },
  facts: {
    propertyId: fact.ref({ label: "building", column: tenancies.propertyId, to: "property", describe: "The building's #id." }),
    // Read through its contact (follows above): the name's home is the contact (build-1031 Rule 5; 0207, v_tenancies reads it there).
    tenantName: { ...fact.text({ label: "tenant", column: tenancies.tenantName, maxLength: 255, describe: "The tenant's name, EXACTLY as he said it." }), copyOf: "contact.name" },
    tenantContactId: fact.ref({ label: "tenant's contact", column: tenancies.customerId, to: "contact", describe: "The tenant's OWN contact #id: the contact that IS the tenant (for a company, the company's own contact), never a person who works there; the tenant's name is read through it." }),
    unit: { ...fact.text({ label: "unit", column: tenancies.unit, maxLength: 80, describe: "The suite or unit, as said." }), ownOf: "its own record's fact (tenancy: The suite or unit, as said)" },
    leaseStartOn: fact.date({ label: "lease start", short: "from", column: tenancies.leaseStartOn, precision: tenancies.leaseStartOnPrecision, describe: "The day the lease starts, YYYY-MM-DD." }),
    leaseEndOn: fact.date({ label: "lease end", short: "to", column: tenancies.leaseEndOn, precision: tenancies.leaseEndOnPrecision, describe: "The day the lease ends, YYYY-MM-DD." }),
    rentMonthly: fact.number({ label: "rent a month", short: "a month", column: tenancies.rentMonthly, unit: "usd_per_month", min: 0, describe: "The rent in dollars a month, a number (4500): only a monthly figure he states. A rent a square foot is rentRate, never multiplied by a size into this." }),
    // THE RENT A SQUARE FOOT AS SAID OR AGREED (D11, 0088): figure, unit and basis, each typed; never worked into a monthly figure.
    rentRate: fact.money({
      label: "rent a square foot", columns: { value: tenancies.rentRateValue, unit: tenancies.rentRateUnit, basis: tenancies.rentRateBasis },
      units: ["usd_per_sf_month", "usd_per_sf_year"] as const, bases: LEASE_BASES, basesOpen: "lease_basis",
      describe: "The rent a square foot, as he says it or as the deal agreed it ($2.55/SF a month NNN).",
      say: { value: "The rent a square foot, a number: \"$2.55 a foot\" is 2.55.", unit: "usd_per_sf_month or usd_per_sf_year, as said.", basis: "Its lease basis, as said (nnn, gross, modified_gross, ...)." },
    }),
    status: fact.enum({ label: "status", column: tenancies.status, vocabulary: TENANCY_STATUSES, describe: "current, past (moved out or closed) or future (a lease still to start)." }),
    source: fact.enum({ label: "came from", column: tenancies.source, vocabulary: TENANCY_SOURCES, describe: "chat (his word) or appfolio (a rent roll)." }),
    balanceAmount: fact.number({ label: "owed", column: tenancies.balanceAmount, unit: "usd", min: 0, describe: "What they owe now, in dollars, a number." }),
    balanceAsOf: fact.date({ label: "owed as of", column: tenancies.balanceAsOf, precision: tenancies.balanceAsOfPrecision, describe: "The day what they owe was last set, YYYY-MM-DD." }),
    balanceSince: fact.date({ label: "owed since", column: tenancies.balanceSince, precision: tenancies.balanceSincePrecision, describe: "The day it has been owed from, YYYY-MM-DD." }),
    // THE SECURITY DEPOSIT AS STATED (F2/03, 0126): its figure and its unit, each typed; never worked out from the rent.
    deposit: fact.money({
      label: "deposit", columns: { value: tenancies.depositValue, unit: tenancies.depositUnit }, units: ["usd", "months_of_rent"] as const, min: 0,
      describe: "The security deposit as the lease or rent roll states it ($5,640, or 1 month of rent).",
      say: { value: "The deposit, a number: \"$5,640\" is 5640; \"one month's rent\" is 1.", unit: "usd for dollars, months_of_rent when it is stated as months of rent." },
    }),
    lateChargePercent: fact.number({ label: "late charge", column: tenancies.lateChargePercent, unit: "percent", min: 0, describe: "The late charge he stated, a percent, a number (5)." }),
    lateChargeAfterDay: fact.integer({ label: "late charge after day", column: tenancies.lateChargeAfterDay, unit: "day_of_month", min: 1, max: 31, describe: "The day of the month after which the late charge applies (5)." }),
    lateChargeOnNnn: fact.boolean({ label: "late charge on NNN", column: tenancies.lateChargeOnNnn, describe: "Whether the late charge covers NNN, only when he said so." }),
    lateChargeSaidOn: fact.date({ label: "late charge said on", column: tenancies.lateChargeSaidOn, precision: tenancies.lateChargeSaidOnPrecision, describe: "The day he stated the late charge, YYYY-MM-DD." }),
    bed: fact.text({ label: "bed", column: tenancies.bed, maxLength: 40, describe: "The bed the tenant is in, as said (student housing)." }),
    guarantorName: fact.text({ label: "guarantor", column: tenancies.guarantorName, maxLength: 120, describe: "The guarantor's name, EXACTLY as said." }),
    guarantorContact: fact.text({ label: "guarantor's contact", column: tenancies.guarantorContact, maxLength: 120, describe: "The guarantor's phone or email, as said." }),
    certifiedOn: fact.date({ label: "certified", column: tenancies.certifiedOn, precision: tenancies.certifiedOnPrecision, describe: "The day the household's income was certified, YYYY-MM-DD." }),
    recertifyBy: fact.date({ label: "recertification due", column: tenancies.recertifyBy, precision: tenancies.recertifyByPrecision, describe: "The day recertification is due, YYYY-MM-DD." }),
    noticeGiven: fact.boolean({ label: "notice given", column: tenancies.noticeGiven, describe: "Whether the tenant has given notice to leave." }),
    noticeOn: { ...fact.date({ label: "notice came", column: tenancies.noticeOn, precision: tenancies.noticeOnPrecision, describe: "The day the notice came, YYYY-MM-DD." }), ownOf: "its own record's fact (tenancy: The day the notice came, YYYY-MM-DD)" },
    moveOutOn: { ...fact.date({ label: "moving out", column: tenancies.moveOutOn, precision: tenancies.moveOutOnPrecision, describe: "The day they are out, YYYY-MM-DD." }), ownOf: "its own record's fact (tenancy: The day they are out, YYYY-MM-DD)" },
    moveOutTurnTaskId: fact.ref({ label: "unit turn", alone: true, column: tenancies.moveOutTurnTaskId, to: "task", describe: "The unit turn that tracks the move-out, by its #id." }),
    noticeFrom: fact.enum({ label: "notice from", column: tenancies.noticeFrom, vocabulary: NOTICE_SOURCES, describe: "appfolio when an AppFolio unit status said it; none for his word." }),
    signedDealId: fact.ref({ label: "signed on deal", column: tenancies.signedDealId, to: "deal", describe: "The deal whose signing put the tenant on file." }),
    signedOn: fact.date({ label: "signed", column: tenancies.signedOn, precision: tenancies.signedOnPrecision, describe: "The day that deal was signed, YYYY-MM-DD." }),
    fellThroughOn: { ...fact.date({ label: "fell through", column: tenancies.fellThroughOn, precision: tenancies.fellThroughOnPrecision, describe: "The day the lease fell through before it started, YYYY-MM-DD." }), ownOf: "its own record's fact (tenancy: The day the lease fell through before it started, YYYY-MM-DD)" },
    leaseDocumentId: fact.ref({ label: "lease file", column: tenancies.leaseDocumentId, to: "document", describe: "The upload that is the lease, by its #id." }),
    externalRef: { ...fact.text({ label: "import key", column: tenancies.externalRef, maxLength: 200, describe: "The import's own key (property and unit), so a newer export updates it." }), ownOf: "the tenancy's own key in the import; a building's import key is the building's" },
    importedFromDocumentId: fact.integer({ label: "imported from", column: tenancies.importedFromDocumentId, unit: "count", min: 1, describe: "The file it was imported from, by its upload #id." }),
    notes: fact.words({ label: "notes", column: tenancies.notes, maxLength: Number.MAX_SAFE_INTEGER, notFor: [], describe: "His notes on the tenancy, as kept." }),
  },
  keptByDoors: Object.fromEntries(["externalRef", "importedFromDocumentId", "notes"].map((k) => [k, "kept by the tenancy's own doors (tenancyStore.ts, the import), never passed"])),
  // The lease terms as one old JSON value (0053 moved them to leaseRecords and leaseRecordTerms): kept, read by nothing.
  unread: [tenancies.terms],
  create: {
    required: ["propertyId", "tenantName"],
    forbidden: {
      fellThroughOn: "a lease falls through by the tenancy's op fell_through, never on a new tenant",
      signedDealId: "a signing puts its deal on the tenancy after the tenant is on file (dealSigning.ts)",
      ...OWED_BY_RENT, ...NOTICE_BY_ITS_OP, ...SIGNING_ONLY,
    },
  },
  update: {
    forbidden: {
      propertyId: "a tenancy stays on its building; a tenant in another building is another tenancy",
      status: "a tenancy's status moves by its start day, the keys back on its turn, op fell_through, op lease_on and the rent-roll import, each with its own rules",
      signedDealId: "a signing puts its deal on the tenancy (dealSigning.ts)",
      fellThroughOn: "a lease falls through by the tenancy's op fell_through",
      source: "where a tenancy came from is set when it is put on file (his word or the rent-roll import)",
      ...OWED_BY_RENT, ...NOTICE_BY_ITS_OP, ...SIGNING_ONLY,
    },
  },
  rules: [
    (f, c) => (c.touched("leaseStartOn", "leaseEndOn") && f.leaseStartOn && f.leaseEndOn && String(f.leaseEndOn) < String(f.leaseStartOn) ? `the lease's end (${String(f.leaseEndOn)}) is before its start (${String(f.leaseStartOn)}).` : null),
  ],
});

const PARENT = { fact: "tenancyId", to: () => TENANCY as unknown as EntityContract, read: { apart: "a tenancy's charges, payments, promises, messages and renewals are its ledger and history, read by their own kind" } };
const tenancyRef = (column: Col) => fact.ref({ label: "tenancy", column, to: "tenancy", describe: "The tenancy's #id." });

/** A CHARGE ON A TENANT (tenancyCharges): open (part of what is owed now), corrected by a later one, or cleared. Never deleted. */
export const TENANCY_CHARGE = defineEntity({
  name: "tenancyCharge", label: "charge", owner: "realestate",
  table: tenancyCharges, idColumn: tenancyCharges.id, tenantColumn: tenancyCharges.businessId,
  changeKind: "tenancy_charge", labelField: "kind", identity: [], parent: PARENT,
  facts: {
    tenancyId: tenancyRef(tenancyCharges.tenancyId),
    kind: fact.enum({ label: "charge for", column: tenancyCharges.kind, vocabulary: CHARGE_KINDS, describe: "rent, nnn or other." }),
    amount: { ...fact.number({ label: "amount", column: tenancyCharges.amount, unit: "usd", min: 0, describe: "The charge in dollars, a number." }), ownOf: "its own record's fact (charge: The charge in dollars, a number)" },
    dueOn: fact.date({ label: "due", column: tenancyCharges.dueOn, precision: tenancyCharges.dueOnPrecision, describe: "The day it is due, YYYY-MM-DD." }),
    status: fact.enum({ label: "status", column: tenancyCharges.status, vocabulary: CHARGE_STATUSES, describe: "open, corrected or cleared." }),
    correctedOn: fact.date({ label: "corrected on", column: tenancyCharges.correctedOn, precision: tenancyCharges.correctedOnPrecision, describe: "The day a later charge corrected it, YYYY-MM-DD." }),
    correctedBy: fact.number({ label: "corrected to", column: tenancyCharges.correctedBy, unit: "usd", min: 0, describe: "The amount that corrected it, in dollars." }),
    closedOn: fact.date({ label: "cleared on", column: tenancyCharges.closedOn, precision: tenancyCharges.closedOnPrecision, describe: "The day it was no longer owed, YYYY-MM-DD." }),
  },
  create: { required: ["tenancyId", "kind", "amount"] },
  update: { forbidden: { tenancyId: "a charge stays on its tenancy", kind: "a charge for another thing is another charge", amount: "a corrected amount is a new charge, the old one marked corrected", status: "a charge is cleared or corrected by the tenancy's op rent" } },
});

/** A PROMISE TO PAY (tenancyPromises): `current` false once a plan drafted again replaced it. Never deleted. */
export const TENANCY_PROMISE = defineEntity({
  name: "tenancyPromise", label: "promise to pay", plural: "promises to pay", owner: "realestate",
  table: tenancyPromises, idColumn: tenancyPromises.id, tenantColumn: tenancyPromises.businessId,
  changeKind: "tenancy_promise", labelField: "byOn", identity: [], parent: PARENT,
  facts: {
    tenancyId: tenancyRef(tenancyPromises.tenancyId),
    amount: { ...fact.number({ label: "amount", column: tenancyPromises.amount, unit: "usd", min: 0, describe: "The amount promised, in dollars, a number." }), ownOf: "its own record's fact (promise to pay: The amount promised, in dollars, a number)" },
    byOn: fact.date({ label: "by", column: tenancyPromises.byOn, precision: tenancyPromises.byOnPrecision, describe: "The day it is due by, YYYY-MM-DD." }),
    saidOn: fact.date({ label: "said on", column: tenancyPromises.saidOn, precision: tenancyPromises.saidOnPrecision, describe: "The day he said it, YYYY-MM-DD." }),
    kept: fact.boolean({ label: "kept", column: tenancyPromises.kept, describe: "Whether it was kept, when he said so or a payment covered it." }),
    heldTaskId: fact.ref({ label: "plan's message", column: tenancyPromises.heldTaskId, to: "task", describe: "The held message of the plan it is an instalment of." }),
    current: { ...fact.boolean({ label: "standing", column: tenancyPromises.current, describe: "False once a plan drafted again replaced it." }), ownOf: "its own record's fact (promise to pay: False once a plan drafted again replaced it)" },
  },
  create: { required: ["tenancyId", "amount", "byOn", "saidOn"] },
  update: { forbidden: { tenancyId: "a promise stays on its tenancy", current: "a promise is replaced by a plan drafted again" } },
});

/** MONEY IN AND MONEY WRITTEN OFF (tenancyPayments): added, never changed or deleted. */
export const TENANCY_PAYMENT = defineEntity({
  name: "tenancyPayment", label: "payment", owner: "realestate",
  table: tenancyPayments, idColumn: tenancyPayments.id, tenantColumn: tenancyPayments.businessId,
  changeKind: "tenancy_payment", labelField: "kind", identity: [], parent: PARENT,
  facts: {
    tenancyId: tenancyRef(tenancyPayments.tenancyId),
    kind: fact.enum({ label: "kind", column: tenancyPayments.kind, vocabulary: PAYMENT_KINDS, describe: "paid or written_off." }),
    amount: { ...fact.number({ label: "amount", column: tenancyPayments.amount, unit: "usd", min: 0, describe: "The dollars, a number." }), ownOf: "its own record's fact (payment: The dollars, a number)" },
    paidOn: { ...fact.date({ label: "on", column: tenancyPayments.paidOn, precision: tenancyPayments.paidOnPrecision, describe: "The day, YYYY-MM-DD." }), ownOf: "its own record's fact (payment: The day, YYYY-MM-DD)" },
  },
  create: { required: ["tenancyId", "kind", "amount", "paidOn"] },
  update: { forbidden: { tenancyId: "a payment is kept as it was", kind: "a payment is kept as it was", amount: "a payment is kept as it was; a correction is a new line", paidOn: "a payment is kept as it was" } },
});

/** WHAT A TENANT WHO IS BEHIND WAS TOLD (tenancyMessages): added, never changed or deleted. */
export const TENANCY_MESSAGE = defineEntity({
  name: "tenancyMessage", label: "message to a tenant", plural: "messages to a tenant", owner: "realestate",
  table: tenancyMessages, idColumn: tenancyMessages.id, tenantColumn: tenancyMessages.businessId,
  changeKind: "tenancy_message", labelField: "kind", identity: [], parent: PARENT,
  facts: {
    tenancyId: tenancyRef(tenancyMessages.tenancyId),
    kind: fact.enum({ label: "kind", column: tenancyMessages.kind, vocabulary: LATE_RENT_KINDS, describe: "reminder, notice or plan." }),
    at: { ...fact.datetime({ label: "when", column: tenancyMessages.at, describe: "When it was drafted, an ISO date and time." }), ownOf: "its own record's fact (message to a tenant: When it was drafted, an ISO date and time)" },
    legalWeight: fact.boolean({ label: "legal weight", column: tenancyMessages.legalWeight, describe: "Whether its wording carries legal weight." }),
    heldTaskId: fact.ref({ label: "held message", column: tenancyMessages.heldTaskId, to: "task", describe: "The held message, by its #id." }),
  },
  create: { required: ["tenancyId", "kind", "at"] },
  update: { forbidden: { tenancyId: "a message is kept as it was", kind: "a message is kept as it was", at: "a message is kept as it was", legalWeight: "a message is kept as it was", heldTaskId: "a message is kept as it was" } },
});

/** A STEP OF A RENEWAL (tenancyRenewals): `open` while it is being settled; `onLease` a signing written onto the lease. Never deleted. */
export const TENANCY_RENEWAL = defineEntity({
  name: "tenancyRenewal", label: "renewal step", owner: "realestate",
  table: tenancyRenewals, idColumn: tenancyRenewals.id, tenantColumn: tenancyRenewals.businessId,
  changeKind: "tenancy_renewal", labelField: "status", identity: [], parent: PARENT,
  facts: {
    tenancyId: tenancyRef(tenancyRenewals.tenancyId),
    status: fact.enum({ label: "where it stands", column: tenancyRenewals.status, vocabulary: RENEWAL_STATUSES, describe: "offered, countered, signed or leaving." }),
    at: { ...fact.datetime({ label: "when", column: tenancyRenewals.at, describe: "When this step was recorded, an ISO date and time." }), ownOf: "its own record's fact (renewal step: When this step was recorded, an ISO date and time)" },
    newEndOn: fact.date({ label: "new end", column: tenancyRenewals.newEndOn, precision: tenancyRenewals.newEndOnPrecision, describe: "The new lease end, YYYY-MM-DD." }),
    newRentMonthly: fact.number({ label: "new rent a month", column: tenancyRenewals.newRentMonthly, unit: "usd_per_month", min: 0, describe: "The new rent in dollars a month, a number." }),
    note: fact.words({ label: "note", column: tenancyRenewals.note, maxLength: 300, notFor: ["newEndOn", "newRentMonthly", "status"], describe: "His note on the step, VERBATIM: never the new end, the new rent or where it stands." }),
    open: fact.boolean({ label: "being settled", column: tenancyRenewals.open, describe: "True while the renewal is still being settled." }),
    onLease: fact.boolean({ label: "on the lease", column: tenancyRenewals.onLease, describe: "True for a signing written onto the lease." }),
  },
  create: { required: ["tenancyId", "status", "at"] },
  update: { forbidden: { tenancyId: "a step stays on its tenancy", status: "another step is a new row", at: "a step is kept as it was", open: "a renewal is closed when it is settled (the tenancy's op renewal)", onLease: "a step is kept as it was" } },
});

/**
 * ONE NNN FIGURE OF A BUILDING (nnnEntries, g5-rent; nnnOps.ts files them, the year-end reconciliation reads them): an estimate, a year's actual bill, a
 * tenant's share or what a tenant paid, each its own row as Claude typed it. Replaced by a newer one (current false,
 * replacedBy) or taken off on his word (current false); never deleted. The amount is dollars, a share's is a percent:
 * the kind says which.
 */
export const NNN_ENTRY = defineEntity({
  name: "nnnEntry", label: "NNN figure", owner: "realestate",
  table: nnnEntries, idColumn: nnnEntries.id, tenantColumn: nnnEntries.businessId,
  changeKind: "nnn_entry", labelField: "kind", identity: [],
  parent: { fact: "propertyId", to: () => PROPERTY as unknown as EntityContract, read: { apart: "a building's expense entries are its ledger, read by their own kind" } },
  facts: {
    propertyId: fact.ref({ label: "building", column: nnnEntries.propertyId, to: "property", describe: "The building's #id." }),
    tenancyId: fact.ref({ label: "tenant", column: nnnEntries.tenancyId, to: "tenancy", describe: "The tenancy's #id, with a share or a payment." }),
    period: fact.text({ label: "year", column: nnnEntries.period, maxLength: 16, describe: "The year it is for, four digits; none on a share." }),
    kind: fact.enum({ label: "kind of figure", column: nnnEntries.kind, vocabulary: NNN_ENTRY_KINDS, describe: "estimate, actual, share or paid." }),
    category: fact.text({ label: "expense", column: nnnEntries.category, maxLength: 60, describe: "The expense in his words (taxes, insurance...)." }),
    amount: { ...fact.number({ label: "amount", column: nnnEntries.amount, unit: "usd", min: 0, describe: "The dollars; a share's percent." }), ownOf: "its own record's fact (NNN figure: The dollars; a share's percent)" },
    unit: { ...fact.text({ label: "unit", column: nnnEntries.unit, maxLength: 80, describe: "The tenant's unit, as said." }), ownOf: "its own record's fact (NNN figure: The tenant's unit, as said)" },
    label: fact.text({ label: "who", column: nnnEntries.label, maxLength: 200, describe: "Who it is, as said, when no unit." }),
    current: { ...fact.boolean({ label: "in force", column: nnnEntries.current, describe: "False once replaced or taken off." }), ownOf: "its own record's fact (NNN figure: False once replaced or taken off)" },
    replacedBy: fact.ref({ label: "replaced by", column: nnnEntries.replacedBy, to: "nnnEntry", describe: "The figure that replaced it." }),
  },
  create: { required: ["propertyId", "kind", "amount"], forbidden: { replacedBy: "a figure is replaced after the newer one is kept" } },
  update: { forbidden: { propertyId: "a figure stays on its building", kind: "a figure is kept as it was; a new one replaces it", amount: "a figure is kept as it was; a new one replaces it", current: "a figure is replaced or taken off by the NNN figure's op record", replacedBy: "a figure is replaced by the NNN figure's ops" } },
});

/**
 * A BUILDING'S RENT PAYMENT LINK (rentPayLinks, g10c): one in force per building; a new one marks the old replaced (never
 * deleted). The old note a link was copied from is the row's bookkeeping, not a fact.
 */
export const RENT_PAY_LINK = defineEntity({
  name: "rentPayLink", label: "payment link", owner: "realestate",
  table: rentPayLinks, idColumn: rentPayLinks.id, tenantColumn: rentPayLinks.businessId,
  changeKind: "rent_pay_link", labelField: "url", identity: ["url"],
  parent: { fact: "propertyId", to: () => PROPERTY as unknown as EntityContract, read: { apart: "a building's rent links are records of their own, read by their own kind" } },
  keptByDoors: { fromNoteId: "kept by the record's own doors (the code that writes it), never passed" },
  facts: {
    // KEPT BY ITS OWN DOORS (BUILD-1031 rule 1B, declared): written by code, never passed by Claude or a form.
    fromNoteId: { ...fact.integer({ label: "from note id", column: rentPayLinks.fromNoteId, unit: "count", describe: "From note id: kept by the record's own doors, never passed." }), ownOf: "its own record's fact (the note this payment link was copied from), not a texting line's" },
    propertyId: fact.ref({ label: "building", column: rentPayLinks.propertyId, to: "property", describe: "The building's #id." }),
    url: fact.text({ label: "link", column: rentPayLinks.url, maxLength: 2000, describe: "The payment link, as he gave it." }),
    current: { ...fact.boolean({ label: "in force", column: rentPayLinks.current, describe: "False once a newer link replaced it." }), ownOf: "its own record's fact (payment link: False once a newer link replaced it)" },
    replacedBy: fact.ref({ label: "replaced by", column: rentPayLinks.replacedBy, to: "rentPayLink", describe: "The link that replaced it." }),
  },
  create: { required: ["propertyId", "url"], forbidden: { replacedBy: "a link is replaced after the newer one is kept" } },
  update: { forbidden: { propertyId: "a link stays on its building", url: "a new link is a new row; the old one is kept", current: "a link is replaced by draft_rent_link", replacedBy: "a link is replaced by draft_rent_link" } },
});
