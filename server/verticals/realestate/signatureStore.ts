/**
 * THE SIGNATURES ON A DEAL, ON THEIR STORES (G3.5 R3, 10-17; entities/signatures.ts is the contract).
 *
 * One record per deal (signatureRecords) keyed to the task that carries it, each signature block read off a signed copy a
 * row of signatureBlocks and each side he says accepted a row of signatureWords. A newer read of a side, or his word again
 * for it, takes the older one's place: the older is marked `removedAt` (rule 5) and no reader shows it. Every write goes
 * through the stores under the record's version (a write on what was read before another is refused, `stale`). A read
 * that fails throws: it is never "nothing kept".
 */
import { RefusedWrite, type Written } from "../../entities/store";
import type { Projection } from "../../entities/defineEntity";
import { inOneTransaction } from "../../tenant";

/** A block as read off the file: the side, the name, signed or not, the date as the file writes it, the file's own words. */
export type Block = { rowId?: number; party: string; name: string | null; signed: boolean; date: string | null; quote: string; file: string; scanned?: true };
/** His word that a side accepted: the day of the acceptance, and the day he said so when he gave that day himself. */
export type ByWord = { rowId?: number; party: string; acceptedOn: string; toldOn?: string; said: string };
export type SignatureRecord = { recordId: number; version: number; taskId: number; dealId: number; dealTitle: string; blocks: Block[]; byWord: ByWord[] };

const stores = async () => {
  const s = await import("./entities");
  return { record: s.SIGNATURES_STORE, block: s.SIGNATURE_BLOCK_STORE, word: s.SIGNATURE_WORD_STORE };
};
const posOf = (p: Projection) => Number(p.facts.position ?? 0); // rule4-ok: a row's place in its list, bookkeeping for order
const live = (p: Projection) => p.facts.removedAt == null;
const inOrder = (a: Projection, b: Projection) => posOf(a) - posOf(b) || a.id - b.id;

async function found(p: Promise<Projection[] | { refused: string }>): Promise<Projection[]> {
  const r = await p;
  if (!Array.isArray(r)) throw new Error(r.refused);
  return r;
}
const must = (w: Written): Extract<Written, { ok: true }> => {
  if (!w.ok) throw new RefusedWrite(w.refused);
  return w;
};

/** Every record of the business (only those matching the contract's `filter`), each with its live blocks and words in order. */
export async function signatureRecords(businessId: number, filter: Record<string, unknown> = {}): Promise<SignatureRecord[]> {
  const s = await stores();
  const recs = await found(s.record.find(businessId, filter));
  if (!recs.length) return [];
  const ids = recs.map((r) => r.id);
  const blocks = (await found(s.block.find(businessId, { signaturesId: ids }))).filter(live).sort(inOrder);
  const words = (await found(s.word.find(businessId, { signaturesId: ids }))).filter(live).sort(inOrder);
  return recs.map((r) => ({
    recordId: r.id, version: Number(r.bookkeeping.version ?? 0), taskId: Number(r.facts.taskId), dealId: Number(r.facts.dealId), dealTitle: String(r.facts.dealTitle ?? ""), // rule4-ok: a record's own version counter, bookkeeping not a value
    blocks: blocks.filter((b) => Number(b.facts.signaturesId) === r.id).map((b) => ({
      rowId: b.id, party: String(b.facts.party ?? ""), name: (b.facts.signerName as string | null) ?? null, signed: b.facts.signed === true,
      date: (b.facts.dateWritten as string | null) ?? null, quote: String(b.facts.quote ?? ""), file: String(b.facts.fileName ?? ""), ...(b.facts.scanned === true ? { scanned: true as const } : {}),
    })),
    byWord: words.filter((w) => Number(w.facts.signaturesId) === r.id).map((w) => ({
      rowId: w.id, party: String(w.facts.party ?? ""), acceptedOn: String(w.facts.acceptedOn ?? ""), ...(w.facts.toldOn ? { toldOn: String(w.facts.toldOn) } : {}), said: String(w.facts.said ?? ""),
    })),
  }));
}

const blockFacts = (b: Block) => Object.fromEntries(Object.entries({
  party: b.party, signerName: b.name, signed: b.signed, dateWritten: b.signed ? b.date : null, quote: b.quote || null, fileName: b.file, scanned: b.scanned ?? null,
}).filter(([, v]) => v !== null && v !== undefined));
const wordFacts = (w: ByWord) => Object.fromEntries(Object.entries({ party: w.party, acceptedOn: w.acceptedOn, toldOn: w.toldOn ?? null, said: w.said }).filter(([, v]) => v !== null && v !== undefined));

/**
 * The record's blocks and words as they are now: each one with no row is made (in order, after the others); each row no
 * longer among them is marked taken off (a newer read or word took its place). Inside the caller's transaction.
 */
async function writeLists(businessId: number, recordId: number, was: Pick<SignatureRecord, "blocks" | "byWord">, now: Pick<SignatureRecord, "blocks" | "byWord">, ctx: { op: string; said?: string }): Promise<void> {
  const s = await stores();
  const off = new Date().toISOString();
  const lists = [
    { store: s.block, was: was.blocks, now: now.blocks, facts: blockFacts as (x: Block | ByWord) => Record<string, unknown> },
    { store: s.word, was: was.byWord, now: now.byWord, facts: wordFacts as (x: Block | ByWord) => Record<string, unknown> },
  ];
  for (const l of lists) {
    const all = await found(l.store.find(businessId, { signaturesId: [recordId] }));
    let pos = all.reduce((m, r) => Math.max(m, posOf(r)), 0);
    const kept = new Set(l.now.map((x) => x.rowId).filter((x): x is number => x != null));
    for (const x of l.was) if (x.rowId != null && !kept.has(x.rowId)) must(await l.store.update(businessId, x.rowId, { removedAt: off }, { domain: true, op: ctx.op, said: ctx.said }));
    for (const x of l.now) {
      if (x.rowId != null) continue;
      const made = must(await l.store.create(businessId, { signaturesId: recordId, ...l.facts(x) }, { op: ctx.op, said: ctx.said, columns: { position: ++pos } }));
      x.rowId = made.id;
    }
  }
}

/** A new record with its blocks and words, its task made by `makeTask` in the same transaction: all or none. */
export async function insertSignatures(businessId: number, makeTask: () => Promise<number>, k: { dealId: number; dealTitle: string; blocks: Block[]; byWord: ByWord[] }, ctx: { op: string; said?: string }): Promise<{ taskId: number; recordId: number }> {
  const s = await stores();
  return inOneTransaction(businessId, async () => {
    const taskId = await makeTask();
    const rec = must(await s.record.create(businessId, { taskId, dealId: k.dealId, dealTitle: k.dealTitle }, { op: ctx.op, said: ctx.said }));
    await writeLists(businessId, rec.id, { blocks: [], byWord: [] }, k, ctx);
    return { taskId, recordId: rec.id };
  });
}

/** The record written back only if it is still at the version read; `stale`: another write came first, nothing written. */
export async function saveSignatures(businessId: number, was: SignatureRecord, now: Pick<SignatureRecord, "blocks" | "byWord">, ctx: { op: string; said?: string }): Promise<{ ok: true } | { ok: false; stale: true }> {
  const s = await stores();
  return inOneTransaction(businessId, async () => {
    const head = await s.record.update(businessId, was.recordId, {}, { domain: true, expectVersion: was.version, op: ctx.op, said: ctx.said });
    if (!head.ok) {
      if (head.stale) return { ok: false as const, stale: true as const };
      throw new RefusedWrite(head.refused);
    }
    await writeLists(businessId, was.recordId, was, now, ctx);
    return { ok: true as const };
  });
}
