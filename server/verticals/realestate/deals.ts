/**
 * The relationship loop.
 *
 * How brokers describe the work: relationships and referrals bring a client, the client leases
 * or buys or sells, the property often stays under management afterwards, and that
 * ongoing relationship produces the next transaction years later. Brokerage is the large
 * one-off revenue; management is the predictable monthly income AND the reason the next
 * brokerage deal happens at all.
 *
 * Three ideas make that storable, and each exists because the obvious alternative loses
 * something the realtor needs:
 *
 *   A PROPERTY outlives every transaction on it. Storing the building on the deal means
 *   the same address becomes three unrelated rows and "what has happened with this
 *   building" has no answer.
 *
 *   A DEAL is the unit of work. Everything the realtor produces belongs to one.
 *
 *   A ROLE belongs to the link between a contact and a deal, never to the contact. A
 *   person is not a landlord; they are a landlord on this deal and a buyer on the next.
 *   Put role on the contact and one relationship fractures into three contacts.
 */
import { isLostStage, stageAfter, type DealEvent } from "../../../shared/dealStage";
import { isEndedStage, isWonStage } from "../../../shared/dealStage";
import { loginColumn } from "../../_core/loginScope";
import { readTrack, trackWithStage } from "./dealStages";
import { isPurchaseKind } from "../../../shared/dealWords";
import { and, eq, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { inList } from "../../inList";
import { contactEvents, customers, dealParties, deals, type Deal as DealRow, type DealParty, type Property } from "../../../drizzle/schema";
import { withTrack, withTracks, type Tracked } from "./dealTrackStore";
import { nullsStated } from "../../entities/stated";
/** A deal row as every reader takes it: its columns, with its stage list (dealTrackStore.ts; step 6). */
export type Deal = Tracked<DealRow>;
import { getDb } from "../../db";
import { RefusedWrite, rowOf, rowsOf } from "../../entities/store";

// The kinds, the asking units and bases are defined once, in the shared vocabularies (entity contracts, 10-17).
import { STAGES as VOCAB_STAGES } from "./entities/vocabularies";
import { DEAL_KINDS, ASKING_UNITS, LEASE_BASES, DEAL_SIDES, DEFAULT_SIDE, PROSPECT_ROLE, type DealKind, type DealSide, type AskingUnit, type LeaseBasis, type PartyRole } from "./entities/vocabularies";
export { DEAL_KINDS, ASKING_UNITS, DEAL_SIDES, DEFAULT_SIDE, type DealKind, type DealSide, type AskingUnit };

// The roles a person holds on a deal, and a listing's prospect, are defined once (entities/vocabularies.ts; G3.1).
export { PARTY_ROLES, PROSPECT_ROLE, type PartyRole } from "./entities/vocabularies";
/*
 * A PROSPECT ON A LISTING (the desk, 10-15): a person named as a prospect for one of his listings is on the listing's
 * deal as a prospect, never as its landlord or seller (the client). Stored in the same role column (text, no
 * migration); kept off PARTY_ROLES, so the roles a person is put on a deal with by hand are as they were.
 */

/**
 * The stages, per kind. A management engagement does not have "under contract" and a
 * listing does not stay "active" for three years, so one shared list would be a lie on
 * both sides.
 */
export const STAGES: Record<DealKind, string[]> = VOCAB_STAGES;

export function stageIsValid(kind: DealKind, stage: string): boolean {
  // parse-only: membership in a typed list of ids, keys or enum values
  return (STAGES[kind] ?? []).includes(stage);
}

// ── Properties ────────────────────────────────────────────────────────────────

/**
 * What KIND of building it is: ONE list now (entity contracts, 10-17), entities/vocabularies.ts PROPERTY_KINDS, read and
 * written through the property contract (entities/property.ts). The six-word list that stood here was a second
 * vocabulary for the same column; nothing reads it any more.
 */
export { PROPERTY_KINDS, type PropertyKind } from "./entities/vocabularies";

/** The building's identity (its street and town): identity.ts, the one rule, used here as before. */
export { STREET_KINDS, addressKeyOf, propertyKey } from "./identity";
import { propertyKey } from "./identity";
import { dealInBook } from "./entities/deal";

/**
 * A BUILDING PUT ON FILE THROUGH ITS STORE (the listing slice, 10-17): found by its address and town, or made, with
 * the building's own rules (entities/property.ts upsert; the old upsertProperty is deleted, retire-legacy 10-17), checked against the building contract and written with its line
 * on the record of changes, in the transaction the caller is in. The facts are the contract's fields; one given as null,
 * undefined or empty is not given. Refused, it throws RefusedWrite with the words; nothing is written.
 */
export async function putBuilding(businessId: number, given: Record<string, unknown>, said?: string,
  /** The building's bookkeeping kept with it (an import's reference): no fact, never on the record of changes. */
  columns?: Record<string, unknown>): Promise<Property> {
  const { PROPERTY_STORE } = await import("./entities");
  const facts = Object.fromEntries(Object.entries(given).filter(([, v]) => v !== null && v !== undefined && !(typeof v === "string" && !v.trim())));
  const w = await PROPERTY_STORE.upsert(businessId, facts, { said, ...(columns ? { columns } : {}) });
  if (!w.ok) throw new RefusedWrite(w.refused);
  return w.row as unknown as Property;
}

export async function listProperties(businessId: number): Promise<Property[]> {
  // Through the building's contract (the chat's read): a building taken off (removedAt, G3.14b; rule 5: marked, never
  // deleted) is in no list. Last changed first, as the list always was.
  const { PROPERTY } = await import("./entities");
  return (await rowsOf<Property>(PROPERTY, businessId)).sort(byUpdatedDesc);
}

export async function getProperty(businessId: number, id: number): Promise<Property | null> {
  const { PROPERTY } = await import("./entities");
  return rowOf<Property>(PROPERTY, businessId, id);
}

// ── Deals ─────────────────────────────────────────────────────────────────────

/**
 * A DEAL'S TYPED FACTS (g12, the owner's rule 10-16): each a column of its own, written as Claude typed it and read back
 * as stored. Never a line of text in the notes. The suite as typed; the listing's current asking (his words for display,
 * and its value, unit and basis); the available-from and listing agreement days (YYYY-MM-DD). A listing's specs are its
 * own typed facts (entities/listing.ts LISTING_SPEC_FACTS), written by the deal's update op.
 */
/** value and unit are null only where no model typed them (a market listing's quoted range, read from his listings). */
export type DealAsking = { words: string; value: number | null; unit: AskingUnit | null; basis: AskingBasis | null };
export const ASKING_BASES = LEASE_BASES;
export type AskingBasis = LeaseBasis;
type DealTyped = {
  suite?: string | null;
  asking?: DealAsking | null;
  availableOn?: string | null;
  agreementStart?: string | null;
  agreementEnd?: string | null;
};
/** The columns a typed patch sets; a field not given is left as it is. Pure. */
function typedSet(t: DealTyped): Record<string, unknown> {
  const set: Record<string, unknown> = {};
  if (t.suite !== undefined) set.suite = t.suite?.trim() ? t.suite.trim().slice(0, 60) : null;
  if (t.asking !== undefined) {
    set.askingWords = t.asking ? t.asking.words.trim().slice(0, 200) : null;
    set.askingValue = t.asking ? t.asking.value : null;
    set.askingUnit = t.asking ? t.asking.unit : null;
    set.askingBasis = t.asking ? t.asking.basis : null;
  }
  for (const k of ["availableOn", "agreementStart", "agreementEnd"] as const) if (t[k] !== undefined) set[k] = t[k];
  return set;
}

export async function createDeal(
  businessId: number,
  input: { kind: DealKind; title: string; propertyId?: number | null;
           stage?: string | null; sourceKind?: string | null; sourceContactId?: number | null;
           notes?: string | null;
           /** The size of the space, in SF (a listing's own fact, kept as it is made). */ spaceSf?: number | null;
           /** His sentence that asked for it, kept with a listing's line on the record of changes. */ said?: string } & DealTyped,
) {
  const stage = input.stage && stageIsValid(input.kind, input.stage) ? input.stage : "prospect";
  // The deal identity rule (dealIdentity.ts), as every path that opens a deal asks it: this page names no client, so it finds none.
  const same = await (await import("./dealIdentity")).sameDealOf(businessId, { kind: input.kind, propertyId: input.propertyId ?? null });
  if (same) throw new RefusedWrite(`That deal is open already, #${same.id} ${same.title}. Nothing was opened.`);
  return createThroughStore(businessId, { ...input, stage });
}

/**
 * A DEAL'S ROW, MADE THROUGH ITS STORE (the listing slice, 10-17; every other kind, G3.1): a listing through the listing's,
 * a tenant rep, buyer rep or management deal through the deal's. Everything createDeal keeps on a deal is kept: the name
 * trimmed, the side from its kind (the contract derives it), the stage, the suite and its typed facts, where it came from,
 * his notes, who it is assigned to. A value the contract refuses (a listing's asking given to a tenant rep deal) is thrown
 * as RefusedWrite with its words; nothing is written. The id is handed to whoever asked what their work opened only once
 * the row is committed (dealsOpened.ts).
 */
async function createThroughStore(
  businessId: number,
  input: { kind: DealKind; title: string; propertyId?: number | null; stage: string; sourceKind?: string | null; sourceContactId?: number | null;
           notes?: string | null; spaceSf?: number | null; said?: string } & DealTyped,
) {
  const { LISTING, storeForDeal } = await import("./entities");
  const store = storeForDeal({ kind: input.kind });
  const typed = typedSet(input);
  const facts: Record<string, unknown> = { kind: input.kind, title: input.title.trim().slice(0, 240), stage: input.stage };
  if (input.propertyId != null) facts.propertyId = input.propertyId;
  if (input.spaceSf != null) facts.spaceSf = Math.round(input.spaceSf);
  if (input.sourceKind != null) facts.sourceKind = input.sourceKind;
  if (input.sourceContactId != null) facts.sourceContactId = input.sourceContactId;
  // The typed columns as createDeal writes them (typedSet), each given as the contract's field; none given is none.
  if (typed.suite != null) facts.suite = typed.suite;
  if (typed.askingWords != null) facts.asking = typed.askingWords;
  if (typed.askingValue != null) facts.askingValue = Number(typed.askingValue);
  if (typed.askingUnit != null) facts.askingUnit = typed.askingUnit;
  if (typed.askingBasis != null) facts.askingBasis = typed.askingBasis;
  for (const k of ["availableOn", "agreementStart", "agreementEnd"] as const) if (typed[k] != null) facts[k] = typed[k];
  // His notes are a fact of every other deal (deal.ts); a listing keeps them as its bookkeeping, as before.
  const listing = LISTING.covers({ kind: input.kind });
  if (!listing && input.notes) facts.notes = input.notes;
  const made = await store.create(businessId, facts, {
    said: input.said, op: "create",
    columns: { ...(listing ? { notes: input.notes ?? null } : {}), assignedTo: loginColumn() },
  });
  if (!made.ok) throw new RefusedWrite(made.refused);
  return made.row as unknown as Deal;
}

// ── Archived: out of sight, never gone ─────────────────────────────────────────
//
// "Delete that deal, I opened it by mistake." A row deleted is a row nobody can bring
// back, and the rounds and people under it go with it. So a deal leaves the book by
// OUTCOME: `withdrawn`, the third value the column was designed with and nothing used.
// Every listing filters on it; `getDeal` by id does not, which is how "bring it back"
// finds it. No new column, no migration; Phase B's soft delete can formalise it later.
/** Who a deal of each kind is for: its client's role on the deal (Bug 121, Improvement 33). */
export const CLIENT_ROLE: Record<string, string> = {
  tenant_rep: "tenant", buyer_rep: "buyer", listing_lease: "landlord", listing_sale: "seller", management: "landlord",
};

export const ARCHIVED = "withdrawn";

/** Last changed first; the newer record first on the same moment. Pure. */
const byUpdatedDesc = (a: { id: number; updatedAt?: Date | null }, b: { id: number; updatedAt?: Date | null }) =>
  (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0) || b.id - a.id;

/**
 * EVERY DEAL OF EVERY KIND AS ITS ROW, THROUGH ITS CONTRACTS (the chat's read): a listing's through the listing's, every
 * other kind through the deal's, together, newest first. `filter`: a typed filter both contracts have (kind, stage, the
 * building, outcome); `where`: conditions on the deals table itself.
 */
export async function dealRowsOf(businessId: number, filter: Record<string, unknown> = {}, where: SQL[] = []): Promise<DealRow[]> {
  const { DEAL, LISTING } = await import("./entities");
  const [others, listings] = await Promise.all([
    rowsOf<DealRow>(DEAL, businessId, filter, { where }),
    rowsOf<DealRow>(LISTING, businessId, filter, { where }),
  ]);
  return [...others, ...listings].sort((a, b) => b.id - a.id);
}

export async function listDeals(businessId: number, opts: { stage?: string; kind?: DealKind } = {}) {
  const rows = (await dealRowsOf(businessId)).sort(byUpdatedDesc);
  return withTracks(businessId, rows.filter((d) =>
    // On his books, by the deal record's one definition (entities/deal.ts dealInBook): not archived, not deleted.
    dealInBook(d) && (!opts.stage || d.stage === opts.stage) && (!opts.kind || d.kind === opts.kind)));
}

export async function listArchivedDeals(businessId: number) {
  return withTracks(businessId, (await dealRowsOf(businessId, { outcome: [ARCHIVED] })).sort(byUpdatedDesc));
}

export async function updateDeal(
  businessId: number, id: number,
  patch: { title?: string; notes?: string | null; propertyId?: number | null;
    /** The size of the space the deal is on, in square feet (listingDeals.ts setSuiteSize). */
    spaceSf?: number | null;
    /** A name he gave it himself (the deal's update op with a title, the Deals page, a record edit): it no longer follows its address. */
    ownTitle?: boolean;
    /** The day both parties consented to the firm on both sides, YYYY-MM-DD (the deal's op consent; g9a). */
    consentedOn?: string | null;
    /** His sentence that asked for it, kept with a listing's line on the record of changes. */
    said?: string;
    /** Where the deal came from (a lead's source; a referrer). */
    sourceKind?: string | null; sourceContactId?: number | null } & DealTyped,
) {
  const set: Record<string, unknown> = { updatedAt: new Date() };
  if (patch.title !== undefined) set.title = patch.title.trim().slice(0, 240);
  if (patch.title !== undefined && patch.ownTitle) {
    const was = await getDeal(businessId, id);
    const track = readTrack((was as { stageTrack?: unknown } | null)?.stageTrack ?? null);
    if (track.titleFrom) { const { titleFrom: _t, ...rest } = track; set.stageTrack = rest; }
  }
  if (patch.notes !== undefined) set.notes = patch.notes;
  if (patch.propertyId !== undefined) set.propertyId = patch.propertyId;
  if (patch.spaceSf !== undefined) set.spaceSf = patch.spaceSf;
  if (patch.consentedOn !== undefined) set.consentedOn = patch.consentedOn;
  if (patch.sourceKind !== undefined) set.sourceKind = patch.sourceKind;
  if (patch.sourceContactId !== undefined) set.sourceContactId = patch.sourceContactId;
  Object.assign(set, typedSet(patch));
  const row = await writeColumns(businessId, id, set, patch.ownTitle ? "rename" : "update", { said: patch.said });
  // A DEAL RENAMED TAKES ITS CLOSING'S ROW WITH IT (Bug 232). Here, so every door that renames
  // a deal does it: the deal's update op with a title, the Deals page, a record edit, and an address corrected (the
  // name follows the address). Never fatal: the rename itself is done.
  if (row && patch.title !== undefined) {
    await import("./closingRules").then((m) => m.closingRenamed(businessId, id, row.title)).catch((e) => console.error("[closing] rename:", (e as Error)?.message));
  }
  return row ?? null;
}

export async function dealsOnProperty(businessId: number, propertyId: number) {
  return (await listDeals(businessId)).filter((d) => d.propertyId === propertyId);
}

/**
 * The suite folded into the street line. A token check, not a pattern: the word before
 * the suite number is one of a handful the trade uses, so the line is split on spaces
 * and that word is looked for. No regex here; `addressKeyOf` above strips it back out
 * with one, because a suite is a unit inside a property, not a property.
 */
const SUITE_WORDS = new Set(["suite", "ste", "ste.", "unit", "#"]);
/** A stored suite as a page prints it: "Suite 5" whether it was kept as "5" or as "Suite 5" (the trade's word dropped, withSuite's rule). Pure. */
export function suiteSaid(suite: string | null | undefined): string {
  // parse-only: our own stored suite: the suite word before the number is dropped
  const bare = String(suite ?? "").trim().split(" ").filter((t, i) => !(i === 0 && SUITE_WORDS.has(t.toLowerCase()))).join(" ").replace(/^#/, "");
  return bare ? `Suite ${bare}` : "";
}
function withSuite(address: string, suite: string): string {
  // parse-only: our own stored form "street, Suite N, ...": the suite given replaces the one there,
  // and a suite given as "Suite 210" is the number (the test lane, 10-05: "Suite Suite 230, Suite 210").
  // parse-only: our own stored address form: the suite word before the number is dropped
  suite = suite.trim().split(" ").filter((t, i) => !(i === 0 && SUITE_WORDS.has(t.toLowerCase()))).join(" ").replace(/^#/, "");
  const [street = "", ...restAll] = address.split(",");
  const rest = restAll.filter((part) => !SUITE_WORDS.has((part.trim().split(" ")[0] ?? "").toLowerCase()) && !part.trim().startsWith("#"));
  const tokens = street.trim().split(" ").filter(Boolean);
  const i = tokens.findIndex((t) => SUITE_WORDS.has(t.toLowerCase()) || (t.startsWith("#") && t.length > 1));
  let line: string;
  if (i < 0) line = `${tokens.join(" ")}, Suite ${suite}`;
  else if (tokens[i].startsWith("#") && tokens[i].length > 1) line = [...tokens.slice(0, i), "Suite", suite, ...tokens.slice(i + 1)].join(" ");
  else line = [...tokens.slice(0, i), "Suite", suite, ...tokens.slice(i + 2)].join(" ");
  return [line, ...rest.map((s) => s.trim()).filter(Boolean)].join(", ");
}

/**
 * A deal's name after its building's town was corrected (Bug 307): the part of the name after a
 * comma that IS the old town ("88 Fixture Ct, Belmont", "60 Offer Way Suite 100, Sunnyvale (Omega
 * Parts)") becomes the new one. A name that does not carry the old town that way is left as it
 * is: it is his. Null when nothing changes. Pure.
 */
export function titleWithTown(title: string, oldTown: string | null | undefined, newTown: string | null | undefined): string | null {
  const [was, now] = [String(oldTown ?? "").trim(), String(newTown ?? "").trim()];
  if (!was || !now || was.toLowerCase() === now.toLowerCase()) return null;
  const parts = title.split(", ");
  let changed = false;
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i];
    if (p.toLowerCase() === was.toLowerCase()) { parts[i] = now; changed = true; }
    else if (p.toLowerCase().startsWith(`${was.toLowerCase()} (`)) { parts[i] = now + p.slice(was.length); changed = true; }
  }
  const out = parts.join(", ").slice(0, 240);
  return changed && out !== title ? out : null;
}

type PropertyFix = { address?: string | null; suite?: string | null; city?: string | null;
  /** The whole building's size: properties.buildingSf, and nothing else (g13). */ buildingSf?: number | null;
  /** The size of the space the deal is on: deals.spaceSf, and nothing else (g13). */ spaceSf?: number | null };
type PropertyFixResult =
  | { ok: true; property: Property; before: Property | null; relinkedTo?: Property; sharedWith: Deal[]; /** The space's size, kept on the deal, never on the building (Flow 2 bridge, 10-06; g13). */ suiteSf?: { before: number | null; after: number };
      /** A deal named by its client and area, named by this first address (titleToAddress). */ retitled?: { from: string; to: string } }
  | { ok: false; why: string };

/**
 * A fix to the building on a deal. Three cases, each said back:
 * - no building yet: the address given becomes one and the deal points at it;
 * - the corrected address is a building ALREADY on file: the deal moves to that row
 *   rather than a twin being made ("1400 Harrison not 1440" when 1400 is on another deal);
 * - otherwise the row itself changes, and every deal on it sees the fix, which is right,
 *   because it is the same building, and the reply names them.
 * The deal's own timestamp is touched, because the write witness watches deals.
 */
/**
 * ONE SIZE FOR A DEAL, FROM A SCREEN OR A RECORD CHANGE THAT HAS ONE SIZE FIELD (the deal panel, change_record set_size), as
 * those callers always kept it: on a deal with a suite (its typed suite column) it is the space's alone; on a whole-building
 * deal the space is the building, so both. Claude's own calls pass spaceSf and buildingSf apart (g13). Pure.
 */
export function oneSizeFix(deal: { suite?: string | null }, sf: number | null | undefined, suite?: string | null): Pick<PropertyFix, "spaceSf" | "buildingSf"> {
  if (!sf) return {};
  return suite?.trim() || deal.suite?.trim() ? { spaceSf: sf } : { spaceSf: sf, buildingSf: sf };
}

export async function fixPropertyOnDeal(businessId: number, deal: Deal, given: PropertyFix): Promise<PropertyFixResult> {
  // THE SPACE'S SIZE AND THE BUILDING'S, EACH TO ITS OWN COLUMN (g13; the owner's #3815, 10-17: one size field on a suite
  // deal put the building's 9,800 over the suite's 2,350). spaceSf goes on the deal (and its suite's listing's deals,
  // listingDeals.ts setSuiteSize); buildingSf goes on the building's row. Neither is ever written to the other's column.
  // (Imported here: listingDeals imports this file.)
  let suiteSf: { before: number | null; after: number } | undefined;
  if (given.spaceSf) {
    const { setSuiteSize, spaceSizeOf } = await import("./listingDeals");
    const was = spaceSizeOf(deal);
    await setSuiteSize(businessId, { ...deal, suite: given.suite?.trim() || deal.suite }, given.spaceSf);
    suiteSf = { before: was.sf, after: Math.round(given.spaceSf) };
    if (!given.address?.trim() && !given.suite?.trim() && !given.city?.trim() && !given.buildingSf) {
      const current = deal.propertyId ? await getProperty(businessId, deal.propertyId) : null;
      await writeColumns(businessId, deal.id, { updatedAt: new Date() }, "touch");
      if (current) return { ok: true, property: current, before: current, sharedWith: (await dealsOnProperty(businessId, current.id)).filter((d) => d.id !== deal.id), suiteSf };
    }
  }
  const out = await fixBuildingOnDeal(businessId, deal, { address: given.address, suite: given.suite, city: given.city, buildingSf: given.buildingSf });
  return out.ok && suiteSf ? { ...out, suiteSf } : out;
}

/**
 * A DEAL NAMED BY ITS CLIENT AND AREA TAKES ITS ADDRESS AS ITS NAME, the first time it has one (dealStages.ts titleFrom):
 * the address, with its city, as the deal's open op names a deal opened on an address. Only a deal the open op marked; a name
 * he gave it is never changed. The name it had is kept on the record. Undefined when nothing was renamed.
 */
async function titleToAddress(businessId: number, deal: Deal, building: { address: string; city?: string | null }): Promise<{ from: string; to: string } | undefined> {
  const fresh = await getDeal(businessId, deal.id);
  const track = readTrack((fresh as { stageTrack?: unknown } | null)?.stageTrack ?? null);
  if (!fresh || track.titleFrom !== "client_area") return undefined;
  const to = `${building.address.trim()}${building.city?.trim() ? `, ${building.city.trim()}` : ""}`.slice(0, 240);
  if (!to || to === fresh.title) return undefined;
  const after = await updateDeal(businessId, deal.id, { title: to });
  if (after?.title !== to) return undefined;
  const { titleFrom: _t, ...rest } = track;
  await writeColumns(businessId, deal.id, { stageTrack: { ...rest, titleFollowedAddress: { from: fresh.title, to, at: new Date().toISOString() } } }, "track");
  return { from: fresh.title, to };
}

async function fixBuildingOnDeal(businessId: number, deal: Deal, fix: PropertyFix): Promise<PropertyFixResult> {
  const current = deal.propertyId ? await getProperty(businessId, deal.propertyId) : null;
  const touch = () => writeColumns(businessId, deal.id, { updatedAt: new Date() }, "touch");

  if (!current) {
    const address = (fix.address ?? "").trim();
    if (!address) return { ok: false, why: "no building" };
    // Through the building's store (the listing slice, 10-17); a value it refuses is said, and nothing is written.
    let created: Property;
    try {
      created = await putBuilding(businessId, { address: fix.suite ? withSuite(address, fix.suite) : address, city: fix.city, buildingSf: fix.buildingSf });
    } catch (e) {
      if (e instanceof RefusedWrite) return { ok: false, why: e.words };
      throw e;
    }
    await updateDeal(businessId, deal.id, { propertyId: created.id });
    const retitled = await titleToAddress(businessId, deal, created).catch((e) => { console.error(`[deal] deal ${deal.id}: its name could not follow its address:`, (e as Error)?.message); return undefined; });
    const shared = (await dealsOnProperty(businessId, created.id)).filter((d) => d.id !== deal.id);
    return { ok: true, property: created, before: null, sharedWith: shared, ...(retitled ? { retitled } : {}) };
  }

  let address = (fix.address ?? "").trim() || current.address;
  if (fix.suite) address = withSuite(address, fix.suite);
  const city = (fix.city ?? "").trim() || current.city;
  const key = propertyKey(address, city);
  if (!key) return { ok: false, why: "That does not look like an address." };
  const { PROPERTY_STORE } = await import("./entities");

  if (key !== current.addressKey) {
    const twin = (await listProperties(businessId)).find((p) => p.id !== current.id && p.addressKey === key);
    if (twin) {
      // The building already on file under the corrected address: its size, when one was given, through its store.
      let onFile: Property = twin;
      if (fix.buildingSf) {
        const w = await PROPERTY_STORE.update(businessId, twin.id, { buildingSf: Math.round(fix.buildingSf) }, { op: "fix" });
        if (!w.ok) return { ok: false, why: w.refused };
        onFile = (w.row ?? twin) as Property;
      }
      await updateDeal(businessId, deal.id, { propertyId: twin.id });
      const shared = (await dealsOnProperty(businessId, twin.id)).filter((d) => d.id !== deal.id);
      return { ok: true, property: onFile, before: current, relinkedTo: twin, sharedWith: shared };
    }
  }
  // THE BUILDING ITSELF CORRECTED THROUGH ITS STORE (retire-legacy, 10-17): its address, town and size checked against its
  // contract, the address key following the address (property.ts derive), one line on the record of changes.
  const patch: Record<string, unknown> = {};
  if (address !== current.address) patch.address = address;
  if ((city ?? null) !== (current.city ?? null) && city) patch.city = city;
  if (fix.buildingSf && Math.round(fix.buildingSf) !== current.buildingSf) patch.buildingSf = Math.round(fix.buildingSf);
  let updated: Property = current;
  if (Object.keys(patch).length) {
    const w = await PROPERTY_STORE.update(businessId, current.id, patch, { op: "fix" });
    if (!w.ok) return { ok: false, why: w.refused };
    updated = (w.row ?? current) as Property;
  }
  await touch();
  const shared = (await dealsOnProperty(businessId, current.id)).filter((d) => d.id !== deal.id);
  return { ok: true, property: updated, before: current, sharedWith: shared };
}

export async function getDeal(businessId: number, id: number): Promise<Deal | null> {
  // A deal of any kind by its #id, through the contract that covers it (a listing's, or the deal's for every other kind).
  const { DEAL, LISTING } = await import("./entities");
  const row = (await rowOf<DealRow>(DEAL, businessId, id)) ?? (await rowOf<DealRow>(LISTING, businessId, id));
  return withTrack(businessId, row ?? undefined);
}

/**
 * A WRITE OF THIS FILE'S OWN DOORS, GIVEN AS COLUMNS, THROUGH THE ONE writeDeal (entities/dealWrites.ts; item 2.8 section 10): the
 * columns are split into its facts and its bookkeeping as the store splits them (store.ts factsOfColumns, by the contract the deal is
 * left as), and nothing is kept to undo, as these writes kept none before. Returns the deal as written; null when this business has
 * no such deal.
 */
async function writeColumns(businessId: number, id: number, values: Record<string, unknown>, op: string, opts: { said?: string; domain?: boolean } = {}): Promise<Deal | null> {
  const [{ dealRec, writeDeal, contractOfKind }, { factsOfColumns }] = await Promise.all([import("./entities/dealWrites"), import("../../entities/store")]);
  const d = await dealRec(businessId, id);
  if (!d) return null;
  const { facts, columns } = factsOfColumns(contractOfKind(typeof values.kind === "string" ? values.kind : d.kind), values);
  await writeDeal(businessId, d, facts, op, { undo: "none", domain: opts.domain === true, columns, said: opts.said });
  return getDeal(businessId, id);
}

export async function setDealStage(businessId: number, id: number, stage: string,
  /** The op a listing's change is logged as: "set_stage" by default; "follows" when another deal's signing moved it. */
  opts: { op?: string } = {}) {
  const deal = await getDeal(businessId, id);
  if (!deal) return null;
  if (!stageIsValid(deal.kind as DealKind, stage)) {
    throw new Error(`"${stage}" is not a stage a ${deal.kind.replace("_", " ")} deal can be in.`);
  }
  const closing = isEndedStage(stage);
  // A DEAL MARKED LOST KEEPS THE STEP IT HAD REACHED (Bug 491; the test lane, 10-09: a purchase with an offer and
  // agreed terms, marked lost, read "Stage (purchase): none set yet"). While a deal is open its step is read from
  // its stage when none was stored; "lost" means no step, so that was gone the moment it was marked. The step its
  // stage meant is stored in the same write. A deal already lost is not re-read: it keeps what it has.
  const stored = (deal as { stageTrack?: unknown }).stageTrack ?? null;
  // CLOSED WON CARRIES ITS LIST TO ITS LAST STEP (the test lane's B07, 10-16: a purchase closed won kept "contract" on its
  // record; only the read showed "Close of escrow"). Written in the same write, as a move from the deal's stage, so a
  // reopen steps it back (dealStages.ts reopenTo).
  const kept = isLostStage(stage) || stage === "ended" ? trackWithStage(deal.kind, stored, deal.stage) : isWonStage(stage) && !isWonStage(deal.stage) ? trackWithStage(deal.kind, stored, "won") : null;
  // AND WHERE IT WAS CLOSED FROM IS KEPT (Bug 503; the owner's yes, 10-09: a deal closed won by mistake is reopened
  // at the stage it was closed from). The stage it has at this moment, on a deal that is in play, goes on its
  // stage record in the same write; a reopen reads it (dealStages.ts reopenTo).
  // THE CLOSE'S OWN WORD REPLACES ITS STATUS (the desk, 10-16): a status said while it was in play ("agreed in principle, not
  // signed") no longer stands once it is signed, closed or lost. It is replaced by that word, in the same write, and the
  // one it replaces is kept on the record (statusHistory).
  // deal-open-ok: the stage word being closed from, for the closing's own bookkeeping (where it was closed from)
  const base = closing && !isEndedStage(deal.stage) ? (kept ? kept.track : readTrack(stored)) : null;
  const closeWord = isWonStage(stage) ? (isPurchaseKind(deal.kind) ? "closed" : "signed") : stage === "ended" ? "ended" : "lost";
  const nowIso = new Date().toISOString();
  const from = base ? {
    ...base, closedFrom: deal.stage,
    ...(base.status ? { status: { said: closeWord, at: nowIso }, statusHistory: [...(base.statusHistory ?? []), { ...base.status, until: nowIso }] } : {}),
  } : null;
  // A REOPEN MARKS ITS STATUS (the desk, 10-16): a closed or lost deal that has a status ("signed", "closed", "lost")
  // reads "reopened" once it is back in play, in the same write; the one it replaces is kept with its time (statusHistory).
  const reopenedFrom = !closing && (isEndedStage(deal.stage)) ? readTrack(stored) : null;
  const reopened = reopenedFrom?.status ? {
    ...reopenedFrom, status: { said: "reopened", at: nowIso },
    statusHistory: [...(reopenedFrom.statusHistory ?? []), { ...reopenedFrom.status, until: nowIso }],
  } : null;
  await writeColumns(businessId, id, {
    ...(from ? { stageTrack: from } : reopened ? { stageTrack: reopened } : kept?.changed ? { stageTrack: kept.track } : {}),
    stage,
    closedAt: closing ? new Date() : null,
    outcome: isWonStage(stage) ? "won" : isLostStage(stage) || stage === "ended" ? "lost" : null,
    updatedAt: new Date(),
  }, opts.op ?? "set_stage", { domain: true });
  return { ...deal, stage };
}

// ── Who is on it ──────────────────────────────────────────────────────────────

/**
 * A DEAL HAS ONE LANDLORD, TENANT, BUYER OR SELLER (Bug 121, the owner 09-29: "absolutely
 * serious"). A second client's tenant rep deal on the same suite landed on the first client's
 * live deal as a second primary tenant, and its letter named the wrong client. The rule is kept
 * here, at the one write every path uses: a second holder of the role is refused, never added
 * beside the first. Callers say why in plain words; swapping one holder for another is a
 * removal first (the party add door's "change the tenant to ...", patch.replace). A holder TOGETHER with the
 * first (a couple buying together, co-owners selling) is added only when Claude says so in
 * the party add op's typed `joint` field, because the owner said so.
 */
export class OneHolderError extends Error {
  /** Every holder of the role, by contact #id: several are named together, never one of them picked (the desk 11-02). */
  constructor(readonly role: string, readonly holderContactIds: number[], readonly dealId: number) {
    super(`deal ${dealId} already has contacts ${holderContactIds.join(", ")} as the ${role}`);
    this.name = "OneHolderError";
  }
}
const ONE_HOLDER_ROLES = new Set(["landlord", "tenant", "buyer", "seller"]);

/**
 * A PERSON PUT ON A DEAL, THROUGH THE PARTY STORE (G3.1): the one-holder rule above first, then the row and its line on the
 * record of changes in one transaction (the caller's when it has one). Already on the deal in that role: nothing is
 * written and null is returned, as before. A value the contract refuses is thrown as RefusedWrite with its words.
 */
export async function addParty(
  businessId: number,
  input: { dealId: number; contactId: number; role: PartyRole | typeof PROSPECT_ROLE; isPrimary?: boolean; note?: string | null; joint?: boolean; said?: string },
) {
  // Who holds this role on the deal, and whether this person held it and was taken off (one read; rule 5 keeps that row).
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const inRole = await db.select({ id: dealParties.id, contactId: dealParties.contactId, removedAt: dealParties.removedAt }).from(dealParties)
    .where(and(eq(dealParties.businessId, businessId), eq(dealParties.dealId, input.dealId), eq(dealParties.role, input.role)));
  const held = inRole.filter((h) => h.removedAt == null);
  if (ONE_HOLDER_ROLES.has(input.role) && !input.joint) {
    if (held.length && !held.some((h) => h.contactId === input.contactId)) throw new OneHolderError(input.role, held.map((h) => h.contactId), input.dealId);
  }
  const { DEAL_PARTY_STORE } = await import("./entities");
  // TAKEN OFF THIS DEAL IN THIS ROLE EARLIER (rule 5: the row is marked, never deleted): it is put back, not made twice.
  const off = inRole.find((h) => h.removedAt != null && h.contactId === input.contactId && !held.some((x) => x.contactId === input.contactId));
  if (off) {
    const back = await DEAL_PARTY_STORE.restore(businessId, off.id, { said: input.said });
    if (!back.ok) throw new RefusedWrite(back.refused);
    // Brought back as he says now: the main one or not when he said it, else not set (BUILD-1031 rule 4).
    const again = { isPrimary: input.isPrimary ?? null, ...(input.note?.trim() ? { note: input.note } : {}) };
    const w = await DEAL_PARTY_STORE.update(businessId, off.id, again, { said: input.said });
    if (!w.ok) throw new RefusedWrite(w.refused);
    return (w.row ?? back.row ?? null) as typeof dealParties.$inferSelect | null;
  }
  const made = await DEAL_PARTY_STORE.create(businessId, {
    dealId: input.dealId, contactId: input.contactId, role: input.role, ...(input.isPrimary != null ? { isPrimary: input.isPrimary } : {}),
    ...(input.note?.trim() ? { note: input.note } : {}),
  }, { op: "create", said: input.said, ifAbsent: true });
  if (!made.ok) {
    if (made.exists) return null;
    throw new RefusedWrite(made.refused);
  }
  return (made.row ?? null) as typeof dealParties.$inferSelect | null;
}

/**
 * Take one person OFF one deal: the link row only, through the party store (G3.1): its line on the record of changes keeps
 * the row whole, so "undo" puts them back. The contact stays in Customers with everything on it; "change the tenant on
 * Oyster to Lena Roy" swaps who holds the role.
 */
async function removePartyLink(businessId: number, partyId: number, said?: string): Promise<void> {
  const { DEAL_PARTY_STORE } = await import("./entities");
  const w = await DEAL_PARTY_STORE.remove(businessId, partyId, { said });
  if (!w.ok && !w.missing) throw new RefusedWrite(w.refused);
}

/** A contact taken off the list (customerMerge.ts, through the module): each of their roles on a deal taken off, logged. */
export async function partiesLeaveContact(businessId: number, contactId: number): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const links = await db.select({ id: dealParties.id }).from(dealParties)
    .where(and(eq(dealParties.businessId, businessId), eq(dealParties.contactId, contactId), isNull(dealParties.removedAt)));
  for (const l of links) await removePartyLink(businessId, l.id, "the contact was taken off the list");
  return links.length;
}

/**
 * Two contacts merged (customerMerge.ts, through the module): each role the dropped one holds on a deal moves to the kept
 * one, logged; a role the kept one already holds on that deal stays on the dropped (marked) contact. How many moved.
 */
export async function partiesMoveContact(businessId: number, keepId: number, dropId: number): Promise<number> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const roles = await db.select().from(dealParties).where(and(eq(dealParties.businessId, businessId), eq(dealParties.contactId, dropId), isNull(dealParties.removedAt)));
  let n = 0;
  for (const p of roles) if ((await moveParty(businessId, p, { contactId: keepId }, "merge", false)) === "moved") n++;
  return n;
}

/**
 * ONE PERSON'S ROLE MOVED TO ANOTHER DEAL, PERSON OR ROLE, THROUGH THE PARTY STORE (G3.1). The place it moves to may be taken
 * already (one row per deal, person and role): on the deal there, the move is "held" and the row stays where it was, or
 * is taken off when `retireSource` (the client's role following the kind: they hold the new role already); taken off
 * there earlier, that row is put back (restore) instead, so no row is ever deleted (rule 5).
 */
async function moveParty(businessId: number, p: { id: number; dealId: number; contactId: number; role: string },
  to: { dealId?: number; contactId?: number; role?: string }, op: string, retireSource: boolean): Promise<"moved" | "held"> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const t = { dealId: to.dealId ?? p.dealId, contactId: to.contactId ?? p.contactId, role: to.role ?? p.role };
  const [slot] = await db.select({ id: dealParties.id, removedAt: dealParties.removedAt }).from(dealParties)
    .where(and(eq(dealParties.businessId, businessId), eq(dealParties.dealId, t.dealId), eq(dealParties.contactId, t.contactId), eq(dealParties.role, t.role), ne(dealParties.id, p.id))).limit(1);
  const { DEAL_PARTY_STORE } = await import("./entities");
  const sure = (w: { ok: boolean; refused?: string }) => { if (!w.ok) throw new RefusedWrite(w.refused ?? "Nothing was changed."); };
  if (!slot) { sure(await DEAL_PARTY_STORE.update(businessId, p.id, to, { op, domain: true })); return "moved"; }
  if (slot.removedAt) sure(await DEAL_PARTY_STORE.restore(businessId, slot.id, { op }));
  if (retireSource) sure(await DEAL_PARTY_STORE.remove(businessId, p.id, { op }));
  return slot.removedAt ? "moved" : "held";
}

export async function partiesFor(businessId: number, dealId: number): Promise<DealParty[]> {
  // Through the party contract: a person taken off the deal (removedAt) is left out. In the order they were put on.
  const { DEAL_PARTY } = await import("./entities");
  return (await rowsOf<DealParty>(DEAL_PARTY, businessId, { dealId: [dealId] })).sort((a, b) => a.id - b.id);
}

/**
 * Where a round of terms puts a deal, moving forward only.
 *
 * Oak Grove settled at 3.85 and sat at "prospect": the pipeline said nothing had started on
 * a deal whose terms were agreed. Terms going back and forth, or agreed, mean negotiating.
 *
 * AGREED TERMS ARE NOT A CONTRACT (the realtor, 10-09: "the seller agreed in principle to my buyer's
 * counter" put his purchase at under contract, and its own list at "Contract and disclosures", with no
 * purchase and sale agreement signed. This said "agreed terms on a sale mean under contract" until then).
 * No round of terms puts a deal under contract: that is set when Claude says the contract is signed, by
 * moving the deal's own stage (the deal's op set_stage, which sets this stage from the step it means), or by his
 * own word on the stage. On a lease the letter is agreed but the lease is not signed, so it stays
 * negotiating until the broker closes it. Never moves a deal backwards, and never touches one already
 * closed or lost. Returns the new stage, or null.
 */
export function stageAfterRound(kind: DealKind, stage: string, status: string, authoredBy?: string | null): string | null {
  // THE ONE FUNCTION THAT MOVES A STAGE (L29, shared/dealStage.ts stageAfter): agreed terms, an offer or counter on the table, or
  // our own offer drafted and not sent.
  const event: DealEvent = status === "accepted" ? "agreed" : authoredBy !== "them" && status === "draft" ? "our_draft" : "round";
  return stageAfter(kind, stage, event);
}

export async function advanceStageForRound(businessId: number, dealId: number, status: string): Promise<string | null> {
  const deal = await getDeal(businessId, dealId);
  if (!deal) return null;
  const next = stageAfterRound(deal.kind as DealKind, deal.stage, status);
  if (!next) return null;
  await setDealStage(businessId, dealId, next);
  return next;
}

/** The property a deal points at, looked up by the deal id so it needs no earlier read of the deal. */
export async function propertyOfDeal(businessId: number, dealId: number): Promise<Property | null> {
  const { DEAL, LISTING, PROPERTY } = await import("./entities");
  const deal = (await rowOf<DealRow>(DEAL, businessId, dealId)) ?? (await rowOf<DealRow>(LISTING, businessId, dealId));
  return deal?.propertyId ? rowOf<Property>(PROPERTY, businessId, deal.propertyId) : null;
}

/** The people on a deal with their names, in one join rather than every contact on file. */
/**
 * The deals one person is on, with their role on each. The Customers place lists them
 * on the person; "which deals is Ravi on" reads the same rows. Archived deals stay out.
 */
export async function dealsForContact(businessId: number, contactId: number) {
  // The person's links through the party contract (none taken off), their deals through the deals' contracts, joined here.
  const { DEAL_PARTY } = await import("./entities");
  const links = await rowsOf<DealParty>(DEAL_PARTY, businessId, { contactId: [contactId] });
  if (!links.length) return [];
  const byId = new Map((await dealRowsOf(businessId, {}, [inList(deals.id, Array.from(new Set(links.map((l) => l.dealId))))])).map((d) => [d.id, d]));
  return links
    .flatMap((l) => { const d = byId.get(l.dealId); return d ? [{ d, role: l.role }] : []; })
    .sort((a, b) => byUpdatedDesc(a.d, b.d))
    .filter(({ d }) => d.outcome !== ARCHIVED)
    .map(({ d, role }) => ({ id: d.id, title: d.title, kind: d.kind, stage: d.stage, side: d.side, updatedAt: d.updatedAt, role }));
}

/** A person on a deal with the contact's name and ways to reach them (none when the contact is not on file). */
export type PartyWithName = { id: number; role: string; isPrimary: boolean | null; contactId: number; name: string | null; email: string | null; phone: string | null; addedAt: Date };

/**
 * The people on these deals with their names: the links through the party contract (none taken off), the names through
 * the contact's, joined here; by deal, each deal's people in the order they were put on.
 */
async function namedPartiesOf(businessId: number, dealIds: number[]): Promise<Array<PartyWithName & { dealId: number }>> {
  const { DEAL_PARTY } = await import("./entities");
  const { CONTACT } = await import("../../entities/horizontal/contact");
  const links = (await rowsOf<DealParty>(DEAL_PARTY, businessId, { dealId: dealIds })).sort((a, b) => a.id - b.id);
  if (!links.length) return [];
  const people = await rowsOf<typeof customers.$inferSelect>(CONTACT, businessId, {}, { where: [inList(customers.id, Array.from(new Set(links.map((l) => l.contactId))))] });
  const byId = new Map(people.map((c) => [c.id, c]));
  return links.map((l) => {
    const c = byId.get(l.contactId);
    return { dealId: l.dealId, id: l.id, role: l.role, isPrimary: l.isPrimary, contactId: l.contactId, name: c?.name ?? null, email: c?.email ?? null, phone: c?.phone ?? null, addedAt: l.createdAt };
  });
}

export async function partiesWithNames(businessId: number, dealId: number): Promise<PartyWithName[]> {
  return (await namedPartiesOf(businessId, [dealId])).map(({ dealId: _d, ...p }) => p);
}

/**
 * The people on several deals at once, by deal: what partiesWithNames reads for one deal, in
 * one query (Improvement 6 judges every document on the shelf; a query per deal was seconds).
 */
export async function partiesByDeal(businessId: number, dealIds: number[]) {
  const out = new Map<number, PartyWithName[]>();
  if (!dealIds.length) return out;
  for (const { dealId, ...p } of await namedPartiesOf(businessId, dealIds)) {
    const list = out.get(dealId);
    if (list) list.push(p); else out.set(dealId, [p]);
  }
  return out;
}

/**
 * The same, WITH WHICH PART COULD NOT BE READ (the desk, 10-10), for a caller that would otherwise say "no
 * contact on file" or "nobody on record" of a deal whose people or last contact it could not read. `peopleRead`:
 * who is on each deal; `contactRead`: when anyone on it was last in touch. A part not read is counted as none in
 * `by`, as it always was; the flags say it was not read.
 */
export async function contactByDealRead(businessId: number): Promise<{ by: Map<number, { parties: number; lastMessageMs: number | null }>; peopleRead: boolean; contactRead: boolean }> {
  const out = new Map<number, { parties: number; lastMessageMs: number | null }>();
  const said = (what: string, e: unknown) => console.error(`[contact by deal] biz=${businessId}: ${what} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
  const db = await getDb();
  if (!db) return { by: out, peopleRead: false, contactRead: false };
  let links: Array<{ dealId: number; contactId: number }>;
  try {
    links = await db.select({ dealId: dealParties.dealId, contactId: dealParties.contactId })
      .from(dealParties).where(and(eq(dealParties.businessId, businessId), isNull(dealParties.removedAt)));
  } catch (e) { said("who is on each deal", e); return { by: out, peopleRead: false, contactRead: false }; }
  if (!links.length) return { by: out, peopleRead: true, contactRead: true };
  const ids = Array.from(new Set(links.map((l) => l.contactId)));
  let contactRead = true;
  const events = await db.select({ customerId: contactEvents.customerId, at: sql<string | null>`max(${contactEvents.createdAt})` })
    .from(contactEvents)
    .where(and(eq(contactEvents.businessId, businessId), inList(contactEvents.customerId, ids)))
    .groupBy(contactEvents.customerId)
    .catch((e: unknown) => { contactRead = false; said("when each was last in touch", e); return [] as Array<{ customerId: number; at: string | null }>; });
  const lastByContact = new Map(events.map((e) => [e.customerId, e.at ? new Date(e.at).getTime() : null] as const));
  for (const l of links) {
    const row = out.get(l.dealId) ?? { parties: 0, lastMessageMs: null };
    row.parties += 1;
    const at = lastByContact.get(l.contactId) ?? null;
    if (at && (!row.lastMessageMs || at > row.lastMessageMs)) row.lastMessageMs = at;
    out.set(l.dealId, row);
  }
  return { by: out, peopleRead: true, contactRead };
}

/**
 * Every deal a contact has ever been on, and as what. This is the loop made visible: the
 * landlord we leased for in 2026 shows up as a buyer in 2028 because it is one row per
 * relationship, not one contact per role.
 */
export async function historyFor(businessId: number, contactId: number) {
  const { DEAL_PARTY } = await import("./entities");
  const links = await rowsOf<DealParty>(DEAL_PARTY, businessId, { contactId: [contactId] });
  if (!links.length) return [];
  const all = await withTracks(businessId, (await dealRowsOf(businessId, {}, [inList(deals.id, Array.from(new Set(links.map((l) => l.dealId))))]))
    .filter((d) => !(d as { deletedAt?: Date | null }).deletedAt));
  const byId = new Map(all.map((d) => [d.id, d]));
  return links
    .map((l) => ({ role: l.role, deal: byId.get(l.dealId) }))
    .filter((x): x is { role: string; deal: typeof all[number] } => !!x.deal)
    .sort((a, b) => (b.deal.openedAt?.getTime() ?? 0) - (a.deal.openedAt?.getTime() ?? 0));
}

/**
 * WHICH OF THESE CONTACTS IS A COMPANY, AND OF WHOM (L146, the owner 10-24: a client company was listed as a person on its
 * deal). Read from the typed tie only: a contact a person names as their company (contactTies, the person's side: ofCompany false, not
 * removed). The company's id, with its people's names. Nothing is changed; a deal page says the party is the company of its people.
 */
export async function companiesAmong(businessId: number, contactIds: number[]): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  if (!contactIds.length) return out;
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { contactTies } = await import("../../../drizzle/schema");
  const { inArray } = await import("drizzle-orm");
  // Through the tie's own contract (2.10 B, contact_tie): its rows taken off left out.
  const { CONTACT_TIE } = await import("../../entities/horizontal/contact");
  const { rowsOf } = await import("../../entities/store");
  const ties = (await rowsOf<typeof contactTies.$inferSelect>(CONTACT_TIE, businessId, {}, { where: [inArray(contactTies.tiedContactId, contactIds), eq(contactTies.ofCompany, false), isNull(contactTies.removedAt)] }))
    // In the order the ties were made (their #id), as the read before gave them.
    .sort((x, y) => x.id - y.id).map((t) => ({ company: t.tiedContactId, person: t.customerId }));
  if (!ties.length) return out;
  // The people's names through the contact's own contract (a person taken off is not named).
  const { CONTACT_STORE } = await import("../../entities/horizontal/index");
  const found = await CONTACT_STORE.find(businessId, {}, { where: [inArray(customers.id, Array.from(new Set(ties.map((t) => Number(t.person)))))] });
  if ("refused" in found) throw new Error(found.refused);
  const people = new Map<number, string>(found.map((p) => [Number(p.id), String(p.label ?? "")] as [number, string]));
  for (const t of ties) { const name = people.get(Number(t.person)); if (t.company != null && name) out.set(Number(t.company), [...(out.get(Number(t.company)) ?? []), name]); }
  return out;
}

/**
 * A DEAL'S CLIENT IS ITS CLIENT RECORD, THE COMPANY WHEN THERE IS ONE (L155, the owner 10-25: the LOI for a client company printed
 * the proposal as its person's: the client must be the company; the person is its contact). The one rule every letter, button and card
 * reads, by typed ids only: of the parties in the deal's client role (vocabularies.ts CLIENT_ROLE), a company (a contact a person names as
 * their company: contactTies, the person's side, ofCompany false) first; else the company a client person is tied to, on the deal or
 * not; the client itself by the one rule (documentRecords.ts clientOfDeal). Null: no client on the deal, or several and none named.
 */
export async function clientRecordOf(businessId: number, deal: { id: number; kind: string }): Promise<{ contactId: number; name: string; isCompany: boolean; personId: number | null } | null> {
  const { CLIENT_ROLE } = await import("./entities/vocabularies");
  const role = CLIENT_ROLE[deal.kind as keyof typeof CLIENT_ROLE];
  const parties = (await partiesFor(businessId, deal.id)).filter((p) => p.role === role && p.contactId != null)
    .sort((a, b) => Number(!!b.isPrimary) - Number(!!a.isPrimary) || a.id - b.id);
  if (!parties.length) return null;
  const ids = parties.map((p) => Number(p.contactId));
  const { CONTACT_STORE } = await import("../../entities/horizontal/index");
  const nameOf = async (cid: number) => String(((await CONTACT_STORE.get(businessId, cid).catch(() => null)) as { label?: string } | null)?.label ?? "").trim();
  // THE CLIENT BY THE ONE RULE (documentRecords.ts clientOfDeal: its client search's, else its one primary, else its one party); several
  // with none named are nobody's guess (the desk 11-02).
  const chosen = (await (await import("./documentRecords")).clientOfDeal(businessId, deal.id)).contactId;
  // A company on the deal: the chosen client when it is one, else the one client party some person names as their company.
  const companies = await companiesAmong(businessId, chosen != null && ids.indexOf(chosen) < 0 ? [...ids, chosen] : ids);
  const companyIds = ids.filter((cid) => companies.has(cid));
  const onDeal = chosen != null && companies.has(chosen) ? chosen : companyIds.length === 1 ? companyIds[0] : null;
  if (onDeal != null) {
    const others = ids.filter((cid) => cid !== onDeal);
    const person = chosen != null && chosen !== onDeal ? chosen : others.length === 1 ? others[0] : null;
    return { contactId: onDeal, name: await nameOf(onDeal), isCompany: true, personId: person };
  }
  if (chosen == null) return null;
  // The client person tied to a company (their own side of the tie), the company on the deal or not.
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { contactTies } = await import("../../../drizzle/schema");
  // Through the tie's own contract (2.10 B, contact_tie).
  const { CONTACT_TIE } = await import("../../entities/horizontal/contact");
  const { rowsOf } = await import("../../entities/store");
  const ties = (await rowsOf<typeof contactTies.$inferSelect>(CONTACT_TIE, businessId, {}, { where: [eq(contactTies.customerId, chosen), eq(contactTies.ofCompany, false), isNull(contactTies.removedAt)] }))
    .sort((x, y) => x.id - y.id).map((t) => ({ company: t.tiedContactId }));
  const tied = Array.from(new Set(ties.map((t) => Number(t.company)).filter((c) => c !== chosen)));
  if (tied.length === 1) { const name = await nameOf(tied[0]); if (name) return { contactId: tied[0], name, isCompany: true, personId: chosen }; }
  return { contactId: chosen, name: await nameOf(chosen), isCompany: false, personId: chosen };
}
