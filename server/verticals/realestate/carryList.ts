/**
 * WHAT TO CARRY INTO THE LEASE, KEPT ON THE DEAL (Improvement 94, the part New feature 81 left).
 *
 * His history ended with three things for the lease: the letter of credit's draw terms, a typo in
 * the signed proposal both agents know about, and a rent start whose starting point was never
 * said. The negotiation history already lists them, and its page is where they are kept for the
 * deal: the newest history made for the deal (its own page, or its part of its listing's page)
 * holds the list. Writing a history makes no task (Flow 2, 10-06: it made a "Lease carry" task,
 * marked done, that nobody asked for and the chat never named). A "Lease carry: <deal>" list kept
 * before that is still read when the deal has no history page: its typed rows (G3.5 R3: carryRecords
 * and carryItems, copied once from the task's JSON by drizzle/pending/g3-5-carry-copy.ts; entities/carry.ts):
 *
 *   records   every term not agreed, as the history found it the last time it was made (made
 *             again, these are replaced: a term agreed since is gone from the list)
 *   notes     an item read in the deal's notes, kept only when its own words are there
 *   said      an item he said, kept only when its own words are in his sentence
 *
 * The lease check (the round's op from_file with review) lists them first, before its comparison, so each is looked
 * for in the draft. Nothing is sent and nothing else changes.
 */
import { getDeliverablesByBusinessId } from "../../db";
import { readDocumentValues } from "./documentValues";
import type { CarryItem } from "./negotiationHistory";

/** A deal's list: its items; the title it was kept under (null for a history page's, which nothing reads). */
type KeptCarry = { dealId: number; dealTitle: string | null; items: CarryItem[] };

/**
 * THE LIST KEPT BEFORE HISTORIES HELD IT, FROM ITS OWN ROWS (G3.5 R3): the deal's newest kept list (carryRecords) and its
 * live items in order (carryItems), read through their stores. Null when none is kept. A failed read is thrown.
 */
export async function keptCarryOf(businessId: number, dealId: number): Promise<KeptCarry | null> {
  const { CARRY_STORE, CARRY_ITEM_STORE } = await import("./entities");
  const lists = await CARRY_STORE.find(businessId, { dealId: [dealId] });
  if (!Array.isArray(lists)) throw new Error(lists.refused);
  const newest = lists[0];
  if (!newest) return null;
  const items = await CARRY_ITEM_STORE.find(businessId, { carryId: [newest.id] });
  if (!Array.isArray(items)) throw new Error(items.refused);
  const pos = (p: { bookkeeping: Record<string, unknown> }) => Number(/* rule4-ok: a sort key only, never said or stored */ p.bookkeeping.position ?? 0);
  return {
    dealId, dealTitle: String(newest.facts.dealTitle ?? ""),
    items: items.filter((p) => p.facts.removedAt == null).sort((a, b) => pos(a) - pos(b) || a.id - b.id)
      .map((p) => ({ item: String(p.facts.item ?? ""), from: p.facts.source as CarryItem["from"], ...(p.facts.notice === true ? { notice: true as const } : {}) })),
  };
}

/**
 * The list kept for a deal: the carry of the newest negotiation history made for it, its own page
 * or its part of its listing's page; else the list kept before histories held it (keptCarryOf).
 */
export async function carryOf(businessId: number, dealId: number): Promise<KeptCarry | null> {
  // Both reads throw on failure: never "nothing kept to carry", never a history page written over it.
  const pages = (await getDeliverablesByBusinessId(businessId))
    .filter((d) => d.kind === "negotiation_history")
    .sort((a, b) => b.id - a.id);
  // Each page's lists, from its own typed rows: the deal it was made on (its dealId column), the companies' deals it covers
  // (its company links), and the items for each (deliverableCarryItems).
  const values = await readDocumentValues(businessId, pages.map((d) => d.id), ["links", "carry"]);
  for (const d of pages) {
    const v = values.get(d.id) ?? {};
    // parse-only: membership in a typed list of ids
    const covers = d.dealId === dealId || (v.links?.company ?? []).includes(dealId);
    if (covers) return { dealId, dealTitle: null, items: (v.carry ?? []).filter((c) => c.dealId === dealId).map(({ dealId: _d, ...c }) => c) };
  }
  return keptCarryOf(businessId, dealId);
}

/** The lines the lease check puts first. Empty when nothing is kept for this deal. Pure. */
export function carryLines(items: CarryItem[]): string[] {
  if (!items.length) return [];
  const whence = (c: CarryItem) => (c.from === "notes" ? " (from the deal's notes)" : c.from === "said" ? " (you said)" : "");
  return [
    `Kept to carry into the lease (${items.length}): look for each in this draft.`,
    ...items.map((c) => `- ${c.item}${whence(c)}`),
    "",
  ];
}
