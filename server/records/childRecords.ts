/**
 * A RECORD READ CARRIES ITS OWN PARTS (the owner's FIX2 rule 3, 10-31: "Generated reads include linked child records (a survey's spaces, a
 * letter's lines)"; FIX4 B, 11-01: "a read of a saved shortlist returns its spaces and their buildings, from the shortlist record; fix the
 * read for every saved list"). Run 1's turn 23 read the Oct 4 shortlist (ranking #28) by its search and got its own fields only; its rows,
 * Pellaro and 48100 under "rent not on file, check with the broker", live in their own records (search_ranking_row), so the reply left
 * Pellaro out.
 *
 * A part is a record whose contract names this kind as its parent (defineEntity `parent`) and declares it is read with it (`read: "whole"`),
 * never a list kept here: each such record of the rows read, in its order (its position when it has one), with its facts as its contract
 * keeps them (a fact the contract hides from display left out), and its own parts one level down (a place's spaces). Each record a part
 * refers to (a fact.ref: a ranking row's listing) is named with its label, and with the records that one's contract declares it is always
 * linked to (links.required: a space's building), so a row says its space and its building from the records themselves. A part taken off
 * by a rewrite (removedAt) is not one of the record's parts now; how many were taken off is said. Reads only; a read that fails throws.
 */
import { inArray } from "drizzle-orm";
import type { EntityContract } from "../entities/defineEntity";

/** A record a part refers to, by its #id and label, with the records its contract declares it is always linked to. */
export type RefRecord = { id: number; kind: string; label: string; links?: Record<string, { id: number; kind: string; label: string }> };
export type PartRecord = { id: number; label: string; fields: Record<string, unknown>; refs?: Record<string, RefRecord>; parts?: Part[] };
export type Part = { kind: string; label: string; records: PartRecord[]; takenOff?: number };

/** How deep parts are read: a record's parts and theirs (a survey's places and each place's spaces). */
const DEPTH = 2;

/** The children of a kind read with it: each contract whose parent is it and that declares `read: "whole"`. */
export async function wholeChildrenOf(c: { name: string }): Promise<EntityContract[]> {
  const { allContracts } = await import("../entities/registry");
  return (await allContracts()).filter((x) => x.parent && x.parent.read === "whole" && x.parent.to().name === c.name);
}

/** The records of a kind by their #ids, each with its label: one read through the kind's own store. */
async function labelsOf(businessId: number, c: EntityContract, ids: number[]): Promise<Map<number, { label: string; facts: Record<string, unknown> }>> {
  const out = new Map<number, { label: string; facts: Record<string, unknown> }>();
  if (!ids.length) return out;
  const { storeOf } = await import("../entities/store");
  const found = await storeOf(c).find(businessId, {}, { where: [inArray(c.idColumn as never, ids)] });
  if (!Array.isArray(found)) throw new Error(`the records a part refers to (${c.name}) could not be read: ${found.refused}`);
  for (const r of found) out.set(Number(r.id), { label: String(r.label ?? `#${r.id}`), facts: r.facts as Record<string, unknown> });
  return out;
}

/** Each part record's references named (refs), with the links their kind declares required. */
async function withRefs(businessId: number, child: EntityContract, records: PartRecord[], raw: Map<number, Record<string, unknown>>): Promise<void> {
  const { allContracts } = await import("../entities/registry");
  const byName = new Map((await allContracts()).map((x) => [x.name, x] as const));
  const link = child.parent?.fact;
  const refFacts = Object.entries(child.facts as Record<string, { kind: string; to?: string }>).filter(([k, f]) => f.kind === "ref" && k !== link && f.to && byName.has(f.to));
  for (const [k, f] of refFacts) {
    const target = byName.get(f.to!)!;
    const ids = Array.from(new Set(records.map((r) => Number(raw.get(r.id)?.[k])).filter((n) => Number.isInteger(n) && n > 0)));
    if (!ids.length) continue;
    const got = await labelsOf(businessId, target, ids);
    // THE RECORDS IT IS ALWAYS LINKED TO (its contract's links.required: a space's building), named too.
    const tf = target.facts as Record<string, { kind: string; to?: string }>;
    const linkFacts = Array.from(new Set(((target as { links?: { required?: string[][] } }).links?.required ?? []).flat())).filter((lf) => tf[lf]?.kind === "ref" && byName.has(tf[lf].to ?? ""));
    const linked = new Map<string, Map<number, { label: string }>>();
    for (const lf of linkFacts) {
      const lids = Array.from(new Set(Array.from(got.values()).map((g) => Number(g.facts[lf])).filter((n) => Number.isInteger(n) && n > 0)));
      linked.set(lf, await labelsOf(businessId, byName.get(tf[lf].to!)!, lids));
    }
    for (const r of records) {
      const id = Number(raw.get(r.id)?.[k]);
      const g = got.get(id);
      if (!g) continue;
      const links: Record<string, { id: number; kind: string; label: string }> = {};
      for (const lf of linkFacts) {
        const lid = Number(g.facts[lf]);
        const lg = linked.get(lf)?.get(lid);
        if (lg) links[lf] = { id: lid, kind: tf[lf].to!, label: lg.label };
      }
      (r.refs ??= {})[k] = { id, kind: target.name, label: g.label, ...(Object.keys(links).length ? { links } : {}) };
    }
  }
}

/** The parts of each record read, by its #id; a record with none is not in the map. */
export async function partsOf(businessId: number, c: EntityContract, ids: number[], depth = DEPTH): Promise<Map<number, Part[]>> {
  const out = new Map<number, Part[]>();
  if (!ids.length || depth <= 0) return out;
  const { storeOf } = await import("../entities/store");
  for (const child of await wholeChildrenOf(c)) {
    const link = child.parent!.fact;
    const found = await storeOf(child).find(businessId, { [link]: ids });
    if (!Array.isArray(found)) throw new Error(`the parts of ${c.name} (${child.name}) could not be read: ${found.refused}`);
    if (!found.length) continue;
    const hidden = new Set(Object.keys((child.display as { hide?: Record<string, string> } | undefined)?.hide ?? {}));
    const removed = (child.facts as Record<string, unknown>).removedAt ? "removedAt" : null;
    const position = (child.facts as Record<string, unknown>).position ? "position" : null;
    const kept = found.filter((p) => !removed || (p.facts as Record<string, unknown>)[removed] == null);
    const keptIds = new Set(kept.map((p) => Number(p.id)));
    const grand = await partsOf(businessId, child, kept.map((p) => Number(p.id)), depth - 1);
    const byParent = new Map<number, { kept: typeof found; takenOff: number }>();
    for (const p of found) {
      const parent = Number((p.facts as Record<string, unknown>)[link]);
      const g = byParent.get(parent) ?? byParent.set(parent, { kept: [], takenOff: 0 }).get(parent)!;
      if (keptIds.has(Number(p.id))) g.kept.push(p); else g.takenOff++;
    }
    const raw = new Map(kept.map((p) => [Number(p.id), p.facts as Record<string, unknown>] as const));
    const every: PartRecord[] = [];
    for (const [parent, g] of Array.from(byParent.entries())) {
      const order = (p: (typeof found)[number]) => (position ? Number((p.facts as Record<string, unknown>)[position] ?? 0) : 0);
      const records = g.kept.slice().sort((a, b) => order(a) - order(b) || Number(a.id) - Number(b.id)).map((p) => {
        const fields = Object.fromEntries(Object.entries(p.facts as Record<string, unknown>)
          .filter(([k, v]) => k !== link && k !== removed && !hidden.has(k) && v != null && !(Array.isArray(v) && !v.length)));
        const parts = grand.get(Number(p.id));
        return { id: Number(p.id), label: String(p.label ?? `#${p.id}`), fields, ...(parts ? { parts } : {}) } as PartRecord;
      });
      every.push(...records);
      if (!records.length && !g.takenOff) continue;
      (out.get(parent) ?? out.set(parent, []).get(parent)!).push({ kind: child.name, label: String(child.plural ?? child.label), records, ...(g.takenOff ? { takenOff: g.takenOff } : {}) });
    }
    await withRefs(businessId, child, every, raw);
  }
  return out;
}
