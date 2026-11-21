/**
 * HIS WHOLE WORDS ON THE SAYS KEPT BEFORE BUILD-1031 W6 (for the owner's yes). Until W6 a say on a client's search kept the words
 * Claude passed for it, which could be an excerpt of his message (10-29: the sentence naming who called was cut). Each say's own
 * line in the record of changes (its "open") holds his message of the turn that opened that row, as sent. A say row can be opened
 * again by a later turn (its rows are synced), so that message is the say's own only when the words the say holds are found in it
 * whole (spacing aside): those are SURE and apply writes them. Any other is LISTED for the owner, with the message it would take,
 * and written only for a search he names (`only`). A say with no such line is unclear and left as it is. Written through the
 * search's store, so the words replaced are kept on the change's line (rule 5). No model call; no word is read for a meaning.
 */
import { getSql } from "../../db";
import { hisWordsOf } from "../../attachedTurn";

export type SayWordsRepair = {
  searchId: number; label: string;
  /** The words each say holds now, in order (searches.saidSays, or the search's one said). */
  now: string[];
  /** The words each say takes: his message of its turn; null where there is none (unclear, left as it is). */
  whole: Array<string | null>;
  /** Per say: the words it holds are found whole in that message, so the message is its own. */
  sure: boolean[];
};
/** Spacing aside (parse-only: runs of whitespace), for finding the words a say holds inside a message. Pure. */
const spaced = (t: string) => t.replace(/\s+/g, " ").trim();

/** The searches whose says hold words other than his message of their turn, with the unclear ones. Read only. */
export async function sayWordsPlan(businessId: number): Promise<SayWordsRepair[]> {
  const sql = await getSql();
  if (!sql) throw new Error("the database is not available just now");
  // The searches and their says through their own stores (2.10 B, searches); each say's opening message from its line in the record of
  // changes, the first one.
  const { rowsOf } = await import("../../entities/store");
  const { SEARCH, SEARCH_SAY } = await import("./entities/search");
  const says = (await rowsOf<{ id: number; searchId: number; position: number }>(SEARCH_SAY, businessId))
    .sort((a, b) => a.searchId - b.searchId || a.position - b.position);
  const searchById = new Map((await rowsOf<{ id: number; label: string; said: string | null; saidSays: string[] | null }>(SEARCH, businessId)).map((s) => [s.id, s] as const));
  const opened = says.length ? await sql<Array<{ recordId: number; said: string | null }>>`
    select distinct on (c."recordId") c."recordId", c.said from "recordChanges" c
     where c."businessId" = ${businessId} and c.kind = 'client_search_say' and c.op = 'open' and c."recordId" = any(${says.map((y) => y.id)})
     order by c."recordId", c.id` : [];
  const messageOf = new Map(opened.map((c) => [Number(c.recordId), c.said] as const));
  const rows = says.flatMap((y) => {
    const s = searchById.get(y.searchId);
    return s ? [{ searchId: s.id, label: s.label, said: s.said, saidSays: s.saidSays, sayId: y.id, position: y.position, message: messageOf.get(y.id) ?? null }] : [];
  });
  const bySearch = new Map<number, Array<(typeof rows)[number]>>();
  for (const r of rows) bySearch.set(r.searchId, [...(bySearch.get(r.searchId) ?? []), r]);
  const out: SayWordsRepair[] = [];
  for (const [searchId, says] of Array.from(bySearch.entries())) {
    const first = says[0];
    const now = first.saidSays?.length ? first.saidSays.map(String) : [String(first.said ?? "")];
    const whole = says.map((y) => { const w = hisWordsOf(y.message); return w ? w : null; });
    const sure = whole.map((w, i) => w !== null && !!spaced(now[i] ?? "") && spaced(w).includes(spaced(now[i] ?? ""))); // parse-only: whether stored words are a part of a stored message, no meaning
    if (whole.some((w, i) => w === null || w !== (now[i] ?? "").trim())) out.push({ searchId, label: first.label, now, whole, sure });
  }
  return out;
}

/** The searches still in the old shape: a say whose words are not his whole message (the old-shape count), and the unclear. Pure. */
export function sayWordsCounts(plan: SayWordsRepair[]): { oldShape: number; sure: number; listed: number; unclear: number } {
  const differs = (p: SayWordsRepair, i: number) => p.whole[i] !== null && p.whole[i] !== (p.now[i] ?? "").trim();
  return {
    oldShape: plan.filter((p) => p.whole.some((_, i) => differs(p, i))).length,
    sure: plan.filter((p) => p.whole.some((_, i) => differs(p, i) && p.sure[i])).length,
    listed: plan.filter((p) => p.whole.some((_, i) => differs(p, i) && !p.sure[i])).length,
    unclear: plan.filter((p) => p.whole.some((w) => w === null)).length,
  };
}

/** The plan as lines for the owner: per search, each say's words now and the words it takes. Pure. */
export function sayWordsLines(plan: SayWordsRepair[]): string[] {
  const c = sayWordsCounts(plan);
  const lines = [`${c.oldShape} client searches hold words that are not his whole message: ${c.sure} sure (written by --apply), ${c.listed} listed for the owner (written only with --search <id>); ${c.unclear} have a say with no message on file (left as they are).`];
  for (const p of plan) {
    lines.push(`- search #${p.searchId} ${p.label}:`);
    p.whole.forEach((w, i) => {
      if (w === null) lines.push(`    say ${i + 1}: no message on file; kept: ${JSON.stringify(p.now[i] ?? "")}`);
      else if (w !== (p.now[i] ?? "").trim()) lines.push(`    say ${i + 1} (${p.sure[i] ? "sure" : "listed: the words held are not found in this message"}): ${JSON.stringify(p.now[i] ?? "")}\n      takes: ${JSON.stringify(w)}`);
    });
  }
  return lines;
}

/**
 * Writes the plan: each search's sure says, and its listed ones too for the searches named in `only` (the owner's yes), through
 * its store, logged; every other say as it is. Returns searches written.
 */
export async function applySayWords(businessId: number, plan: SayWordsRepair[], only: number[] = []): Promise<number> {
  const { SEARCH_STORE } = await import("./entities");
  let written = 0;
  for (const p of plan) {
    const named = new Set(only).has(p.searchId);
    const says = p.whole.map((w, i) => (w !== null && (p.sure[i] || named) ? w : (p.now[i] ?? "")));
    if (says.every((w, i) => w === (p.now[i] ?? "").trim())) continue;
    const w = await SEARCH_STORE.update(businessId, p.searchId, { said: says[0], ...(says.length > 1 || p.now.length > 1 ? { saidSays: says } : {}) },
      { domain: true, op: "whole_words", said: "his whole message kept on each say (BUILD-1031 W6 repair)" });
    if (!w.ok) throw new Error(`search #${p.searchId}: ${JSON.stringify(w.refused)}`);
    written++;
  }
  return written;
}
