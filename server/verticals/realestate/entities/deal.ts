/**
 * EVERY DEAL THAT IS NO LISTING, ONE CONTRACT (G3.1, 10-17; the owner's migration rule: a tenant rep, buyer rep or
 * management deal was written by its columns and logged by an old diff of the book, apart from the listings' store).
 *
 * ONE CONTRACT FOR THE THREE KINDS, NOT ONE EACH: a tenant rep, a buyer rep and a management deal keep the same facts in
 * the same columns of deals (its kind, name, stage, building, suite, space size, where it came from, the consent day, how
 * it ended, his notes). What differs between them is which stages each kind takes (deals.ts STAGES), a rule of the record
 * below, and the client's role (deals.ts CLIENT_ROLE), a rule of the doors. A listing is its own contract (listing.ts)
 * because its facts differ: an asking, an available-from day, agreement days and specs are a listing's alone, and on
 * these deals they are no fact at all (a write of one is refused, named). The facts both have are declared once
 * (dealShared.ts).
 *
 * There is no client search on a deal's row: a search names the deal it is for by its own dealId (searches.dealId, the
 * client searches' contract in G3.11).
 */
import { sql, type SQL } from "drizzle-orm";
import { DEAL_KIND_LIST, isEndedStage, LEGACY_STAGE_WORDS, STAGE_WORDS, stageLabel, stageNow } from "../../../../shared/dealStage";
import { deals } from "../../../../drizzle/schema";
import { defineEntity } from "../../../entities/defineEntity";
import { fact } from "../../../entities/facts";
import { DATE_PRECISIONS, PERIOD_DAY_RULE, writeDay } from "../../../entities/datePrecision";

/** Today in his time zone, YYYY-MM-DD, as the store set it for this write (plan 11-02, step 9): the day a period day was said (L65). */
const todayIso = () => writeDay();
import { DEAL_SHARED_FACTS } from "./dealShared";
import { DEAL_NEXT_STEP_READS } from "./dealNextStep";
import { DEAL_OUTCOMES, DEAL_SIDES, DEAL_STAGES, DEFAULT_SIDE, OTHER_DEAL_KINDS, STAGES } from "./vocabularies";
import { dealSizeNow } from "../../../entities/follows";

const said = (v: unknown) => String(v ?? "").split("_").join(" ");

/** The units a client's cap on yearly rent increases is kept in: a round's yearly increase's own (termsRound.ts STORED_UNITS), the ones a step takes. */
export const INCREASE_CAP_UNITS = ["percent", "usd_per_sf", "usd_per_sf_month", "usd_per_sf_year"] as const;

/** Every fact of a deal but his notes, declared once; the notes may hold none of them. */
const DEAL_OWN_FACTS = {
  // THE ORDER IS THE DEFAULT READ (L94, 10-23): a deal read with no select gives its first twelve facts and its links
  // (queryRecords.ts), so what his client needs (the day, the cap on yearly increases) is among them; the off-market day,
  // rarer and said in the deal's status, is read when asked for. Its source contact is a link, read always.
  kind: fact.enum({ label: "kind of deal", column: deals.kind, vocabulary: OTHER_DEAL_KINDS, describe: "tenant_rep, buyer_rep or management." }),
  title: fact.text({ label: "name", column: deals.title, maxLength: 240, describe: "The deal's name: the client, or the building it is on. Join the client and the building with a comma, never a dash." }),
  stage: { ...fact.enum({ label: "stage", column: deals.stage, vocabulary: DEAL_STAGES, describe: "Where the deal is in its kind's stages." }), ownOf: "the deal's stage now; a move's stage is the step it moved to then, and a leasing prospect's stage is the prospect's own" },
  // ITS SPACE LEASED OR TAKEN OFF THE MARKET, ON EVERY CARD OF THE DEAL (the owner 10-24: Copperleaf's deal on 610B, leased to another
  // client, showed only "negotiating"): the typed flag spaceGone.ts writes (0127), said beside the stage. Never changed by hand.
  spaceGoneAs: fact.enum({ label: "its space", column: deals.spaceGoneAs, vocabulary: ["leased", "not_available"] as const, said: { leased: "leased", not_available: "no longer available" },
    describe: "Set when the space this deal is on was leased or taken off the market (to this client or another): leased, or not_available. Marked by the signing or op space_leased, never by hand." }),
  propertyId: DEAL_SHARED_FACTS.propertyId,
  suite: DEAL_SHARED_FACTS.suite,
  spaceSf: DEAL_SHARED_FACTS.spaceSf,
  // The listing on the market it was opened on, by a real foreign key (migration 0071).
  marketListingId: fact.ref({ label: "listing", column: deals.marketListingId, to: "market_listing", describe: "The listing on the market this tenant or buyer rep deal is on, by its #id." }),
  outcome: fact.enum({ label: "outcome", column: deals.outcome, vocabulary: DEAL_OUTCOMES, describe: "How the deal ended or left the book: won, lost, or withdrawn (archived)." }),
  // THE DAY THE CLIENT NEEDS THE SPACE BY, TYPED (L91, 0141): the deal's status compares it in SQL with the day its space is available.
  clientNeedsBy: fact.date({ ahead: true, label: "client needs it by", short: "needed by", column: deals.clientNeedsBy, precision: deals.clientNeedsByPrecision, describe: `The day his client needs the deal's space by, YYYY-MM-DD ("they need the space by December 1" is that day). ${PERIOD_DAY_RULE}` }),
  // HOW EXACT IT WAS SAID, AND WHEN (L65, 0172): said with the day ("June 2027 (said Oct 25)"); the day he said it is set by the record.
  clientNeedsByPrecision: fact.enum({ label: "needed by, exact to", column: deals.clientNeedsByPrecision, vocabulary: DATE_PRECISIONS, describe: "How exact the day the client needs it by was said: day, month, season, quarter or year. Pass it with clientNeedsBy whenever he did not give a day." }),
  clientNeedsBySaidOn: fact.date({ label: "needed by, said on", column: deals.clientNeedsBySaidOn, precision: deals.clientNeedsBySaidOnPrecision, describe: "The day he said when the client needs it by: kept by the record when that day is written, never passed." }),
  // HIS WORDS FOR IT, AND WHETHER IT IS STILL TO BE MADE A DAY (0182, the owner 10-28): the words as he said them, passed by Claude with the day;
  // the confirm flag kept by the record with the day (true while it is a period).
  clientNeedsBySaid: fact.text({ label: "needed by, as said", column: deals.clientNeedsBySaid, maxLength: 200, describe: "His words for when the client needs it by, exactly as he said them (\"next June\", \"end of Q1\", \"in two weeks\"), passed with clientNeedsBy." }),
  clientNeedsByConfirm: fact.boolean({ label: "needed by, to confirm", column: deals.clientNeedsByConfirm, describe: "True while the day the client needs it by is a period still to be made a day: kept by the record, never passed." }),
  // THE MOST THE CLIENT WILL TAKE ON A YEARLY RENT INCREASE, TYPED (L94, 0142): the figure and its unit, in the units a round's yearly
  // increase is kept in (dealTerms.annualIncreaseValue/Unit), so the deal's status compares the two in SQL.
  clientIncreaseCap: fact.money({
    label: "client's cap on yearly increases", columns: { value: deals.clientIncreaseCapValue, unit: deals.clientIncreaseCapUnit },
    units: INCREASE_CAP_UNITS, min: 0, describe: "The most his client will take on a yearly rent increase, as he said it.",
    say: { value: "The cap, a number: \"a 3% cap on annual increases\" is 3.", unit: "percent for a percentage; usd_per_sf, usd_per_sf_month or usd_per_sf_year for a dollar step per square foot." },
  }),
  leaseStartsOn: DEAL_SHARED_FACTS.leaseStartsOn,
  sourceKind: DEAL_SHARED_FACTS.sourceKind,
  consentedOn: DEAL_SHARED_FACTS.consentedOn,
  offMarketOn: DEAL_SHARED_FACTS.offMarketOn,
  sourceContactId: DEAL_SHARED_FACTS.sourceContactId,
};

/**
 * WHAT THE DEAL'S OWN OPS KEEP ON IT, DECLARED (build-1031 Rule 1D: every column of a record's table is declared once). Each is kept by
 * the op or the store named in its line (keptByDoors): Claude reads it in the complete read and never sets it.
 */
const DEAL_KEPT_FACTS = {
  side: { ...fact.enum({ label: "our side", column: deals.side, vocabulary: DEAL_SIDES, describe: "Whose side we are on: follows the deal's kind (op set_kind)." }), ownOf: "whose side we are on in this deal; a statement line's side is whether it is income or expense" },
  archivedAt: fact.datetime({ label: "archived", column: deals.archivedAt, describe: "When the deal was archived, out of the book (op archive); none: in the book." }),
  deletedAt: fact.datetime({ label: "deleted", column: deals.deletedAt, describe: "When the deal was deleted from chat (kept, marked; undo clears it); none: not deleted." }),
  openedAt: fact.datetime({ label: "opened", column: deals.openedAt, describe: "When the deal was opened." }),
  closedAt: fact.datetime({ label: "closed", column: deals.closedAt, describe: "When the deal was closed (op close); none: still open." }),
  spaceGoneOn: fact.date({ label: "its space gone on", column: deals.spaceGoneOn, precision: deals.spaceGoneOnPrecision, describe: "The day its space was leased or taken off the market, with spaceGoneAs (the signing, or op space_leased)." }),
  spaceGoneListingId: fact.ref({ label: "the listing whose space went", column: deals.spaceGoneListingId, to: "market_listing", describe: "The listing on the market whose space went, by its #id, with spaceGoneAs." }),
  onSiteAt: fact.datetime({ label: "on his site since", column: deals.onSiteAt, describe: "When he said yes to show this listing of his own on his site; none: not shown." }),
  onSiteBy: fact.integer({ label: "put on his site by", column: deals.onSiteBy, unit: "count", min: 1, describe: "The login that said yes to show it on his site, by its id." }),
  showRentOnSite: fact.boolean({ label: "rent shown on his site", column: deals.showRentOnSite, describe: "His switch to show the asking rent on the listing's page; off: the page says Contact for rate." }),
  assignedTo: fact.integer({ label: "with", column: deals.assignedTo, unit: "count", min: 1, describe: "The login on the account who has this deal, by its id; none: the account's owner has it." }),
  trackStage: fact.text({ label: "step on its stage list", column: deals.trackStage, maxLength: 32, describe: "The step the deal is at on its kind's stage list (dealTrackStore.ts)." }),
  trackClosedFrom: fact.text({ label: "closed from", column: deals.trackClosedFrom, maxLength: 20, describe: "The step it was closed from (dealTrackStore.ts)." }),
  agreementReadUploadId: fact.ref({ label: "agreement read", column: deals.agreementReadUploadId, to: "document", describe: "The full agreement read against the agreed terms, by its upload's #id (dealTrackStore.ts)." }),
  agreementReadFileName: fact.text({ label: "agreement file", column: deals.agreementReadFileName, maxLength: Number.MAX_SAFE_INTEGER, describe: "That agreement's file name, as uploaded." }),
  agreementReadAt: fact.datetime({ label: "agreement read at", column: deals.agreementReadAt, describe: "When that agreement was read." }),
  agreementReadScanned: fact.boolean({ label: "agreement was a scan", column: deals.agreementReadScanned, describe: "That agreement was a scan." }),
  statusSaid: fact.words({ label: "his status", column: deals.statusSaid, maxLength: Number.MAX_SAFE_INTEGER, notFor: [], describe: "His status for the deal, in his words (dealTrackStore.ts); earlier ones are its status history." }),
  statusSaidAt: fact.datetime({ label: "his status said", column: deals.statusSaidAt, describe: "When he said that status." }),
  letDealId: fact.ref({ label: "let by the deal", column: deals.letDealId, to: "deal", describe: "On a listing: the deal that let its space, by its #id (the signing)." }),
  tiedListingId: fact.ref({ label: "on the listing", column: deals.tiedListingId, to: "listing", describe: "The listing of his own a signing ties this deal to, by its #id." }),
  lostToDealId: fact.ref({ label: "lost to the deal", column: deals.lostToDealId, to: "deal", describe: "The deal a signing lost this one's space to, by its #id." }),
  titleFrom: fact.text({ label: "name made from", column: deals.titleFrom, maxLength: 16, describe: "What the deal's name is made from (client_area: its client and area until it has an address)." }),
  titleFollowedFrom: fact.text({ label: "earlier name", column: deals.titleFollowedFrom, maxLength: Number.MAX_SAFE_INTEGER, describe: "The name before it last followed its address." }),
  titleFollowedTo: fact.text({ label: "name followed to", column: deals.titleFollowedTo, maxLength: Number.MAX_SAFE_INTEGER, describe: "The name it took when it last followed its address." }),
  titleFollowedAt: fact.datetime({ label: "name followed at", column: deals.titleFollowedAt, describe: "When its name last followed its address." }),
};

export const DEAL = defineEntity({
  name: "deal",
  label: "deal",
  owner: "realestate",
  table: deals,
  version: deals.version,
  // RC1, the owner 10-23: no copies. The space's size as the listing on the market it is on holds it, by its #id (deals.marketListingId), unless one was said for the deal itself.
  follows: { spaceSf: dealSizeNow(deals.spaceSf, deals.marketListingId, deals.businessId) },
  // ITS NEXT STEP, READ BY ITS #ID (Flow 11, 10-23; dealNextStep.ts, the one rule): the soonest open step or upcoming booking.
  reads: DEAL_NEXT_STEP_READS,
  idColumn: deals.id,
  tenantColumn: deals.businessId,
  scope: { column: deals.kind, values: OTHER_DEAL_KINDS },
  changeKind: "deal_facts",
  // A deal's outcome follows its one stage (L29): said on a change card by the stage alone.
  cardLeavesOut: ["outcome"],
  labelField: "title", identity: ["title"],
  facts: {
    ...DEAL_OWN_FACTS,
    ...DEAL_KEPT_FACTS,
    // His notes on the deal, as words. The column is text with no length; no length is put on it here (rule 1). The facts they
    // may never hold are every fact above, each kept in its own field (the contract's own names, never a second list).
    notes: fact.words({ label: "notes", column: deals.notes, maxLength: Number.MAX_SAFE_INTEGER, notFor: Object.keys(DEAL_OWN_FACTS),
      describe: "His words about the deal that are no fact above: never a size, a day, a stage or a figure." }),
  },
  // Kept and read by nothing (build-1031 Rule 1D): the old JSON values migration 0052 moved into typed columns and rows, and the stage 0119 replaced, kept as history.
  unread: [deals.specs, deals.stageTrackJson, deals.stageBefore0119],
  keptByDoors: Object.fromEntries(Object.keys(DEAL_KEPT_FACTS).map((k) => [k, "kept by the deal's own op or store, never passed"])),
  create: {
    required: ["kind", "title"],
    forbidden: { outcome: "a deal is opened in play; it is closed by change_record op close, or archived by op archive", offMarketOn: "marked by change_record op off_market", spaceGoneAs: "marked when its space is leased or taken off the market, never by hand", clientNeedsBySaidOn: "kept by the record on the day it is written", clientNeedsByConfirm: "kept by the record with the day" },
    derive: (f) => ({ side: DEFAULT_SIDE[f.kind as keyof typeof DEFAULT_SIDE], ...(f.clientNeedsBy ? { clientNeedsBySaidOn: todayIso() } : {}) }),
  },
  update: {
    forbidden: {
      // The client's cap on yearly increases is a deal term, saved with save_round (one path).
      clientIncreaseCap: "saved with save_round, as a term of the round",
      kind: "a deal's kind changes by change_record op set_kind, which moves its side and its client with it",
      stage: "a stage moves by change_record op set_stage or op close, with the rules of its stages",
      outcome: "a deal is closed by change_record op close, and archived or brought back by op archive and op restore",
      offMarketOn: "marked by change_record op off_market, with every deal on its listing and its documents",
      spaceGoneAs: "marked when its space is leased or taken off the market (the signing, or change_record op space_leased), never by hand",
      clientNeedsBySaidOn: "kept by the record on the day the day it needs the space by is written",
      clientNeedsByConfirm: "kept by the record with the day it needs the space by",
    },
    // The side we are on follows the kind (deals.ts kindChange), on a kind change and on its undo.
    derive: (f, changed) => ({
      ...(changed.indexOf("kind") >= 0 && f.kind ? { side: DEFAULT_SIDE[f.kind as keyof typeof DEFAULT_SIDE] } : {}),
      // The day it was said moves with the day (L65); a new day passed with no precision is a day, never the period kept before.
      // Unless the write states the day it was said itself (an undo puts back the one on its change's line).
      ...((changed.indexOf("clientNeedsBy") >= 0 || changed.indexOf("clientNeedsByPrecision") >= 0) && changed.indexOf("clientNeedsBySaidOn") < 0 ? { clientNeedsBySaidOn: todayIso() } : {}),
      ...(changed.indexOf("clientNeedsBy") >= 0 && changed.indexOf("clientNeedsByPrecision") < 0 ? { clientNeedsByPrecision: null } : {}),
    }),
  },
  search: {
    exclude: {
      // #3820 (phase 1): a space-size search with no kind named is a search of listings; with these kinds named it runs on
      // the same column through the listing's filter (query_records on kind deal), so a second filter of the same name is not made here.
      spaceSf: "a space-size search names the kinds; with none named it is a listing search (#3820)",
    },
  },
  rules: [
    // Each kind has its own stages (deals.ts STAGES): a management engagement is never "under contract".
    (f, c) => {
      if (!c.touched("stage", "kind") || !f.kind || !f.stage) return null;
      const stages: readonly string[] = STAGES[f.kind as keyof typeof STAGES] ?? [];
      return stages.indexOf(String(f.stage)) >= 0 ? null : `${stageLabel(String(f.kind), String(f.stage))} is not a stage a ${said(f.kind)} deal has; its stages are ${stages.map((x) => stageLabel(String(f.kind), x)).join(", ")}.`;
    },
  ],
});

// ── Open, and on his books: ONE DEFINITION, THE DEAL RECORD'S (item 2.8 section 10; owner, MASTER "11-03 night, 7") ─────────────

/** What a deal needs for these two questions: its kind and stored stage, how it ended, its archive and delete marks. Each is required,
 * so a row that does not carry one is a type error, never read as on the books. */
type DealStanding = { kind: string | null; stage: string | null; outcome: string | null; archivedAt: Date | string | null; deletedAt: Date | string | null };

/** ON HIS BOOKS: not archived (its own mark, or the outcome "withdrawn" it was stored as before 0119) and not deleted. Pure. */
export const dealInBook = (d: Pick<DealStanding, "outcome" | "archivedAt" | "deletedAt">): boolean => d.outcome !== "withdrawn" && d.archivedAt == null && d.deletedAt == null;

/**
 * OPEN: on his books, and its stage not ended as the stage it is (shared/dealStage.ts stageNow; rule 18): a management deal stored
 * "closed" before 0119 is active, so it is open; "ended" on another kind is lost. Pure.
 */
/** ENDED: won, lost or ended, as the stage it is (stageNow). Pure. */
export const dealEnded = (d: Pick<DealStanding, "kind" | "stage">): boolean => isEndedStage(stageNow(d.kind, d.stage));

export const dealOpen = (d: DealStanding): boolean => dealInBook(d) && !dealEnded(d);

/** The five columns the two questions read, as SQL, whatever table or alias holds them. */
export type DealColumns = (column: "kind" | "stage" | "outcome" | "archivedAt" | "deletedAt") => SQL;

/** dealInBook, as SQL on the columns given. */
function dealInBookSql(col: DealColumns): SQL {
  return sql`(coalesce(${col("outcome")}::text, '') <> 'withdrawn' and ${col("archivedAt")} is null and ${col("deletedAt")} is null)`;
}

/**
 * EVERY (KIND, STORED STAGE) PAIR stageNow READS AS ENDED, generated by asking it of every kind and every word it knows (each kind's
 * list, and the words stored before 0119). A kind it does not know it reads as a tenant rep; a word it does not know, as open.
 */
export const ENDED_PAIRS: ReadonlyArray<readonly [string, string]> = DEAL_KIND_LIST.flatMap((k) =>
  [...STAGE_WORDS, ...LEGACY_STAGE_WORDS].filter((w) => isEndedStage(stageNow(k, w))).map((w) => [k, w] as const));

/** dealOpen, as SQL on the columns given: the same pairs, so the two forms cannot differ (check-one-deal-1103 part e). */
export function dealOpenSql(col: DealColumns): SQL {
  const known = sql.join(DEAL_KIND_LIST.map((k) => sql`${k}`), sql`, `);
  // stageNow reads no kind, or one it does not know, as a tenant rep.
  const ofKind = (k: string) => (k === "tenant_rep"
    ? sql`(${col("kind")} is null or ${col("kind")}::text not in (${known}) or ${col("kind")}::text = ${k})`
    : sql`${col("kind")}::text = ${k}`);
  const ended = sql.join(ENDED_PAIRS.map(([k, w]) => sql`(${ofKind(k)} and ${col("stage")}::text = ${w})`), sql` or `);
  return sql`(${dealInBookSql(col)} and not coalesce(${ended}, false))`;
}

/** The deals table, or an alias of it. */
type DealsLike = { kind: typeof deals.kind; stage: typeof deals.stage; outcome: typeof deals.outcome; archivedAt: typeof deals.archivedAt; deletedAt: typeof deals.deletedAt };

/** dealInBook as a condition on the deals table or an alias of it. */
export const dealInBookWhere = (t: DealsLike = deals): SQL => dealInBookSql((c) => sql`${t[c]}`);

/** dealOpen as a condition on the deals table or an alias of it. */
export const dealOpenWhere = (t: DealsLike = deals): SQL => dealOpenSql((c) => sql`${t[c]}`);
