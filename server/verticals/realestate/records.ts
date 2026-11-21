
import type { RecordRow } from "../../records/types";
import { inList } from "../../inList";
import { factOf, querySpecOf, rowOfProjection, type DoorOverlay } from "../../records/doors";
import type { Fact } from "../../records/types";
import { REPAIR_DOORS } from "./entities/repairDoor";
import { LEAD_DOOR } from "./entities/leadDoor";
import { TEMPLATE_DOOR } from "./entities/templateDoor";
import { DOCUMENT_DOOR } from "./entities/documentDoor";
import { UPLOAD_DOOR } from "./entities/uploadDoor";
import { SIGNATURES_DOOR, SIGNATURE_PART_DOORS } from "./entities/signaturesDoor";
import { INTAKE_DOOR, INTAKE_ITEM_DOOR } from "./entities/intakeDoor";
import { HELD_DOOR } from "./entities/heldDoor";
import { LEASING_DOORS } from "./entities/leasingDoor";
import { CLOSING_DOORS } from "./entities/closingDoor";
import { TEAM_DOOR } from "./entities/teamDoor";
import { SEARCH_DOOR } from "./entities/searchDoor";
import { LISTING_CHECK_DOOR } from "./entities/answerOps";
import { COMP_DOOR } from "./entities/compOps";
import { CLIENT_TALK_DOOR } from "./entities/clientTalkOps";
import { NOTE_DOOR } from "./entities/noteLinkOps";
import { MARKET_LISTING_OPS, MARKET_LISTING_VIEWS } from "./entities/marketOps";
import { LISTING_SNAPSHOT, MARKET_LISTING } from "./entities/marketListing";
import { CARRY, CARRY_ITEM, CLIENT_TALK, CLIENT_TALK_TERM, CLOSING_STEP_FILE, LEAD_NOTE, LEAD_STEP, LEAD_TERM, OUR_COMMISSION, OWNER_PAGE, SEARCH_RANKING, TEXTING_LINE } from "./entities";
import { RENT_PAY_LINK, TENANCY_CHARGE, TENANCY_MESSAGE, TENANCY_PAYMENT, TENANCY_PROMISE, TENANCY_RENEWAL } from "./entities/tenancy";
import { MOVE_IN_DEDUCTION, MOVE_IN_ITEM } from "./entities/moveIn";
import { LEASING_PROSPECT_NOTE } from "./entities/leasing";
import { DEAL_DOOR, DEAL_PARTY_DOOR, TERMS_ROUND_DOOR } from "./entities/dealDoor";
import { MOVE_IN_DOOR, NNN_DOOR, PROPERTY_DOOR, TENANCY_DOOR } from "./entities/tenancyDoor";

const pick = (ids?: number[]) => (r: { id: number }) => !ids || ids.includes(r.id); // parse-only: membership in a typed list, our own keys or ids

/**
 * ONE MARKET LISTING, SET ASIDE ON HIS WORD (the tester's retest, 10-12, T7: no way to remove one listing). Set aside is a
 * mark kept on the listing (fields.setAside); its row, its history and the files it came from are all kept (never wiped),
 * a newer upload keeps the mark (listingsTable.ts writeFileRows), and every listing he is shown or counted leaves it out
 * (listingSearch.ts onFileWhere). Held for his yes after the listing is shown; "bring it back" clears the mark.
 * The market listing contract's door (G3.14b + G3.13: was a hand-written kind, deleted): its facts are what his files
 * state, so the generated correction and removal are withheld; its own two marks are this entry's.
 */
/**
 * HIS LISTINGS SEARCHED AND COUNTED BY THE GENERIC TOOLS, THE ONE SEARCH (10-18): query_records and
 * query_records read his listings on file (listingSearch.ts listingsFound: in an upload on file, not set aside) through the
 * contract's store, each under its own #id, the id every listing tool takes. Beside the contract's generated counts: each
 * text it searches as a name (a town, a ZIP, an address) is a split too, said on the row by its label; a rent far below the
 * rest is marked on its row (doubtfulRent.ts); the listings shown are the list "these" means next (lastList.ts).
 */
const LISTING_QUERY = querySpecOf(MARKET_LISTING);
const RENT_DOUBTFUL = "rentDoubtful";
const listingQuery: NonNullable<DoorOverlay["query"]> = {
  ...LISTING_QUERY,
  facts: async (biz, ids) => {
    const found = await (await import("./listingSearch")).listingsFound(biz, {}, {}, ids);
    if ("refused" in found) throw new Error(found.refused);
    // The cells of his file not understood, from each listing's LISTING_CELL rows (display.asWritten): said as written, never
    // as not stated.
    const cells = await (await import("./listingCellStore")).cellsOf(biz, "listing", found.rows.map((p) => p.id));
    const linked = await (await import("../../entities/displayLinks")).linksOf(biz, MARKET_LISTING, found.rows);
    // The fact factOf made, marked in place: it keeps its display (display.ts).
    return linked.map((p): Fact => {
      const f = factOf(MARKET_LISTING, { ...p, asWritten: cells.get(p.id)?.notUnderstood ?? [] } as typeof p);
      if (found.doubtful.has(p.id)) f[RENT_DOUBTFUL] = "yes";
      return f;
    });
  },
  dimensions: {
    ...LISTING_QUERY.dimensions,
    ...Object.fromEntries(Object.values(MARKET_LISTING.fields)
      .filter((d) => d.kind === "text" && (MARKET_LISTING.facts[d.fact as keyof typeof MARKET_LISTING.facts] as { match?: string }).match === "whole")
      .map((d) => [d.name, { describe: MARKET_LISTING.fieldLabel(d.name), field: d.name }])),
  },
  shows: [...(LISTING_QUERY.shows ?? []), { field: RENT_DOUBTFUL, says: "rent doubtful (far below the rest: probably a yearly figure or a typo):" }],
  partial: async (biz) => (await import("./listingSearch")).listingFilesUnderWay(biz),
  note: (shown) => shown.some((f) => f[RENT_DOUBTFUL]) ? "A rent marked doubtful is far below the rest: leave it out of a rent figure and say how many." : null,
};

const listingKind: DoorOverlay = {
  entities: [MARKET_LISTING.name],
  query: listingQuery,
  // "listing" on the record of changes, before a listing of his own was the listing contract's.
  was: ["listing"],
  label: "listing", plural: "listings",
  synonyms: ["market listing", "a listing in his files"],
  // A SPACE NO LONGER AVAILABLE IS LEFT OUT UNTIL ASKED (L52): leased or not available (spaceGone.ts), kept, listed with includeClosed.
  hiddenUnlessAsked: { hide: [{ fact: "offMarketAs", set: true }], unless: ["offMarketAs", "offMarketOn"], said: "leased or no longer available" },
  display: ["address", "town"],
  // HIS CORRECTION OF A LISTING IS AN UPDATE OF ITS FACTS (the owner's lifecycle rule 2: explicit corrections work; W5 A5: "42
  // parking spaces, not 40" was refused). A file read after it never writes over it: the import writes a value only where the
  // listing has none and logs a difference (listingsTable.ts settle).
  withhold: {
    remove: "a market listing is taken off by the import when no file holds it; his own is set aside",
    // ONE WRITE FOR A LISTING HE STATES (plan 11-02 S3; batch A deleted the redirect that hid this op): save_listing, never change_record.
    update: "a listing he states is saved and corrected by save_listing, its one write",
  },
  ops: {
    set_aside: { effect: "internal", soft: true, undo: "bring_back", describe: "hide it", example: { say: "drop it" } },
    bring_back: { effect: "internal", soft: true, describe: "unhide", example: { say: "unhide" } },
    ...MARKET_LISTING_OPS,
  },
  views: MARKET_LISTING_VIEWS,
  // HIS LISTINGS ARE LISTINGS, NOT FILES (the owner, 10-21, #69). What a read of them takes is said from the lists the read checks
  // (records/queryTool.ts LISTING_READ_SAID), never here.
  readSaid: "A question about listings covers all the user's saved listings, whatever file or chat they came from.",
  paths: [{ field: "listing_snapshot:listingId.documentId", label: "in upload (#id): a file that states it", type: "ref", link: "upload" }],
  // EVERY FACT ON FILE, THROUGH THE LISTING'S STORE, BY THE CONTRACT (the owner's lifecycle rule 1, 10-20; W5 A5c): the row a
  // change is held on, said back and logged before from (change.ts) is the listing whole, never a hand list of a few of its
  // facts, so a correction reads "parking spaces 40 -> 44" and its undo puts 40 back. Taken off: not among his listings.
  read: async (biz, ids) => {
    const { MARKET_LISTING_STORE } = await import("./entities");
    const { inArray } = await import("drizzle-orm");
    const { listings } = await import("../../../drizzle/schema");
    if (ids && !ids.length) return [];
    const found = await MARKET_LISTING_STORE.find(biz, {}, { where: ids ? [inList(listings.id, ids)] : [] });
    if (!Array.isArray(found)) throw new Error(found.refused);
    return found.map((p) => {
      const row = rowOfProjection(MARKET_LISTING, p);
      const town = p.facts.town as string | null | undefined;
      return { ...row, label: `${String(p.facts.address ?? row.label)}${town ? `, ${town}` : ""}` };
    });
  },
  apply: async (biz, id, op) => {
    const before = (await listingKind.read!(biz, [id]))[0];
    if (!before) throw new Error("That listing is not among his listings.");
    if (op !== "set_aside" && op !== "bring_back") throw new Error(`A listing can't be changed by ${op}.`);
    // His mark on the listing's reading, through its store: one change, logged (G3.14b).
    const { MARKET_LISTING_STORE } = await import("./entities");
    const { marketListings } = await import("./marketStore");
    const { eq } = await import("drizzle-orm");
    const { listings } = await import("../../../drizzle/schema");
    // This listing alone, by its id (fix 4: every listing of the account was read, with its cells, to find it).
    const on = (await marketListings(biz, { where: [eq(listings.id, id)], cells: false }))[0];
    if (!on) throw new Error("That listing is not among his listings.");
    // Its own typed column (setAsideAt; step 6): the moment he set it aside, or none.
    const w = await MARKET_LISTING_STORE.update(biz, id, { setAsideAt: op === "set_aside" ? new Date().toISOString() : null }, { domain: true, op, clear: op === "set_aside" ? [] : ["setAsideAt"] });
    if (!w.ok) throw new Error(w.refused);
    const after = (await listingKind.read!(biz, [id]))[0];
    // His words for what happened, never the change's name (the test lane, 10-12: "bring back" was said to him).
    const said = op === "set_aside"
      ? `**${before.label}** is set aside: it is out of your listings, surveys and counts, and kept, so it can be brought back.`
      : `**${before.label}** is back in your listings.`;
    const aside = (r: RecordRow) => (r.fields.setAsideAt ? `set aside ${String(r.fields.setAsideAt).slice(0, 10)}` : "in his listings");
    return { before, after, said, changed: [{ field: "setAsideAt", before: aside(before), after: aside(after) }] };
  },
};

/** What one file stated of a market listing (G3.14b): history, read only; a later reading of the file marks it. */
const marketReading: DoorOverlay = {
  entities: [LISTING_SNAPSHOT.name],
  // 2.10 A: a reading is made by save_listing's run (saveListing.ts:146 -> listingsTable.ts:727); also by a file's reading and listing_check.record.
  madeBy: { by: "tool", tool: "save_listing" },
  withhold: {
    update: "what a file stated is history: it is never edited",
    remove: "a reading is taken off only by its own file read again without it",
  },
};

/**
 * HOW THE RECORDS OF KINDS WITH NO OP OF THEIR OWN ARE MADE (2.10 part A; plan-1103/impact-2.10/makers-wave1.tsv and makers-wave234.tsv, each
 * traced to its write): a door entry that declares that alone, for a kind with no other rule over its generated door.
 */
const MADE_BY_DOORS: DoorOverlay[] = [
  { entities: [LEAD_STEP.name], madeBy: { by: "parent", parent: "lead", op: "open" } },
  { entities: [LEAD_NOTE.name], madeBy: { by: "parent", parent: "lead", op: "record" } },
  { entities: [LEAD_TERM.name], madeBy: { by: "parent", parent: "lead", op: "agreement" } },
  { entities: [CLIENT_TALK.name], madeBy: { by: "parent", parent: "clientTalkEntry", op: "record" } },
  { entities: [CLIENT_TALK_TERM.name], madeBy: { by: "parent", parent: "clientTalkEntry", op: "record" } },
  { entities: [SEARCH_RANKING.name], madeBy: { by: "parent", parent: "client_search", op: "shortlist" }, quietRead: true, partOnly: true },
  { entities: [OWNER_PAGE.name], madeBy: { by: "parent", parent: "property", op: "owner" } },
  { entities: [OUR_COMMISSION.name], madeBy: { by: "tool", tool: "save_round" } },
  { entities: [CLOSING_STEP_FILE.name], madeBy: { by: "parent", parent: "closing", op: "update" } },
  { entities: [TEXTING_LINE.name], madeBy: { by: "none", why: "no code makes one: the rows on file were copied once from old notes (migration 0041)" } },
  { entities: [CARRY.name], madeBy: { by: "none", why: "copied once from old records by a script (g3-5-carry-copy); its store is read only" } },
  { entities: [CARRY_ITEM.name], madeBy: { by: "none", why: "copied once from old records by a script (g3-5-carry-copy); its store is read only" } },
  { entities: [TENANCY_CHARGE.name], madeBy: { by: "parent", parent: "tenancy", op: "rent" } },
  { entities: [TENANCY_PROMISE.name], madeBy: { by: "parent", parent: "tenancy", op: "rent" } },
  { entities: [TENANCY_PAYMENT.name], madeBy: { by: "parent", parent: "tenancy", op: "rent" } },
  { entities: [TENANCY_MESSAGE.name], madeBy: { by: "tool", tool: "remind_late_rent" } },
  { entities: [TENANCY_RENEWAL.name], madeBy: { by: "parent", parent: "tenancy", op: "renewal" } },
  { entities: [RENT_PAY_LINK.name], madeBy: { by: "tool", tool: "draft_rent_link" } },
  { entities: [MOVE_IN_ITEM.name], madeBy: { by: "parent", parent: "moveIn", op: "open" } },
  { entities: [MOVE_IN_DEDUCTION.name], madeBy: { by: "parent", parent: "moveIn", op: "update" } },
  { entities: [LEASING_PROSPECT_NOTE.name], madeBy: { by: "parent", parent: "leasingProspect", op: "update" } },
];

/** Real estate's contracts' door entries (G3.13): each its contract's own kind, with its rules over it. */
export const REAL_ESTATE_DOORS: DoorOverlay[] = [DEAL_DOOR, TERMS_ROUND_DOOR, SEARCH_DOOR, DEAL_PARTY_DOOR, ...REPAIR_DOORS, LEAD_DOOR, TEMPLATE_DOOR, ...LEASING_DOORS, ...CLOSING_DOORS, TEAM_DOOR, NNN_DOOR, TENANCY_DOOR, MOVE_IN_DOOR, PROPERTY_DOOR, listingKind, marketReading, COMP_DOOR, LISTING_CHECK_DOOR, CLIENT_TALK_DOOR, NOTE_DOOR,
  // His documents, forms, uploaded files, signatures, listings' lists and what is held for his yes (10-18).
  DOCUMENT_DOOR, UPLOAD_DOOR, SIGNATURES_DOOR, ...SIGNATURE_PART_DOORS, INTAKE_DOOR, INTAKE_ITEM_DOOR, HELD_DOOR, ...MADE_BY_DOORS];
