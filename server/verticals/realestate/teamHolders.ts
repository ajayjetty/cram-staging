/**
 * WHO HAS EACH DEAL AND EACH CLIENT SEARCH (New feature 83).
 *
 * The one place that answers it, for the team tool, the deal lines, the Team view and the deal
 * page. The rule:
 *
 *   a deal          its `assignedTo` (whoever started it, until given to someone else); else the
 *                   person on the team with no login it was given to (teamStore); else the owner
 *   a client search its `assignedTo`; else whoever described the client (`createdBy`); else the owner
 *
 * Reads only. Giving work to a person is `assignDeal` / `assignSearch` below, and nothing else
 * writes these columns.
 */
import { stageLabel } from "../../../shared/dealStage";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { deals, notes } from "../../../drizzle/schema";
import { getDb } from "../../db";
import type { TeamWorkItem } from "../types";
import { peopleNames } from "../../people";
import { listDeals, listProperties, partiesByDeal } from "./deals";
import { dealName, dealStanding } from "./dealStanding";
import { LISTING_ROLES } from "./listingDeals";
import { listSearches } from "./scoreWork";
import { nameOfSearch } from "./clientSearch";
import { readTeam } from "./teamStore";
import { dealOpen } from "./entities/deal";

export type Holder = { userId: number | null; who: string };

export type HeldItem = TeamWorkItem & { kind: "deal" | "search" };

const OWNER = "the owner";

/** Pure: the holder of one deal, from its column, the team file and the names on the account. */
export function dealHolderOf(
  assignedTo: number | null | undefined,
  teamName: string | null | undefined,
  people: { holder: number | null; names: Map<number, string> },
): Holder {
  if (assignedTo != null) return { userId: assignedTo, who: people.names.get(assignedTo) ?? OWNER };
  if (teamName) return { userId: null, who: teamName };
  return { userId: people.holder, who: (people.holder != null && people.names.get(people.holder)) || OWNER };
}

/** Pure: the holder of one client search. */
export function searchHolderOf(
  assignedTo: number | null | undefined,
  createdBy: number | null | undefined,
  people: { holder: number | null; names: Map<number, string> },
): Holder {
  const by = assignedTo ?? createdBy ?? people.holder;
  return { userId: by, who: (by != null && people.names.get(by)) || OWNER };
}

/** The name-only person on the team each deal was last given to, by deal id. */
async function teamDealNames(businessId: number): Promise<Map<number, string>> {
  const file = await readTeam(businessId);
  const out = new Map<number, string>();
  for (const h of file?.held ?? []) {
    if (h.kind !== "deal") continue;
    const last = h.history[h.history.length - 1];
    const m = file?.members.find((x) => x.id === last?.memberId);
    // Only a person with no login: a login's deals are on the deal's own column.
    if (m && !m.userId) out.set(h.id, m.name);
    else out.delete(h.id);
  }
  return out;
}

/** Whether the account has more than one person, so a line should say who has the work. */
export async function severalPeople(businessId: number): Promise<boolean> {
  const p = await peopleNames(businessId);
  return !!p && p.names.size > 1;
}

/** Who has each of these deals, by id. */
export async function dealHolders(businessId: number, rows: Array<{ id: number; assignedTo?: number | null }>): Promise<Map<number, Holder>> {
  const [people, teamNames] = await Promise.all([peopleNames(businessId), teamDealNames(businessId)]);
  return new Map(rows.map((d) => [d.id, dealHolderOf(d.assignedTo, teamNames.get(d.id), people)]));
}

/**
 * Every open deal and every open client search, each with who has it, most recently touched
 * first. A read that fails is thrown: an empty list would say everyone has nothing.
 */
export async function heldWork(businessId: number): Promise<HeldItem[]> {
  const [people, teamNames, allDeals, searches] = await Promise.all([
    peopleNames(businessId), teamDealNames(businessId), listDeals(businessId), listSearches(businessId),
  ]);
  const out: HeldItem[] = [];
  // Open work only: open or under negotiation, from the deal's stage and its stage track (dealStanding.ts).
  const openDeals = allDeals.filter((d) => dealOpen(d));
  const names = await dealNamesOn(businessId, openDeals);
  for (const d of openDeals) {
    const h = dealHolderOf(d.assignedTo, teamNames.get(d.id), people);
    out.push({
      kind: "deal", kindLabel: "Deal", id: d.id, label: names.get(d.id) ?? dealName(d.title, { id: d.id }), stage: stageLabel(d.kind, d.stage).toLowerCase(),
      userId: h.userId, who: h.who, touchedAt: new Date(d.updatedAt as never).getTime() || 0, link: `/deals/${d.id}`,
    });
  }
  for (const s of searches) {
    // Who has it is read with the search, through its store (G3.11).
    const h = searchHolderOf(s.assignedTo, s.createdBy, people);
    out.push({
      kind: "search", kindLabel: "Client search", id: s.id, label: nameOfSearch(s), stage: null,
      userId: h.userId, who: h.who, touchedAt: s.touchedAt,
    });
  }
  return out.sort((a, b) => b.touchedAt - a.touchedAt);
}

/**
 * Each deal's name as the owner reads it (dealStanding.dealName): a deal titled only "(Company)",
 * or with no title, reads as its building's address with the company. A failed read of the
 * buildings or the people leaves the names as titled.
 */
export async function dealNamesOn(
  businessId: number,
  rows: Array<{ id: number; title: string; kind: string; propertyId?: number | null }>,
): Promise<Map<number, string>> {
  const needs = rows.filter((d) => dealName(d.title) !== d.title.trim() || !d.title.trim());
  const out = new Map(rows.map((d) => [d.id, dealName(d.title, { id: d.id })] as const));
  if (!needs.length) return out;
  const [props, parties] = await Promise.all([
    listProperties(businessId),
    partiesByDeal(businessId, needs.map((d) => d.id)),
  ]);
  const addressOf = new Map((props as Array<{ id: number; address: string | null }>).map((p) => [p.id, p.address ?? ""] as const));
  for (const d of needs) {
    const other = LISTING_ROLES[d.kind]?.other;
    const list = ((parties as Map<number, Array<{ role: string; name: string | null; contactId: number | null; isPrimary?: boolean | null }>>).get(d.id) ?? []).filter((p) => !!p.name);
    // Its company by the one rule on each role (documentRecords.ts): a listing's other side (its one primary, else its only one); a
    // rep deal's client (clientOfDeal). With none, the deal's own name, as dealName says it.
    const rules = await import("./documentRecords");
    const whoId = other ? rules.onePartyIn(list.filter((p) => p.role === other)).contactId : (await rules.clientOfDeal(businessId, d.id)).contactId;
    const company = whoId != null ? list.find((p) => Number(p.contactId) === whoId)?.name ?? null : null;
    out.set(d.id, dealName(d.title, { id: d.id, address: d.propertyId != null ? addressOf.get(d.propertyId) : null, company }));
  }
  return out;
}

/** Give a deal to a person with a login, or (null) take it off the column for a name-only person. */
export async function assignDeal(businessId: number, dealId: number, userId: number | null): Promise<boolean> {
  // Who has it is the deal's bookkeeping, written by the deal's one write (deals.ts writeDeal).
  const { dealRec, writeDeal } = await import("./entities/dealWrites");
  const rec = await dealRec(businessId, dealId);
  // Who has it is bookkeeping and not his change of the deal: nothing kept to undo, as before (item 2.8 section 10).
  if (!rec) return false;
  await writeDeal(businessId, rec, {}, "assign", { undo: "none", domain: false, columns: { assignedTo: userId } });
  return true;
}

/**
 * Give a client search to a person with a login: who has it is the search's bookkeeping, written by the search's store
 * (G3.11). False when this business has no such search; any other refusal or failure is thrown, never read as "not found".
 */
export async function assignSearch(businessId: number, searchId: number, userId: number): Promise<boolean> {
  const { SEARCH_STORE } = await import("./entities");
  const w = await SEARCH_STORE.update(businessId, searchId, {}, { columns: { assignedTo: userId } });
  if (!w.ok && w.missing) return false;
  if (!w.ok) throw new Error(w.refused);
  return true;
}

/**
 * A person taken off the account: their open deals and client searches go back to the owner,
 * so no work sits with someone who can no longer sign in. Who said or made what is not touched.
 * Returns how many moved.
 */
export async function returnWorkToOwner(businessId: number, userId: number, ownerId: number): Promise<number> {
  const db = await getDb();
  if (!db) return 0;
  // Each deal by the deal's one write (deals.ts writeDeal): a listing's through its store.
  const held = await db.select({ id: deals.id }).from(deals).where(and(eq(deals.businessId, businessId), eq(deals.assignedTo, userId)));
  const { dealRec, writeDeal } = await import("./entities/dealWrites");
  const d: Array<{ id: number }> = [];
  for (const r of held) {
    const rec = await dealRec(businessId, r.id);
    if (!rec) continue;
    await writeDeal(businessId, rec, {}, "assign", { undo: "none", domain: false, columns: { assignedTo: null } });
    d.push(r);
  }
  // A search they were given, or one they described and nobody was given since.
  // Each note through the store of what it is (G3.15: his note's or a kept page's).
  const { keepNoteColumns } = await import("../../entities/horizontal/note");
  const s = await db.select({ id: notes.id, status: notes.status }).from(notes)
    .where(and(eq(notes.businessId, businessId), or(eq(notes.assignedTo, userId), and(isNull(notes.assignedTo), eq(notes.createdBy, userId)))));
  for (const n of s) await keepNoteColumns(businessId, n, { assignedTo: ownerId });
  // Client searches are their own rows (10-16): the same rule on them, open and archived, each through the search's store
  // (G3.11), who has it read with the search.
  const { SEARCH_STORE } = await import("./entities");
  const all = await SEARCH_STORE.find(businessId, {});
  if (!Array.isArray(all)) throw new Error(all.refused);
  const theirs = all.filter((p) => p.bookkeeping.assignedTo === userId || (p.bookkeeping.assignedTo == null && p.bookkeeping.createdBy === userId));
  let sr = 0;
  for (const p of theirs) {
    const w = await SEARCH_STORE.update(businessId, p.id, {}, { columns: { assignedTo: ownerId } });
    if (!w.ok) throw new Error(w.refused);
    sr++;
  }
  return d.length + s.length + sr;
}
