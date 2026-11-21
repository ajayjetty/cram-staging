/**
 * Real estate's entity contracts and their stores (entity contracts, 10-17), registered through the module
 * (REAL_ESTATE_MODULE.entities). Listing and building first: they failed live (the 518 Brindle Court turn). Then every
 * other deal (tenant rep, buyer rep, management) and who is on a deal (G3.1).
 */
import { entityStore, registerDomainUndo, registerLegacyUndo } from "../../../entities/store";
import { LISTING } from "./listing";
import { PROPERTY } from "./property";
import { NNN_ENTRY, RENT_PAY_LINK, TENANCY, TENANCY_CHARGE, TENANCY_MESSAGE, TENANCY_PAYMENT, TENANCY_PROMISE, TENANCY_RENEWAL } from "./tenancy";
import { REPAIR, REPAIR_FILE, REPAIR_LIMIT, REPAIR_VENDOR_EVENT } from "./repair";
import { DEAL } from "./deal";
import { DEAL_PARTY } from "./dealParty";
import { LEAD, LEAD_NOTE, LEAD_STEP, LEAD_TERM } from "./lead";
import { FOLLOW_UP } from "./followUpRecord";
import { CLIENT_TALK, CLIENT_TALK_ENTRY, CLIENT_TALK_TERM } from "./clientTalkRecord";
import { TEMPLATE, TEMPLATE_BLANK, TEMPLATE_PROPOSED_BLANK } from "./template";
import { LEASE_READ, LEASE_READ_TERM } from "./leaseRecord";
import { DEAL_SHOWING, DEAL_SHOWING_ATTENDEE, DEAL_STAGE_MOVE, DEAL_STATUS_SAID } from "./dealTrack";
import { nullsStated } from "../../../entities/stated";
export { DEAL_SHOWING, DEAL_SHOWING_ATTENDEE, DEAL_STAGE_MOVE, DEAL_STATUS_SAID } from "./dealTrack";
export { LEASE_READ, LEASE_READ_TERM, LEASE_TERM_KINDS, type LeaseTermKind } from "./leaseRecord";
import { UPLOAD } from "../../../entities/horizontal/upload";
export { LEAD, LEAD_NOTE, LEAD_STEP, LEAD_TERM, LEAD_STEPS, LEAD_SOURCES, LEAD_KINDS, type LeadStep, type LeadSource } from "./lead";
export { FOLLOW_UP } from "./followUpRecord";
export { CLIENT_TALK, CLIENT_TALK_ENTRY, CLIENT_TALK_TERM } from "./clientTalkRecord";
import { CLOSING, CLOSING_STEP, CLOSING_STEP_FILE } from "./closing";
import { EXCHANGE, EXCHANGE_ITEM } from "./exchange";
import { SIGNATURES, SIGNATURE_BLOCK, SIGNATURE_WORD } from "./signatures";
import { CARRY, CARRY_ITEM } from "./carry";
export { CLOSING, CLOSING_STEP, CLOSING_STEP_FILE, CLOSING_KINDS, WAITS_ON, type ClosingKind, type WaitsOn } from "./closing";
export { EXCHANGE, EXCHANGE_ITEM, EXCHANGE_OWED_BY, EXCHANGE_SIDES } from "./exchange";
export { SIGNATURES, SIGNATURE_BLOCK, SIGNATURE_WORD } from "./signatures";
export { CARRY, CARRY_ITEM, CARRY_SOURCES } from "./carry";
import { INTAKE, INTAKE_ITEM } from "./intake";
import { REPEAT_JOB } from "./repeatJob";
import { OUR_COMMISSION } from "./ourCommission";
import { MOVE_IN, MOVE_IN_DEDUCTION, MOVE_IN_ITEM } from "./moveIn";
export { MOVE_IN, MOVE_IN_DEDUCTION, MOVE_IN_ITEM } from "./moveIn";
export { INTAKE, INTAKE_ITEM, INTAKE_CLOSED_HOW } from "./intake";
export { REPEAT_JOB } from "./repeatJob";
export { OUR_COMMISSION } from "./ourCommission";
import { LEASING, LEASING_PROSPECT, LEASING_PROSPECT_NOTE, LEASING_SHOWING } from "./leasing";
import { TERMS_ROUND, TERMS_ROUND_CHANGE } from "./termsRound";
export { TERMS_ROUND, TERMS_ROUND_CHANGE, TERM_KEYS, LEASE_TERMS, PURCHASE_TERMS, FIGURE_TERMS, WORD_TERMS, BASIS_TERMS, TERM_LABELS, TERMS_FORM, FIGURES_FORM, FIGURE_FORM, noFieldFor, isTermKey, termFields, type TermKey } from "./termsRound";
import { SEARCH, SEARCH_CHILDREN, SEARCH_FEATURE_NEED, SEARCH_NEED_CLASS, SEARCH_PLACE_RULE, SEARCH_SAY, SEARCH_SAY_FEATURE, SEARCH_SAY_PLACE_RULE } from "./search";
import { SEARCH_RANKING, SEARCH_RANKING_ROW } from "./searchRanking";
export { SEARCH, SEARCH_SAY, SEARCH_SAY_PLACE_RULE, SEARCH_SAY_FEATURE, SEARCH_NEED_CLASS, SEARCH_PLACE_RULE, SEARCH_FEATURE_NEED, SEARCH_STATUSES, NEED_CLASSES, requirementFactsOf, requirementOfFacts, readingOfFacts, columnsOfFacts, listingFilterOf, listingFilterOfNeed, copyOfRequirement, factsOfCopy, readingOfCopy, sameRequirementFacts, type RequirementFacts, type RequirementCopy } from "./search";
export { SEARCH_RANKING, SEARCH_RANKING_ROW } from "./searchRanking";
export { LEASING, LEASING_PROSPECT, LEASING_PROSPECT_NOTE, LEASING_SHOWING, LEASING_STAGES, SHOWING_STATUSES } from "./leasing";

export { LISTING, LISTING_SPEC_FACTS, LISTING_SPEC_FIELDS } from "./listing";
import { COMP, LISTING_CELL, LISTING_SNAPSHOT, MARKET_LISTING } from "./marketListing";
export { COMP, COMP_KINDS, LISTING_FIELDS, LISTING_SNAPSHOT, MARKET_LISTING, type ListingFieldsTyped } from "./marketListing";
export { PROPERTY, PROPERTY_KIND_WORDS } from "./property";
export { NNN_ENTRY, RENT_PAY_LINK, TENANCY, TENANCY_CHARGE, TENANCY_MESSAGE, TENANCY_PAYMENT, TENANCY_PROMISE, TENANCY_RENEWAL } from "./tenancy";
export { REPAIR, REPAIR_LIMIT, REPAIR_FILE, REPAIR_FILE_ROLES, REPAIR_VENDOR_EVENT } from "./repair";
export { DEAL } from "./deal";
export { DEAL_PARTY } from "./dealParty";

export const REAL_ESTATE_ENTITIES = [LISTING, PROPERTY, DEAL, DEAL_PARTY, TENANCY, TENANCY_CHARGE, TENANCY_PROMISE, TENANCY_PAYMENT, TENANCY_MESSAGE, TENANCY_RENEWAL, NNN_ENTRY, RENT_PAY_LINK, REPAIR, REPAIR_LIMIT, INTAKE, INTAKE_ITEM, REPEAT_JOB, OUR_COMMISSION,
  CLOSING, CLOSING_STEP, CLOSING_STEP_FILE, EXCHANGE, EXCHANGE_ITEM, SIGNATURES, SIGNATURE_BLOCK, SIGNATURE_WORD, CARRY, CARRY_ITEM,
  MOVE_IN, MOVE_IN_ITEM, MOVE_IN_DEDUCTION,
  LEAD, LEAD_STEP, LEAD_NOTE, LEAD_TERM, FOLLOW_UP, CLIENT_TALK, CLIENT_TALK_ENTRY, CLIENT_TALK_TERM,
  LEASING, LEASING_PROSPECT, LEASING_PROSPECT_NOTE, LEASING_SHOWING, TERMS_ROUND, MARKET_LISTING, LISTING_SNAPSHOT, COMP,
  SEARCH, SEARCH_RANKING, LISTING_CHECK,
  // His forms (templateDoor.ts), and the files he uploads, named by this trade's own kinds (uploadDoor.ts; 10-18).
  TEMPLATE, UPLOAD,
  // Record kinds of their own since round 3 (10-20; they were described only): an owner's private page address and a
  // tenant texting line. Found by query_records and corrected (held for his yes) by change_record through their stores.
  OWNER_PAGE, TEXTING_LINE];

/**
 * The trade's contracts written through their stores that are no record kind of the doors (G3.15), and its tables described
 * on 10-19 (an owner's page address, a tenant texting line: ownerLinks.ts), registered as the module's `described`.
 */
export const REAL_ESTATE_STORE_ONLY = [WORK_HANDOFF, OWNER_FILE,
  // A client search's says, classes, place rules and named needs, and a kept ranking's rows (0046, 0047): written with their
  // search or ranking only (searchParts.ts, rankingKept.ts), no record kind of their own.
  ...SEARCH_CHILDREN, SEARCH_RANKING_ROW,
  // An upload's whole reading (item 11, 0093): kept by the market report reader, read by a save again.
  UPLOAD_READING,
  // Who has owned each building (roles-1027, 0181): written by the building's op owner only, read in answers.v_contact_roles.
  PROPERTY_OWNER];
import { PROPERTY_OWNER } from "./propertyOwner";
import { UPLOAD_READING } from "./uploadReading";
export { UPLOAD_READING } from "./uploadReading";
export const UPLOAD_READING_STORE = entityStore(UPLOAD_READING as never);
import { OWNER_PAGE, TEXTING_LINE } from "./ownerLinks";
export { OWNER_PAGE, TEXTING_LINE } from "./ownerLinks";
export const REAL_ESTATE_DESCRIBED = [...REAL_ESTATE_STORE_ONLY,
  // Step 6 (10-19): the typed child rows that were JSON lists on a record, each written by its parent's own code.
  TERMS_ROUND_CHANGE, REPAIR_FILE, REPAIR_VENDOR_EVENT, TEMPLATE_BLANK, TEMPLATE_PROPOSED_BLANK, LEASE_READ, LEASE_READ_TERM,
  DEAL_STAGE_MOVE, DEAL_SHOWING, DEAL_SHOWING_ATTENDEE, DEAL_STATUS_SAID, LISTING_CELL,
  // Step 6 (10-19): what a brokerage's document was made from, typed (documentParts.ts; written by documentValues.ts only).
  ...DOCUMENT_PARTS];
import { DOCUMENT_PARTS } from "./documentParts";
// G3.15b: the brokerage's kept facts that were JSON in notes rows, typed (teamWork.ts): who holds what, an owner's terms, a
// listing broker's answers. Written by their own doors (teamStore.ts, ownerStore.ts, brokerAnswers.ts), no record kind.
import { LISTING_CHECK, OWNER_FILE, WORK_HANDOFF } from "./teamWork";
export { WORK_HANDOFF, OWNER_FILE, LISTING_CHECK, WORK_HANDOFF_STORE, OWNER_FILE_STORE, LISTING_CHECK_STORE, WORK_KINDS, AVAILABLE, RATE_BASES } from "./teamWork";
export { TEMPLATE, TEMPLATE_BLANK, TEMPLATE_PROPOSED_BLANK, TEMPLATE_STORE } from "./template";

/**
 * A ROUND OF TERMS (G3.10): one store, the only writer of dealTerms. dealTerms.ts composes it (a new round, a later round
 * overtaking it, settle, accept, withdraw, who said it, a figure corrected, its acceptance day, a merge moving it).
 */
export const TERMS_STORE = entityStore(TERMS_ROUND);

/**
 * HIS MARKET (G3.14b): a listing his files hold, what each file stated of it, and a comp. Written only by the imports
 * (listingsTable.ts, compsStore.ts) and a listing's own doors (set aside, its point on the map); read by every reader.
 */
export const MARKET_LISTING_STORE = entityStore(MARKET_LISTING);
export const LISTING_SNAPSHOT_STORE = entityStore(LISTING_SNAPSHOT);
export const COMP_STORE = entityStore(COMP);

/**
 * A vacancy being leased, its prospects, their notes and their showings (G3.5 R2): one store per table, the vacancy
 * versioned, every write checked, scoped and logged in one transaction with the task that carries it. leasingStore.ts
 * composes them; nothing else writes those tables.
 */
/**
 * A client's search and the ranking kept for it (G3.11): every write through these, by the doors in scoreWork.ts and
 * rankingKept.ts; the requirement as it stands is worked out from the says in the same write.
 */
export const SEARCH_STORE = entityStore(SEARCH);
export const SEARCH_RANKING_STORE = entityStore(SEARCH_RANKING);
export const SEARCH_SAY_STORE = entityStore(SEARCH_SAY);
export const SEARCH_SAY_PLACE_RULE_STORE = entityStore(SEARCH_SAY_PLACE_RULE);
export const SEARCH_SAY_FEATURE_STORE = entityStore(SEARCH_SAY_FEATURE);
export const SEARCH_NEED_CLASS_STORE = entityStore(SEARCH_NEED_CLASS);
export const SEARCH_PLACE_RULE_STORE = entityStore(SEARCH_PLACE_RULE);
export const SEARCH_FEATURE_NEED_STORE = entityStore(SEARCH_FEATURE_NEED);
export const SEARCH_RANKING_ROW_STORE = entityStore(SEARCH_RANKING_ROW);

export const LEASING_STORE = entityStore(LEASING);
export const LEASING_PROSPECT_STORE = entityStore(LEASING_PROSPECT);
export const LEASING_PROSPECT_NOTE_STORE = entityStore(LEASING_PROSPECT_NOTE);
export const LEASING_SHOWING_STORE = entityStore(LEASING_SHOWING);

/**
 * A lead and its steps, notes and agreement terms; a client's follow-up after the close; what he and his client said on a
 * deal, its exchanges and their terms (G3.5 R1): one store per table, each parent versioned, every write checked, scoped
 * and logged in one transaction with the task that carries it. leadStore.ts, followUp.ts and clientTalk.ts compose them.
 */
export const LEAD_STORE = entityStore(LEAD);
export const LEAD_STEP_STORE = entityStore(LEAD_STEP);
export const LEAD_NOTE_STORE = entityStore(LEAD_NOTE);
export const LEAD_TERM_STORE = entityStore(LEAD_TERM);
export const FOLLOW_UP_STORE = entityStore(FOLLOW_UP);
export const CLIENT_TALK_STORE = entityStore(CLIENT_TALK);
export const CLIENT_TALK_ENTRY_STORE = entityStore(CLIENT_TALK_ENTRY);
export const CLIENT_TALK_TERM_STORE = entityStore(CLIENT_TALK_TERM);

/**
 * A closing, what moved between the parties, the signatures and the old lists to carry (G3.5 R3): one store per table,
 * each record versioned, every write checked, scoped and logged in one transaction with the task that carries it.
 * closingStore.ts, exchangeStore.ts and signatureStore.ts compose them; carryList.ts only reads.
 */
export const CLOSING_STORE = entityStore(CLOSING);
export const CLOSING_STEP_STORE = entityStore(CLOSING_STEP);
export const CLOSING_STEP_FILE_STORE = entityStore(CLOSING_STEP_FILE);
export const EXCHANGE_STORE = entityStore(EXCHANGE);
export const EXCHANGE_ITEM_STORE = entityStore(EXCHANGE_ITEM);
export const SIGNATURES_STORE = entityStore(SIGNATURES);
export const SIGNATURE_BLOCK_STORE = entityStore(SIGNATURE_BLOCK);
export const SIGNATURE_WORD_STORE = entityStore(SIGNATURE_WORD);
export const CARRY_STORE = entityStore(CARRY);
export const CARRY_ITEM_STORE = entityStore(CARRY_ITEM);

/** The listing's store: its facts on deals, checked, scoped, written with their change logged in one transaction. */
export const LISTING_STORE = entityStore(LISTING);
/** The building's store, the same way on properties. */
export const PROPERTY_STORE = entityStore(PROPERTY);

/**
 * The tenancy's store and one per list (G3.2): every write of a tenant's facts and lists, checked, scoped, versioned (the
 * g11 guard) and logged in one transaction. tenancyFacts.ts saveTenancy composes them; nothing else writes those tables.
 */
export const TENANCY_STORE = entityStore(TENANCY);
export const TENANCY_CHARGE_STORE = entityStore(TENANCY_CHARGE);
export const TENANCY_PROMISE_STORE = entityStore(TENANCY_PROMISE);
export const TENANCY_PAYMENT_STORE = entityStore(TENANCY_PAYMENT);
export const TENANCY_MESSAGE_STORE = entityStore(TENANCY_MESSAGE);
export const TENANCY_RENEWAL_STORE = entityStore(TENANCY_RENEWAL);
/** A building's NNN figures and its payment link (tenancy family, G3.2): the same way, each on its own store. */
export const NNN_ENTRY_STORE = entityStore(NNN_ENTRY);
export const RENT_PAY_LINK_STORE = entityStore(RENT_PAY_LINK);

/**
 * The repair's store (G3.3): every write of a repair's facts (logged, corrected, the vendor, the day, the quote and who
 * approved it, the cost, the vendor's page, the owner's answer, its status on his list), checked, scoped, versioned (three
 * writers: chat, the vendor's page, the owner's page) and logged in one transaction. repairStore.ts composes it; nothing
 * else writes `repairs`.
 */
export const REPAIR_STORE = entityStore(REPAIR);
/** The account's own repair approval limit, on its business row (repairLimit.ts): written by this store only. */
export const REPAIR_LIMIT_STORE = entityStore(REPAIR_LIMIT);

/**
 * A move-in or a unit turn, its checklist and its deposit's deductions (G3.5 R4): every write through these stores, the
 * record's version the guard for all three, in one transaction with the record's task (moveInStore.ts composes them;
 * nothing else writes them).
 */
export const MOVE_IN_STORE = entityStore(MOVE_IN);
export const MOVE_IN_ITEM_STORE = entityStore(MOVE_IN_ITEM);
export const MOVE_IN_DEDUCTION_STORE = entityStore(MOVE_IN_DEDUCTION);

/**
 * A listing's list of what to collect and its items (G3.5 R5): every write through these stores, the list's version the
 * guard for both, in one transaction with the list's task (listingIntake.ts composes them; nothing else writes them).
 */
export const INTAKE_STORE = entityStore(INTAKE);
export const INTAKE_ITEM_STORE = entityStore(INTAKE_ITEM);
/** A repeat job (G3.5 R5; repairRules.ts, entities/repairOps.ts): made with its task, its next day moved on by the hourly tick's versioned claim. */
export const REPEAT_JOB_STORE = entityStore(REPEAT_JOB);
/** His own commission on a deal, private (G3.5 R5; ourCommission.ts): one row per deal, written by this store only. */
export const OUR_COMMISSION_STORE = entityStore(OUR_COMMISSION);

/**
 * A TENANCY OR A BUILDING MOVED BY A MERGE OF TWO CONTACTS (G3.4, contactMoves.ts) is not put back alone: the merge is not
 * undone from chat (entities/horizontal), and its tenant or owner put back on the merged-away contact would point at a
 * contact that is off the list.
 */
for (const kind of [TENANCY.changeKind, PROPERTY.changeKind]) {
  registerDomainUndo(kind, ["merge_contact"], async () =>
    ({ said: "That came with a merge of two contacts, and a merge is not taken back from chat. Nothing was changed.", undone: false }));
}

/** A listing's typed facts from a deal row already read, for a reader (the deal's status view, the flyer, the listing page). Pure. */
export const listingFacts = (row: Record<string, unknown>) => LISTING.project(row);
/** Every other deal's store (tenant rep, buyer rep, management): its facts on deals, the same way. */
export const DEAL_STORE = entityStore(DEAL);
/** Who is on a deal: dealParties, the same way; a party may be taken off (DEAL_PARTY.removable). */
export const DEAL_PARTY_STORE = entityStore(DEAL_PARTY);
/** The deal's own store for a deal row (or the values it would have): the listing's for a listing, else every other deal's. Pure. */
export const storeForDeal = (row: Record<string, unknown>) => (LISTING.covers(row) ? LISTING_STORE : DEAL_STORE);

/** A building's typed facts from a row already read. Pure. */
export const propertyFacts = (row: Record<string, unknown>) => PROPERTY.project(row);

// A DEAL'S DOMAIN CHANGES (a stage, a close, a kind, an archive, a merge) are put back by the deal description's own undo,
// registered beside its operations (dealOps.ts).

/**
 * A LEASE CHANGE PUT BACK WITH ITS REMINDERS (the realtor's #3762; G3.2: the old lease record kind and its log are deleted).
 * lease_terms writes the lease record through the tenancy's store under op "lease_terms", the reminders it made, moved or
 * retired riding on the line (StoreCtx.undoState). "undo change #N" puts each field back through the store and the
 * reminders back as they were (leaseTerms.ts remindersBack), in one transaction, logged as its undo.
 */
registerDomainUndo(TENANCY.changeKind, ["lease_terms", "lease_dated"], async (businessId, ch) => {
  const fields = Object.keys(ch.before).filter((k) => TENANCY.fields[k]);
  const undo = (ch.before.$undo ?? {}) as { reminders?: unknown; lease?: unknown };
  const touched = undo.reminders;
  // The lease as read before the change, kept on the line (its own typed rows since step 6; null: none was kept).
  const lease = "lease" in undo;
  if (!fields.length && !lease && !(Array.isArray(touched) && touched.length)) return { said: "That change has nothing to put back. Nothing was changed.", undone: false };
  // The lease's fields back through the store (none when the read moved only reminders), the lease as read, then the reminders.
  const { inOneTransaction } = await import("../../../tenant");
  const w = await inOneTransaction(businessId, async () => {
    const put = fields.length
      ? await TENANCY_STORE.update(businessId, ch.recordId, Object.fromEntries(fields.map((f) => [f, ch.before[f] ?? null])), { clear: fields.filter((f) => ch.before[f] == null), domain: true, op: ch.op })
      : await TENANCY_STORE.get(businessId, ch.recordId).then((p) => (p ? { ok: true as const, after: p } : { ok: false as const, refused: "That tenancy is not on file any more. Nothing was changed." }));
    if (put.ok && lease) await (await import("../leaseRecordStore")).writeLeaseRecord(businessId, "tenancy", ch.recordId, (undo.lease ?? null) as never);
    return put;
  });
  if (!w.ok) return { said: w.refused, undone: false };
  const back = Array.isArray(touched) && touched.length ? await (await import("../leaseTerms")).remindersBack(businessId, touched as never) : [];
  return { said: `Undone. **${w.after.label}'s lease** is back as it was before that change.${back.length ? ` Reminders: ${back.join("; ")}.` : ""}`, undone: true };
});

/**
 * A CLIENT'S LEASE AS READ PUT BACK (step 6, 10-19): lease_terms writes a client's lease on the follow-up's own row as its
 * typed rows (followUpRules.ts savePlan, op "lease_terms"), what it was on the line ($undo.lease). "undo change #N" puts
 * back each fact of the follow-up that moved with it, then the lease as it was.
 */
registerDomainUndo(FOLLOW_UP.changeKind, ["lease_terms"], async (businessId, ch) => {
  const fields = Object.keys(ch.before).filter((k) => FOLLOW_UP.fields[k]);
  const undo = (ch.before.$undo ?? {}) as { lease?: unknown };
  if (!("lease" in undo)) return { said: "That change has nothing to put back. Nothing was changed.", undone: false };
  const { inOneTransaction } = await import("../../../tenant");
  const w = await inOneTransaction(businessId, async () => {
    const put = fields.length
      ? await FOLLOW_UP_STORE.update(businessId, ch.recordId, Object.fromEntries(fields.map((f) => [f, ch.before[f] ?? null])), { clear: fields.filter((f) => ch.before[f] == null), domain: true, op: "lease_terms" })
      : await FOLLOW_UP_STORE.get(businessId, ch.recordId).then((p) => (p ? { ok: true as const, after: p } : { ok: false as const, refused: "That follow-up is not on file any more. Nothing was changed." }));
    if (put.ok) await (await import("../leaseRecordStore")).writeLeaseRecord(businessId, "followUp", ch.recordId, (undo.lease ?? null) as never);
    return put;
  });
  if (!w.ok) return { said: w.refused, undone: false };
  return { said: `Undone. **${w.after.label}'s lease** is back as it was before that change.`, undone: true };
});

/**
 * THE OLD "lease" LINES STAY UNDOABLE (G3.2; the deleted records.ts lease record kind wrote them, op "recorded", with the
 * whole lease record before the change: tenant, start, end, rent, status, the lease file, the typed days and rent once they
 * were kept, the kept terms as text, and the reminders it touched). Their undo puts that record back through the tenancy's
 * store, the reminders back as they were (leaseTerms.ts remindersBack), as this line's undo.
 */
registerLegacyUndo("lease", {
  contract: TENANCY, label: "lease record",
  undo: async (businessId, ch) => {
    if (ch.op !== "recorded") return { said: "That change cannot be undone from chat. Nothing was changed.", undone: false };
    const was = ch.before;
    const str = (v: unknown) => (v == null || v === "" ? null : String(v));
    const parsed = (v: unknown): unknown => { if (v == null) return null; try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return undefined; } };
    const terms = parsed(was.kept);
    if (terms === undefined) return { said: "That change's lease record could not be read back, so nothing was changed.", undone: false };
    const patch: Record<string, unknown> = {
      // The typed values only: the text copies of the days and the rent are gone (0084).
      leaseDocumentId: was.leaseDocumentId == null ? null : Number(was.leaseDocumentId),
      // A line logged before the typed values were kept has none of them: those are left as they are.
      ...("startOn" in was ? { leaseStartOn: str(was.startOn), leaseEndOn: str(was.endOn), rentMonthly: was.rentMonthly == null ? null : Number(was.rentMonthly) } : {}),
      ...(was.status ? { status: String(was.status) } : {}),
    };
    // The kept terms back as the lease as read, its own typed rows (step 6), with the tenancy's fields, in one transaction.
    const { inOneTransaction } = await import("../../../tenant");
    const w = await inOneTransaction(businessId, async () => {
      const put = await TENANCY_STORE.update(businessId, ch.recordId, patch, { domain: true, op: "lease_terms", clear: nullsStated(patch) });
      if (put.ok) await (await import("../leaseRecordStore")).writeLeaseRecord(businessId, "tenancy", ch.recordId, (terms ?? null) as never);
      return put;
    });
    if (!w.ok) return { said: w.refused, undone: false };
    const touched = parsed(was.reminders);
    const back = Array.isArray(touched) && touched.length ? await (await import("../leaseTerms")).remindersBack(businessId, touched as never) : [];
    return { said: `Undone. **${w.after.label}'s lease** is back as it was before that change.${back.length ? ` Reminders: ${back.join("; ")}.` : ""}`, undone: true };
  },
});

/**
 * A REPAIR'S STATUS PUT BACK (G3.3): the status is its task's on his list; the store's status door logged the change on the
 * repair with the task's status before it. "undo change #N" puts that status back on the task, as this change's undo.
 */
registerDomainUndo(REPAIR.changeKind, ["status"], async (businessId, ch) => {
  const was = ((ch.before.$undo ?? {}) as { taskStatus?: { from?: unknown } }).taskStatus?.from;
  const p = await REPAIR_STORE.get(businessId, ch.recordId);
  if (!p) return { said: "That repair is not on file any more. Nothing was changed.", undone: false };
  if (typeof was !== "string" || !was) return { said: "That change has nothing to put back. Nothing was changed.", undone: false };
  const back = await (await import("../repairStore")).putTaskStatusBack(businessId, Number(p.facts.taskId), was);
  if (!back) return { said: "That repair's place on your list is not on file any more. Nothing was changed.", undone: false };
  const said: Record<string, string> = { pending: "open", in_progress: "dispatched", done: "done" };
  return { said: `Undone. **${p.label}** is ${said[was] ?? "back as it was"} again.`, undone: true };
});
