/**
 * THE RIGHT PANEL'S STATE OF ONE CHAT (the owner's priority, 10-21, #87 and M18: "the right panel becomes the workspace"): what
 * this chat made or changed, what of it waits for his yes, what he can do next, and what he can do with work still running.
 * Read only, per chat, from stored rows; never another chat's, never the reply's words. Shared code: it names no trade.
 *
 *   done   each record this chat's turns wrote (the record of changes, its threadId), newest first, as one line in his words:
 *          the kind by its label, what happened ("saved", "opened", "changed"), the record by its name, and its figures from
 *          its card (display.ts); where it opens (its kind's openOf), and the deal it opens when its kind opens one. A change that waits for his
 *          yes, and a step held for it in this chat (aiTasks), each with its yes and no.
 *   next   the next steps Claude wrote for this chat's newest answer (nextSteps.ts, kept as its card), each sending its sentence.
 *   ahead  what Claude said he can do with the work this chat started once it lands (the answer's note, `ahead`).
 */
import { optionalRead } from "./notRead";
import { answerCards } from "../shared/answerCards";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { aiTasks, chatMessages, heldSends, recordChanges } from "../drizzle/schema";
import { getDb } from "./db";
import { contractNamed, contractOfChangeKind, storeFor } from "./entities/store";
import { cardColumns, cardOf } from "./entities/display";
import { linksOf } from "./entities/displayLinks";
import { heldStepOf } from "./heldSteps";
import { documentKindPlural, documentKindWords } from "./entities/horizontal/documentKindWords";
import type { EntityContract } from "./entities/defineEntity";
import type { RecordKind } from "./records/types";

export type DoneItem = {
  key: string; at: number;
  /** "Deal opened: 282 Foundry Road Suite 100C" */ line: string;
  /** Its figures, as its card says them ("2,868 SF · $3.03/SF/mo Full Service"). */ meta?: string;
  /** What this chat did to it, typed, for the one summary line (1gb, the owner 11-04: "Drafted the LOI, held an email to the tenant"). */
  did?: { verb: Did; what: string; name?: string };
  /** A deal it opens on the right when tapped (RecordKind.opens). */ deal?: number;
  /** It is that deal itself, not a part of one. */ isDeal?: true;
  /** The record it is, typed: its contract and #id. */ record?: { entity: string; id: number };
  /** Where it opens (RecordKind.openOf: a document, a website, a page): the address, a document's look, and a website's or page's
   *  state (live, or its draft); listed first (L110). */ open?: { look: import("../shared/looks").DocLook | null; url: string; state?: "live" | "draft"; file?: { type: "PDF" | "Word"; download: string } };
  /** Waiting for his yes: a change of the record of changes (its id), a step held in this chat (its aiTasks id), or a message held on
   *  the one send path (its id as the sent log names it, `held-<task>:<draft>`, the id Today's Send passes; its yes is sent.approve). */
  held?: { kind: "change" | "step"; id: number } | { kind: "send"; id: string };
  /** ONE ROW PER DOCUMENT (screen-rules N3): the earlier drafts of the same document (same kind and name), newest first, folded behind it. */
  earlier?: Array<{ at: number; url: string; download?: string }>;
};
/** What a chat did to a record, typed; each said by code with a fixed verb (DID_WORDS). */
export type Did = "drafted" | "opened" | "saved" | "changed" | "held" | "held_send" | "held_step" | "read" | "marked";
const DID_WORDS: Record<Did, string> = { drafted: "drafted", opened: "opened", saved: "saved", changed: "changed", held: "waiting for your yes on", held_send: "held", held_step: "waiting for your yes on", read: "read", marked: "marked" };
/**
 * DONE IN THIS CHAT, ONE SHORT LINE (1gb, the owner's agreed rule): each record once, grouped as one phrase each, newest first,
 * by code from the typed verb and the record's kind and name: "Opened the deal on the space, drafted the letter of intent,
 * held an email to the tenant". Pure.
 */
/** One record's phrase, by code from its typed verb, kind and name; null when it carries none. Pure. */
export function didPhrase(d: Pick<DoneItem, "did">): string | null {
  if (!d.did) return null;
  return d.did.verb === "held_send" ? `held the ${d.did.what}${d.did.name ? ` to ${d.did.name}` : ""}`
    : d.did.verb === "read" ? `read ${d.did.name ?? d.did.what}`
    : `${DID_WORDS[d.did.verb]} the ${d.did.what}${d.did.name ? `${d.did.verb === "opened" ? " on" : ":"} ${d.did.name}` : ""}`;
}
export function doneSummary(done: DoneItem[]): string {
  const phrases: string[] = [];
  const said = new Set<string>();
  for (const d of done) {
    const p = didPhrase(d);
    if (!p || said.has(p)) continue;
    said.add(p); phrases.push(p);
  }
  const s = phrases.join(", ");
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}
export type Workspace = { done: DoneItem[]; /** The one short line of what this chat did (doneSummary). */ summary: string; next: Array<{ label: string; say: string; why?: string; look?: import("../shared/looks").ActionLook }>; ahead: string[]; /** When his last question in this chat was asked (ms). */ newSince?: number;
  /** NOW (R2 panel, spec B3): the deal this chat worked on last (its newest done record's deal), shown live in the panel. */ current?: number };

/** How many records the panel lists, newest first (the rest are in his places). */
const MOST = 40;
/** The change kind of a field he added on a record: its line names the record's kind in its patch ("market_listing:key"). */
const CUSTOM_VALUE = "custom_value";

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
/** The op every write of a file's read carries (the stores' op "import"): what one file saved is one line (#91). */
const FROM_A_FILE = "import";
/** A contract's fact that refers to an upload (a reading's file, a building's "read from"), by name; null when it has none. Pure. */
function uploadFactOf(c: EntityContract): string | null {
  for (const [name, f] of Object.entries(c.facts as Record<string, { kind?: string; to?: string }>)) if (f?.kind === "ref" && f.to === "upload") return name;
  return null;
}

/** The ops that only mark a record (a letter out of date, a record replaced by a newer one): said in one line per kind, not as changes. */
const MARK_OPS = new Set(["out_of_date", "supersede"]);

/**
 * THE MARKS IN ONE LINE EACH (the plan 11-02, step 10): documents by their kind and what marked them, counted ("Marked out of date:
 * 4 older letters of intent"); any other record by its name and the one of its kind made just before the mark in this chat, which
 * replaced it ("Round 2 replaced by Round 3"), else by its name alone ("Round 2 replaced"). Read from the typed ops and records only.
 */
async function markedLines(businessId: number, marked: Array<{ g: { c: EntityContract; id: number; at: number; ops: Set<string>; markLine: number | null }; label: string; kind: string | null }>,
  lines: Array<{ id: number; kind: string; recordId: number; op: string; before: unknown; createdAt: Date | string }>, contractOfLine: (l: never) => EntityContract | undefined): Promise<DoneItem[]> {
  const out: DoneItem[] = [];
  const docs = new Map<string, { op: string; kind: string; ids: number[]; at: number }>();
  for (const m of marked) {
    const op = m.g.ops.has("supersede") ? "supersede" : "out_of_date";
    if (m.kind != null) {
      const d = docs.get(`${op}:${m.kind}`) ?? { op, kind: m.kind, ids: [], at: m.g.at };
      d.ids.push(m.g.id); d.at = Math.max(d.at, m.g.at);
      docs.set(`${op}:${m.kind}`, d);
      continue;
    }
    // The record of its kind made in this chat just before the mark (lines are newest first): the one that replaced it.
    const by = m.g.markLine == null ? undefined : lines.find((l) => l.id < m.g.markLine! && l.recordId !== m.g.id && l.op !== "update" && !MARK_OPS.has(l.op)
      && !Object.keys((l.before ?? {}) as object).length && contractOfLine(l as never)?.name === m.g.c.name);
    const byRow = by ? await storeFor(m.g.c.name)?.get(businessId, by.recordId) : null;
    const byLabel = String(byRow?.label ?? "").trim();
    const named = m.label || cap(m.g.c.label);
    out.push({ key: `${m.g.c.name}:${m.g.id}`, at: m.g.at, record: { entity: m.g.c.name, id: m.g.id },
      line: op === "supersede" ? `${named} replaced${byLabel ? ` by ${byLabel}` : ""}` : `${named} marked out of date` });
  }
  for (const d of Array.from(docs.values())) {
    const what = d.ids.length === 1 ? documentKindWords(d.kind).toLowerCase() : documentKindPlural(d.kind);
    out.push({ key: `marked:${d.op}:${d.kind}`, at: d.at,
      line: `${d.op === "supersede" ? "Replaced by a newer version" : "Marked out of date"}: ${d.ids.length} older ${what}` });
  }
  return out;
}

/** This chat's state for the panel. `kinds`: the business's record kinds (only theirs are listed). A read that fails is thrown. */
export async function chatWorkspace(businessId: number, thread: number, kinds: RecordKind[], tz: string): Promise<Workspace> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const threadIs = thread === 0 ? null : thread;
  const lines = threadIs == null ? [] : await db.select({ id: recordChanges.id, kind: recordChanges.kind, recordId: recordChanges.recordId, op: recordChanges.op,
    status: recordChanges.status, before: recordChanges.before, patch: recordChanges.patch, after: recordChanges.after, createdAt: recordChanges.createdAt, key: recordChanges.idempotencyKey })
    .from(recordChanges).where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.threadId, threadIs), inArray(recordChanges.status, ["applied", "held"])))
    .orderBy(desc(recordChanges.id)).limit(2000);
  const doors = new Set(kinds.flatMap((k) => k.entities ?? []));
  const contractOfLine = (l: (typeof lines)[number]): EntityContract | undefined => {
    const c = contractOfChangeKind(l.kind) ?? (l.kind === CUSTOM_VALUE ? contractNamed(String(Object.keys((l.patch ?? {}) as object)[0] ?? "").split(":")[0]) : undefined);
    return c && doors.has(c.name) ? c : undefined;
  };
  type Group = { c: EntityContract; id: number; at: number; made: boolean; held: number | null; ops: Set<string>; markLine: number | null };
  const groups = new Map<string, Group>();
  // WHAT A FILE'S READ SAVED IS ONE LINE PER FILE (#91, the owner 10-22: an upload listed every saved space as its own line,
  // 551 lines). The files this chat's reads wrote from, by the upload each change's typed values name; then, per file, its
  // records counted from the stores (a reading said as its listing), "Saved from <file>: 551 listings on the market, 184
  // buildings". The kinds so counted are not listed again one by one.
  const files = new Map<number, number>();
  const viaFile = new Map<string, { c: EntityContract; fact: string }>();
  for (const l of lines) {
    const c = contractOfLine(l);
    const fact = c ? uploadFactOf(c) : null;
    if (!c || !fact || l.op !== FROM_A_FILE || l.status !== "applied") continue;
    const values = { ...((l.before ?? {}) as Record<string, unknown>), ...((l.after ?? {}) as Record<string, unknown>), ...((l.patch ?? {}) as Record<string, unknown>) };
    const file = Number(values[fact]);
    if (!Number.isInteger(file) || file <= 0) continue;
    files.set(file, Math.max(files.get(file) ?? 0, new Date(l.createdAt).getTime()));
    viaFile.set(c.name, { c, fact });
  }
  type FileCount = { c: EntityContract; ids: Set<number> };
  const fileLines: DoneItem[] = [];
  const countedKinds = new Set<string>();
  if (files.size) {
    // Each file by its name, through the upload's own store.
    const uploads = storeFor("upload");
    const named = new Map<number, string>();
    for (const id of Array.from(files.keys())) { const u = await uploads?.get(businessId, id); if (u) named.set(id, u.label); }
    const said = new Map<number, Map<string, FileCount>>();
    for (const { c, fact } of Array.from(viaFile.values())) {
      const up = c.parent && doors.has(c.parent.to().name) ? c.parent : null;
      const into = up ? up.to() : c;
      const store = storeFor(c.name);
      if (!store) continue;
      // By the fact's own column (a file's read is not one of a record's searches, so it is not a filter of the contract's).
      const column = (c.facts as Record<string, { column?: unknown }>)[fact]?.column;
      if (!column) continue;
      const found = await store.find(businessId, {}, { where: [inArray(column as never, Array.from(files.keys()))] });
      // A kind whose records could not be found by their file stays listed one by one.
      if (!Array.isArray(found)) continue;
      countedKinds.add(c.name); countedKinds.add(into.name);
      for (const r of found) {
        const facts = r.facts as Record<string, unknown>;
        const file = Number(facts[fact]);
        const id = up ? Number(facts[up.fact]) : r.id;
        if (!files.has(file) || !Number.isInteger(id) || id <= 0) continue;
        const m = said.get(file) ?? new Map<string, FileCount>();
        const k = m.get(into.name) ?? { c: into, ids: new Set<number>() };
        k.ids.add(id);
        m.set(into.name, k);
        said.set(file, m);
      }
    }
    for (const [file, m] of Array.from(said.entries())) {
      const parts = Array.from(m.values()).sort((a, b) => b.ids.size - a.ids.size)
        .map((k) => `${k.ids.size.toLocaleString("en-US")} ${k.ids.size === 1 ? k.c.label : k.c.plural ?? `${k.c.label}s`}`);
      fileLines.push({ key: `file:${file}`, at: files.get(file)!, line: `Saved from ${named.get(file) ?? "your upload"}: ${parts.join(", ")}`,
        did: { verb: "read", what: "file", name: `${named.get(file) ?? "your upload"} (${parts.join(", ")})` } });
    }
  }
  for (const l of lines) {
    const c = contractOfLine(l);
    if (!c) continue;
    // Said on its file's line.
    if (l.op === FROM_A_FILE && l.status === "applied" && countedKinds.has(c.name)) continue;
    const key = `${c.name}:${l.recordId}`;
    const g = groups.get(key) ?? { c, id: l.recordId, at: new Date(l.createdAt).getTime(), made: false, held: null, ops: new Set<string>(), markLine: null };
    // Made in this chat: its line of making (nothing before it, and no correction of facts already on file).
    if (l.op !== "update" && l.kind !== CUSTOM_VALUE && !Object.keys((l.before ?? {}) as object).length) g.made = true;
    if (l.status === "held" && g.held == null) g.held = l.id;
    g.ops.add(l.op);
    if (MARK_OPS.has(l.op) && g.markLine == null) g.markLine = l.id;
    groups.set(key, g);
  }
  // EACH RECORD IS SAID AS ITSELF (tracker 21-25 T4, TRACE item 10): a change to a part of another record (a ranking under a client
  // search) is never said as "<that record> changed", since none of that record's own facts moved.
  const seen = new Set<string>();
  const done: DoneItem[] = [];
  const marked: Array<{ g: Group; label: string; kind: string | null }> = [];
  for (const g0 of Array.from(groups.values())) {
    if (done.length >= MOST) break;
    const g = g0;
    const p = await storeFor(g.c.name)?.get(businessId, g.id);
    if (!p || seen.has(`${g.c.name}:${g.id}`)) continue;
    seen.add(`${g.c.name}:${g.id}`);
    // ONLY MARKED IN THIS CHAT (out of date, or replaced by a newer one): said together below, never one "changed" row each (the plan
    // 11-02, step 10: four "Document changed" rows that were out-of-date marks; "Round of terms changed: Round 2" when it was replaced).
    if (!g.made && g.held == null && Array.from(g.ops).every((op) => MARK_OPS.has(op))) {
      const kindOf = (p.facts as Record<string, unknown>).kind;
      marked.push({ g, label: String(p.label ?? "").trim(), kind: g.c.name === "document" && typeof kindOf === "string" ? kindOf : null });
      continue;
    }
    const kind = kinds.find((k) => (k.entities ?? []).includes(g.c.name)); // parse-only: membership of a contract's name in a kind's typed list of contracts
    // A bookkeeping part (RecordKind.partOnly: a ranking kept under a client search) is never its own line (R1 round 2 item 8).
    if (kind?.partOnly && g.held == null) continue;
    const opens = kind?.opens?.({ id: p.id, label: p.label, fields: p.facts as Record<string, unknown> });
    // The deal itself, not a part of one: its kind opens the record it is given, whatever its id.
    const STAND_IN = 2 ** 31 - 1;
    const isDeal = kind?.opens?.({ id: STAND_IN, label: p.label, fields: p.facts as Record<string, unknown> })?.deal === STAND_IN;
    // Its card's cells, figures first, each one stated; none when it has no card. Its links by the linked records' names
    // (displayLinks.ts linksOf; reg-display): a link not found has no cell.
    const [linked] = await linksOf(businessId, g.c, [p]);
    const card = cardOf(g.c, linked, tz);
    const columns = card ? cardColumns(g.c) : [];
    const cells = (card?.cells ?? []).map((x, i) => ({ x, figure: !!columns[i]?.figure })).filter(({ x }) => x.sort != null);
    const meta = [...cells.filter((c) => c.figure), ...cells.filter((c) => !c.figure)].map(({ x }) => x.text).join(" · ");
    // Its name: its label, else its summary (an entry of his knowledge names nothing it is about); none is said as none, never ": ".
    const named = String(p.label ?? "").trim() || String((p.facts as Record<string, unknown>).summary ?? "").trim();
    // A deal opened is said as opened; any other record made, as saved.
    const verb = g.held != null ? "" : g.made ? (isDeal ? "opened" : "saved") : "changed";
    // A document made in this chat is drafted, said by its own kind ("letter of intent"); any other record by its kind's label.
    const docKind = g.c.name === "document" ? (p.facts as Record<string, unknown>).kind : undefined;
    // resolver-ok: a document kind's word put in lower case for the sentence; the === is a typeof test, no record is found by a name
    // A record said by its own typed word when its contract names one (EntitySpec.wordBy: a contact's "company" or "person").
    const ownWord = g.c.wordBy ? (p.facts as Record<string, unknown>)[g.c.wordBy] : undefined;
    const word = typeof ownWord === "string" && ownWord ? ownWord : g.c.label;
    const what = typeof docKind === "string" ? documentKindWords(docKind).toLowerCase() : isDeal ? "deal" : word;
    const did: Did = g.held != null ? "held" : g.made ? (isDeal ? "opened" : typeof docKind === "string" ? "drafted" : "saved") : "changed";
    done.push({
      key: `${g.c.name}:${g.id}`, at: g.at, record: { entity: g.c.name, id: g.id },
      line: g.held != null ? `${cap(word)}: ${named}, a change waiting for your yes` : `${cap(word)} ${verb}${named ? `: ${named}` : ""}`,
      ...(meta ? { meta } : {}),
      did: { verb: did, what, ...(named && typeof docKind !== "string" ? { name: named } : {}) },
      ...(opens?.deal ? { deal: opens.deal } : {}),
      ...(isDeal ? { isDeal: true } : {}),
      ...(g.held != null ? { held: { kind: "change" as const, id: g.held } } : {}),
    });
  }
  // WHERE EACH OPENS, THOSE FIRST (L110; tracker 21-25 T4: the thing just made with a working link): each kind's own openOf, read
  // once for the ids on the panel; a document by its look.
  for (const k of kinds.filter((x) => x.openOf)) {
    const mine = done.filter((d) => d.record && (k.entities ?? []).indexOf(d.record.entity) >= 0);
    if (!mine.length) continue;
    const found = await k.openOf!(businessId, mine.map((d) => d.record!.id));
    for (const d of mine) { const o = found.get(d.record!.id); if (o) d.open = { look: o.look, url: o.open, ...(o.state ? { state: o.state } : {}), ...(o.file ? { file: o.file } : {}) }; }
  }
  done.push(...fileLines);
  done.push(...await markedLines(businessId, marked, lines, contractOfLine));
  // A record that opens a deal already listed (its round, a person on it) is that deal's: said once, as the deal.
  const deals = new Set(done.filter((d) => d.isDeal).map((d) => d.deal));
  for (let i = done.length - 1; i >= 0; i--) if (done[i].deal != null && deals.has(done[i].deal) && !done[i].isDeal && !done[i].held) done.splice(i, 1);
  // THE STEPS HELD FOR HIS YES IN THIS CHAT (a send, a page published): each by its own title, with its yes and no.
  const held = await db.select({ id: aiTasks.id, title: aiTasks.title, payload: aiTasks.payload, createdAt: aiTasks.createdAt }).from(aiTasks)
    .where(and(eq(aiTasks.businessId, businessId), eq(aiTasks.status, "awaiting_approval"))).orderBy(desc(aiTasks.id));
  for (const t of held) {
    const step = heldStepOf(t.payload);
    if (!step || (step.thread ?? 0) !== thread) continue;
    done.push({ key: `step:${t.id}`, at: new Date(t.createdAt).getTime(), line: `${t.title}, waiting for your yes`, held: { kind: "step", id: t.id },
      did: { verb: "held_step", what: t.title.charAt(0).toLowerCase() + t.title.slice(1) } });
  }
  // THE MESSAGES HELD FOR HIS YES ON THE ONE SEND PATH (2.6 B1, the desk on batch A: a held letter is a heldSends row, and the panel
  // listed only aiTasks steps, so a letter held in chat never showed). The same list Today shows (verticalModule.ts heldSendsFor), each
  // whose row this chat's turn made (its held_send change line carries this chat), by its own title, with its yes and no.
  // Its rows read through their contract (HELD_SEND's store), by the ids this chat's change lines name (the build's hand-reads check).
  const heldIds = Array.from(new Set(lines.filter((l) => l.kind === "held_send").map((l) => l.recordId)));
  if (heldIds.length) {
    const { HELD_SEND } = await import("./entities/horizontal/heldSend");
    const { rowsOf } = await import("./entities/store");
    const mine = await rowsOf<typeof heldSends.$inferSelect>(HELD_SEND as never, businessId, { status: ["held"] }, { where: [inArray(heldSends.id, heldIds)] });
    const ours = new Set(mine.map((r) => `${r.taskId}:${r.draftId}`));
    if (ours.size) {
      const { heldSendsFor } = await import("./verticalModule");
      for (const h of await heldSendsFor(businessId)) {
        if (!ours.has(h.id)) continue;
        done.push({ key: `send:${h.id}`, at: new Date(h.at).getTime(), line: `${h.what}, to ${h.to.name}, waiting for your yes`, held: { kind: "send", id: `held-${h.id}` },
          did: { verb: "held_send", what: h.what.charAt(0).toLowerCase() + h.what.slice(1), name: h.to.name } });
      }
    }
  }
  // Newest first, what opens by its own address before everything else.
  done.sort((a, b) => Number(!!b.open) - Number(!!a.open) || b.at - a.at);
  // THE ANSWERS TO THIS CHAT'S LATEST ASK (its answer, and the messages of work it started): the newest one's next steps (the
  // card marked next) and what it said he can do once the work lands. Asked again and not yet answered: none, so the steps
  // of an earlier question are never offered for the state after it.
  const inChat = and(eq(chatMessages.businessId, businessId), threadIs == null ? undefined : eq(chatMessages.threadId, threadIs));
  const [asked] = await db.select({ id: chatMessages.id, at: chatMessages.createdAt }).from(chatMessages).where(and(inChat, eq(chatMessages.role, "user"))).orderBy(desc(chatMessages.id)).limit(1);
  type Meta = { cards?: Array<{ next?: boolean; actions?: Array<{ label: string; prompt: string; look?: import("../shared/looks").ActionLook; on?: { type: string; id: number }; action?: string }>; rows?: Array<{ name: string; meta?: string }> }>; ahead?: unknown };
  const answers = (await db.select({ metadata: chatMessages.metadata }).from(chatMessages)
    .where(and(inChat, eq(chatMessages.role, "assistant"), asked ? gt(chatMessages.id, asked.id) : undefined)).orderBy(desc(chatMessages.id)).limit(20))
    .map((m) => (m.metadata ?? {}) as Meta);
  // As the screen shows the answer's cards (shared/answerCards.ts, L110): at most two next steps.
  const nextCard = answers.map((m) => answerCards(m.cards ?? []).find((c) => c?.next === true)).find(Boolean);
  // A STEP ABOUT A RECORD IS SHOWN ONLY WHILE THAT RECORD IS OPEN, ITS LINE READ FROM THE RECORD AS IT IS NOW (the owner 10-25: the
  // panel kept a step after its deal closed, and the line kept when the reply was given). A step about no record keeps no line.
  const { recordOpenFor } = await import("./verticalModule");
  const { stepReason, reasonsOnce, forAction } = await import("./stepReason");
  // Its button and sentence built again from its typed action and the record's name as stored now (stepActions.ts, the owner 10-25).
  const { recordName, stepWords, actionNamesPerson } = await import("./stepActions");
  const nextBuilt = (await Promise.all((nextCard?.actions ?? []).map(async (a) => {
    const on = a.on;
    if (!a.action) return null;
    if (on && (await recordOpenFor(businessId, on.type, on.id).catch(() => null)) === false) return null;
    const words = stepWords(a.action, on ? await recordName(businessId, on, { person: actionNamesPerson(a.action) }).catch((e) => optionalRead("recordName (an empty answer is used in its place)", e) ?? null) : null);
    if (!words) return null;
    const sendW = a.action === "send" && on ? await (await import("./stepActions")).sendWordsOf(businessId, on).catch((e) => optionalRead("sendWordsOf (an empty answer is used in its place)", e) ?? null) : null; // L154
    const why = on ? await stepReason(businessId, on).catch((e) => optionalRead("stepReason (an empty answer is used in its place)", e) ?? null) : null;
    return { label: sendW?.label ?? words.label, say: sendW?.say ?? words.say, ...(a.look ? { look: a.look } : {}), parts: forAction(why, a.action) };
  }))).filter((s): s is NonNullable<typeof s> => !!s);
  // Each held message said on the first row that names it only (R1 P1 7), in the rows' order.
  const nextLines = reasonsOnce(nextBuilt.map((s) => s.parts));
  const next = nextBuilt.map(({ parts: _p, ...s }, i) => (nextLines[i] ? { ...s, why: nextLines[i] } : s));
  const aheadOf = answers.find((m) => Array.isArray(m.ahead) && m.ahead.length)?.ahead as unknown[] | undefined;
  const ahead = (aheadOf ?? []).filter((x): x is string => typeof x === "string" && !!x.trim());
  // WHAT IS NEW SINCE HIS LAST QUESTION (L110: the panel's one line of guidance): the moment he asked it; a line made since is new.
  // Each row says the same phrase as the summary ("Drafted the letter of intent"), never "Document saved:"; a held one keeps its own line.
  for (const d of done) { const p = didPhrase(d); if (p && !d.held) d.line = cap(p); }
  // ONE ROW PER DOCUMENT (screen-rules N3, the owner 11-04: one letter drafted three times showed three rows with three Opens): the drafts
  // of one document (its typed kind and name) are one row, the newest, whose Open and Download open the newest; the others fold behind it.
  const byDoc = new Map<string, DoneItem>();
  for (const d of [...done].sort((a, b) => b.at - a.at)) {
    if (!d.open || !d.did || d.held) continue;
    const k = `${d.did.what}|${d.did.name ?? ""}`;
    const first = byDoc.get(k);
    if (!first) { byDoc.set(k, d); continue; }
    (first.earlier ??= []).push({ at: d.at, url: d.open.url, ...(d.open.file ? { download: d.open.file.download } : {}) });
    done.splice(done.indexOf(d), 1);
  }
  const current = [...done].sort((a, b) => b.at - a.at).find((d) => d.deal != null)?.deal;
  return { done, summary: doneSummary(done), next, ahead, ...(asked?.at ? { newSince: new Date(asked.at).getTime() } : {}), ...(current != null ? { current } : {}) };
}
