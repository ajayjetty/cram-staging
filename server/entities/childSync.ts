/**
 * ONE LIST OF CHILD ROWS UNDER ONE PARENT, WRITTEN THROUGH ITS OWN STORE (2.10 part B; moved here from searchParts.ts so a link kind's
 * rows have one writer): the list is made to hold `wanted`, in order. The row of each place is written over where it differs (only the
 * facts that differ), a new one is made after the last place ever used, and a row past the list is marked taken off (never deleted,
 * rule 5). Each write through the store, logged there (its change line), in the caller's transaction. The rows' ids in order.
 * `what`: the list in his words, for the refusal said when a write is turned back ("a client search's says").
 */
import { sameValue } from "../../shared/sameValue";
import { nullsStated } from "./stated";
import { keyOn } from "./defineEntity";
import type { EntityStore, StoreCtx, Written } from "./store";

type Facts = Record<string, unknown>;
/** A refused child write, thrown so the transaction leaves none of the parent's rows: our fault, said. */
const ok = (w: Written, what: string): void => { if (!w.ok) throw new Error(`${what} was not written: ${w.refused}`); };
/** Only the facts that hold a value (a new row takes no none). Pure. */
const given = (f: Facts): Facts => Object.fromEntries(Object.entries(f).filter(([, v]) => v != null));

export async function syncChildRows(store: EntityStore, businessId: number, parentFact: string, parentId: number, wanted: Facts[], ctx: StoreCtx, what: string,
  /** Facts a new row is made with and never written again (a say's chat, #118). */ onCreate: Facts = {}): Promise<number[]> {
  const every = await store.find(businessId, { [parentFact]: [parentId] }, { withRemoved: true });
  if (!Array.isArray(every)) throw new Error(`${what} could not be read: ${every.refused}`);
  // Every child table marks a row taken off in its contract's `removable` column (removedAt, or a brief line's replacedAt).
  const removable = store.contract.removable;
  if (!removable) throw new Error(`${what}: its rows are never taken off (no removable on ${store.contract.name})`);
  const mark = keyOn(store.contract.table, removable.column);
  const current = every.filter((p) => p.bookkeeping[mark] == null).sort((a, b) => Number(a.facts.position) - Number(b.facts.position));
  let next = every.reduce((m, p) => Math.max(m, Number(p.facts.position) + 1), 0);
  const ids: number[] = [];
  for (let i = 0; i < wanted.length; i++) {
    const want = wanted[i];
    const had = current[i];
    if (had) {
      const moved = Object.fromEntries(Object.entries(want).filter(([k, v]) => !sameValue(had.facts[k] ?? null, v ?? null)));
      if (Object.keys(moved).length) ok(await store.update(businessId, had.id, moved, { ...ctx, domain: true, clear: nullsStated(moved) }), what);
      ids.push(had.id);
    } else {
      const w = await store.create(businessId, { [parentFact]: parentId, position: next++, ...given(want), ...given(onCreate) }, ctx);
      ok(w, what);
      ids.push((w as Extract<Written, { ok: true }>).id);
    }
  }
  for (const gone of current.slice(wanted.length)) ok(await store.remove(businessId, gone.id, ctx), what);
  return ids;
}
