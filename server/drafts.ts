/**
 * THE DRAFT DOOR (the owner's spec 10-22, HORIZONTAL-ONE-WAY): the one code that writes a draft. Claude writes the content from his
 * records; this keeps it as a version, says what it shows, and never sends, posts or publishes anything (draftAct.ts does, on his yes).
 *
 *  - A NEW VERSION, NEVER AN OVERWRITE: a draft that revises another is a new row pointing back to it; the one it revises is marked
 *    superseded. A page keeps one address across its versions.
 *  - LIVING CONTENT (a page) stores no copied figure: its content carries each bound figure's marker, {{marker}}, and its bindings
 *    say which view, row and column each is read from; it is rendered from the views every time it is shown (draftValues.ts).
 *    ONE-OFF CONTENT (a post, an email, a document) stores a snapshot: its bound figures are read now and written into its words.
 *  - THE NUMBER CHECK: every figure, web address, email address and phone number Claude wrote in the content itself must appear in
 *    what his records answered in this turn (query_sql and query_records, noted by the chat: turnPayload.ts recordsReadThisTurn) or in
 *    his business profile. One that does not is flagged on the draft and said in the reply. A bound figure whose record or value is not on file is flagged the same way. A flag never stops a save.
 *  - MISSING DATA IS NAMED, never invented: a bound value not on file is written "not on file" where it stands.
 * Shared code: it names no trade (a link's record kinds are the shared schema's tables).
 */
import { optionalRead } from "./notRead";
import { and, desc, eq, inArray } from "drizzle-orm";
import { draftLinks, drafts } from "../drizzle/schema";
import {
  DRAFT_ACTION_STORE, DRAFT_BINDING_STORE, DRAFT_FLAG_STORE, DRAFT_LINK_STORE, DRAFT_RECIPIENT_STORE, DRAFT_STORE, EMAIL_PURPOSES,
  type BindingFormat, type DraftStatus,
} from "./entities/horizontal/draft";
import { madeRow, RefusedWrite, rowsOf } from "./entities/store";
import { resultText } from "./sendResult";
import { DRAFT, DRAFT_BINDING, DRAFT_FLAG, DRAFT_KINDS, DRAFT_LINK, DRAFT_RECIPIENT } from "./entities/horizontal/draft";

/** The kinds no longer made as a draft (plan 11-03, item 2.5 commit 5): a document is filled by code from his forms. */
const NOT_MADE_AS_DRAFT: readonly string[] = ["document"];
import { inOneTransaction, outsideScope } from "./tenant";
import { readBound, type Binding, type BoundValue } from "./draftValues";

/** The kinds whose bound figures are read every time they are shown (living content). Every other kind keeps a snapshot. */
export const LIVING_KINDS: readonly string[] = ["page"];
/** The kinds that open at an address of their own (/s/<slug>): a page (living) and a document (a snapshot, his to share). */
export const ADDRESS_KINDS: readonly string[] = ["page", "document"];
/** What a bound figure says on a page when its record holds no value. */
export const NOT_ON_FILE = "not on file";

/** A record a draft is about, as Claude names it: its kind and its #id. */
/** A note: an entry of his knowledge the draft used (0130; knowledge.ts quotedEntries checks it may be used). */
export type RecordLink = { kind: "property" | "listing" | "contact" | "deal" | "search" | "document" | "note"; id: number };
const LINK_COLUMN: Record<RecordLink["kind"], string> = { property: "propertyId", listing: "listingId", contact: "contactId", deal: "dealId", search: "searchId", document: "documentId", note: "noteId" };
/** One person an email goes to, as Claude passes them: a contact by #id, or an address (with a name) he gave. */
export type EmailTo = { contact_id?: number | null; email?: string | null; name?: string | null };
/** A bound figure as Claude passes it. */
export type DataBinding = { marker: string; view: string; row_id: number; column: string; key?: string | null; format: BindingFormat };

export type DraftInput = {
  kind: string;
  title?: string | null;
  content: string;
  record_links?: RecordLink[];
  data_bindings?: DataBinding[];
  /** The draft (#id) this one revises: a new version of it. */
  revises?: number | null;
  /** A post's account. */
  platform?: string | null;
  /** An email's recipients, its purpose and, for a review ask, the review site. */
  to?: EmailTo[];
  purpose?: string | null;
  review_site?: string | null;
};

export type DraftRow = typeof drafts.$inferSelect;
export type SavedDraft = { draft: DraftRow; /** The records it is on, passed and filled from them (F7/10). */ linked: RecordLink[]; linkNotes: string[]; values: BoundValue[];
  /** The entries of his knowledge it uses, each with its use now (0130). */ quoted?: Array<{ id: number; summary: string; usage: string }>; flagged: Array<{ figure: string; reason: "not_read" | "not_on_file" | "no_address" | "no_review_link" | "no_recipient" | "no_subject" | "bad_recipient" }>;
  /** An email with no recipient passed: who it was given (the one contact its records tie it to), or who it could go to (F7/10). */
  recipientFrom?: { filled?: { contactId: number; name: string | null; email: string | null }; could: Array<{ contactId: number; name: string | null; email: string | null }> } };

// ── Markers and figures ─────────────────────────────────────────────────────────────────────────────────────────────

/** Our own marker form: {{name}}, the name letters, digits and underscores. Each marker in the text, in order, with where it stands. Pure. */
export function markersIn(text: string): Array<{ name: string; at: number; end: number }> {
  const out: Array<{ name: string; at: number; end: number }> = [];
  let i = 0;
  for (;;) {
    const at = text.indexOf("{{", i);
    if (at < 0) break;
    const end = text.indexOf("}}", at + 2);
    if (end < 0) break;
    const name = text.slice(at + 2, end).trim();
    // parse-only: our own marker form's characters
    if (name && /^[A-Za-z0-9_]{1,64}$/.test(name)) out.push({ name, at, end: end + 2 });
    i = end + 2;
  }
  return out;
}

/** The text with each marker put in by `fill`. Pure. */
export function withMarkers(text: string, fill: (name: string) => string): string {
  let out = "";
  let i = 0;
  for (const m of markersIn(text)) { out += text.slice(i, m.at) + fill(m.name); i = m.end; }
  return out + text.slice(i);
}

/** Each figure written in a text (digits, with thousands commas and a decimal part), as written and as a number. Pure. */
export function figuresIn(text: string): Array<{ written: string; value: number }> {
  const out: Array<{ written: string; value: number }> = [];
  // parse-only: figures in machine or written text (digits, commas, one decimal point)
  for (const m of Array.from(text.matchAll(/\d[\d,]*(?:\.\d+)?/g))) {
    const written = m[0].endsWith(",") ? m[0].slice(0, -1) : m[0];
    const value = Number(written.split(",").join(""));
    if (Number.isFinite(value)) out.push({ written, value });
  }
  return out;
}

/** A figure's number as it is compared: to the cent, so 1.7 and 1.70 are one figure. Pure. */
const key = (n: number): string => (Math.round(n * 100) / 100).toFixed(2);

/** Each web address, email address and phone number written in a text, as written. Pure. */
export function contactsIn(text: string): Array<{ written: string; kind: "web" | "email" | "phone" }> {
  const out: Array<{ written: string; kind: "web" | "email" | "phone" }> = [];
  // parse-only: email addresses in written text (machine form: name@domain)
  for (const m of Array.from(text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g))) out.push({ written: m[0], kind: "email" });
  const noEmails = out.reduce((t, e) => t.split(e.written).join(" "), text);
  // parse-only: web addresses in written text (a scheme, www., or a name.domain machine form)
  for (const m of Array.from(noEmails.matchAll(/(?:https?:\/\/|www\.)[^\s)\]>"']+|\b[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?:\/[^\s)\]>"']*)?/g))) {
    out.push({ written: m[0].endsWith(".") ? m[0].slice(0, -1) : m[0], kind: "web" });
  }
  // parse-only: phone numbers in written text (ten digits or more, in groups)
  for (const m of Array.from(text.matchAll(/\+?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g))) out.push({ written: m[0].trim(), kind: "phone" });
  return out;
}

/** A web address as compared: no scheme, no www., no trailing slash, lower case. Pure. */
const webKey = (u: string): string => {
  let t = u.trim().toLowerCase();
  for (const p of ["https://", "http://"]) if (t.startsWith(p)) t = t.slice(p.length);
  if (t.startsWith("www.")) t = t.slice(4);
  while (t.endsWith("/")) t = t.slice(0, -1);
  return t;
};
/** Digits only. Pure. */
const digits = (t: string): string => t.split("").filter((c) => c >= "0" && c <= "9").join("");

/**
 * THE NUMBER CHECK, PURE: what the content (its markers left out: those are read from the views) writes that appears in none of
 * `known` (this turn's reads of his records, and his business profile): each figure, and each web address, email address and phone
 * number (the desk's finding of 10-22: a post wrote a website nobody had). Each once, as written.
 */
export function figuresNotRead(content: string, known: string[]): string[] {
  const nums = new Set<string>();
  for (const r of known) for (const f of figuresIn(r)) nums.add(key(f.value));
  const lower = known.join("\n").toLowerCase();
  const knownDigits = known.map(digits).join("|");
  // A LIST'S OWN NUMBERING IS NOT A FIGURE (the desk's F7/10: an email's points "1." to "5." were flagged as figures, and the draft
  // was made twice): the content format's numbered-list mark, a number with "." or ")" opening a line, is taken out before the
  // figures are found. A count written in the words ("these 5 questions") is not told from a figure without reading the words.
  // parse-only: the content format's own numbered-list mark at a line's start
  const own = withMarkers(content, () => " ").split("\n").map((line) => line.replace(/^(\s*)\d{1,3}[.)](?=\s)/, "$1")).join("\n");
  const out: string[] = [];
  const add = (w: string) => { if (out.indexOf(w) < 0) out.push(w); };
  const contacts = contactsIn(own);
  for (const c of contacts) {
    if (c.kind === "email" && lower.indexOf(c.written.toLowerCase()) < 0) add(c.written);
    if (c.kind === "web" && lower.indexOf(webKey(c.written)) < 0) add(c.written);
    if (c.kind === "phone" && knownDigits.indexOf(digits(c.written)) < 0 && lower.indexOf(c.written.toLowerCase()) < 0) add(c.written);
  }
  // A phone or address already flagged or found whole is not flagged again figure by figure.
  const rest = contacts.reduce((t, c) => t.split(c.written).join(" "), own);
  for (const f of figuresIn(rest)) if (!nums.has(key(f.value))) add(f.written);
  return out;
}

// ── Reading drafts ──────────────────────────────────────────────────────────────────────────────────────────────────

async function dbOrThrow() {
  const { getDb } = await import("./db");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db;
}

/** One draft of this business by its #id, or null. */
/**
 * THE NEWEST VERSION OF A DRAFT'S LINE, BY CODE (the owner's BUILD-1031 Rule 6: the latest is decided from version numbers, never by the model):
 * from any version's #id, the draft that revises it (previousDraftId), and so on to the end. Null: no such draft of his.
 */
export async function newestDraftOf(businessId: number, id: number): Promise<DraftRow | null> {
  let row = await draftOf(businessId, id);
  const db = await dbOrThrow();
  const seen = new Set<number>();
  while (row && !seen.has(row.id)) {
    seen.add(row.id);
    const [newer] = await db.select().from(drafts).where(and(eq(drafts.businessId, businessId), eq(drafts.previousDraftId, row.id))).orderBy(desc(drafts.version), desc(drafts.id)).limit(1);
    if (!newer) break;
    row = newer as DraftRow;
  }
  return row;
}

export async function draftOf(businessId: number, id: number): Promise<DraftRow | null> {
  const db = await dbOrThrow();
  const [row] = await db.select().from(drafts).where(and(eq(drafts.businessId, businessId), eq(drafts.id, id))).limit(1);
  return (row as DraftRow | undefined) ?? null;
}

export type DraftLinkRow = typeof draftLinks.$inferSelect;
/** Drafts' links by any of their typed ids (draftId, documentId, noteId, dealId ...), through the link's own store (2.10 B, email); oldest first. */
export async function draftLinksBy(businessId: number, filter: Partial<Record<"draftId" | "documentId" | "noteId" | "dealId", number[]>>): Promise<DraftLinkRow[]> {
  return (await rowsOf<DraftLinkRow>(DRAFT_LINK, businessId, filter)).sort((a, b) => a.id - b.id);
}
/** Which of these drafts are of this kind and in one of these states, through the draft's own store; newest first. */
export async function draftsAmong(businessId: number, ids: number[], kind: string, statuses: string[]): Promise<DraftRow[]> {
  if (!ids.length) return [];
  return (await rowsOf<DraftRow>(DRAFT, businessId, {}, { where: [inArray(drafts.id, Array.from(new Set(ids))), eq(drafts.kind, kind as never), inArray(drafts.status, statuses as never[])] }))
    .sort((a, b) => b.id - a.id);
}
/** A draft's recipients' contacts, by #id, through the recipient's own store (2.10 B, email). */
export async function recipientContactIds(businessId: number, draftId: number): Promise<Array<number | null>> {
  return (await rowsOf<{ id: number; contactId: number | null }>(DRAFT_RECIPIENT, businessId, { draftId: [draftId] })).sort((a, b) => a.id - b.id).map((r) => r.contactId);
}

/** A draft's bindings, as kept, for this business. */
export async function bindingsOf(businessId: number, draftId: number): Promise<Binding[]> {
  const rows = (await rowsOf<{ id: number; marker: string; viewName: string; rowId: number; columnName: string; extrasKey: string | null; format: string }>(DRAFT_BINDING, businessId, { draftId: [draftId] }))
    .sort((a, b) => a.id - b.id);
  return rows.map((r) => ({ marker: r.marker, viewName: r.viewName, rowId: r.rowId, columnName: r.columnName, extrasKey: r.extrasKey, format: r.format as BindingFormat }));
}

/** The emails still open (made, flagged or held for his yes) that carry any of these documents, by their typed links; one being revised is left out. */
export async function openEmailsCarrying(businessId: number, documentIds: number[], revising: number | null): Promise<Array<{ draftId: number; documentId: number; title: string | null; status: string }>> {
  if (!documentIds.length) return [];
  const links = await draftLinksBy(businessId, { documentId: documentIds });
  const open = await draftsAmong(businessId, links.map((l) => l.draftId), "email", ["draft", "flagged", "held"]);
  const rows = open.flatMap((d) => links.filter((l) => l.draftId === d.id).map((l) => ({ draftId: d.id, documentId: l.documentId, title: d.title, status: d.status })));
  return rows.filter((r) => r.draftId !== revising).map((r) => ({ draftId: r.draftId, documentId: Number(r.documentId), title: r.title, status: r.status }));
}

/** The open emails (made or flagged; never one held for his yes) kept with any of these deals that go to exactly these contacts, newest first. */
export async function openEmailsToSame(businessId: number, dealIds: number[], contactIds: number[]): Promise<Array<{ draftId: number; title: string | null }>> {
  if (!dealIds.length) return [];
  const rows = (await draftsAmong(businessId, (await draftLinksBy(businessId, { dealId: dealIds })).map((l) => l.draftId), "email", ["draft", "flagged"]))
    .map((d) => ({ draftId: d.id, title: d.title }));
  const want = Array.from(new Set(contactIds)).sort((a, b) => a - b).join(",");
  const out: Array<{ draftId: number; title: string | null }> = [];
  for (const r of rows.filter((x, i, all) => all.findIndex((y) => y.draftId === x.draftId) === i)) {
    const to = Array.from(new Set((await recipientsOf(businessId, r.draftId)).map((x) => x.contactId).filter((c): c is number => c != null))).sort((a, b) => a - b).join(",");
    if (to === want) out.push({ draftId: r.draftId, title: r.title });
  }
  return out;
}

/** A draft's flagged figures, as kept. */
export async function flagsOf(businessId: number, draftIds: number[]): Promise<Array<{ draftId: number; figure: string; reason: string }>> {
  if (!draftIds.length) return [];
  return (await rowsOf<{ id: number; draftId: number; figure: string; reason: string }>(DRAFT_FLAG, businessId, { draftId: draftIds }))
    .sort((a, b) => a.id - b.id).map((f) => ({ draftId: f.draftId, figure: f.figure, reason: f.reason }));
}

/**
 * THE VERSIONS AT ONE PAGE ADDRESS, NEWEST FIRST, WHOEVER ASKS (the public page, draftPage.ts): read across accounts on purpose,
 * since an address names no account; the business of what is shown is the one on the stored rows, never the request's.
 */
export async function versionsAtAddress(slug: string): Promise<DraftRow[]> {
  if (!slug.trim()) return [];
  return outsideScope(async () => {
    const db = await dbOrThrow();
    return (await db.select().from(drafts).where(and(eq(drafts.slug, slug), inArray(drafts.kind, ADDRESS_KINDS as string[]))).orderBy(desc(drafts.version), desc(drafts.id))) as DraftRow[];
  });
}

/** Whether any draft of any account has this page address: an address is never given twice (db.ts slugExists asks too). */
export async function draftAddressTaken(slug: string): Promise<boolean> {
  return outsideScope(async () => {
    const db = await dbOrThrow();
    return (await db.select({ id: drafts.id }).from(drafts).where(eq(drafts.slug, slug)).limit(1)).length > 0;
  });
}

// ── Saving a draft ──────────────────────────────────────────────────────────────────────────────────────────────────

/** The bindings as kept, from Claude's call. Pure. */
const asBindings = (b: DataBinding[]): Binding[] => b.map((x) => ({
  marker: String(x.marker).trim(), viewName: String(x.view).trim(), rowId: Number(x.row_id), columnName: String(x.column).trim(),
  extrasKey: x.key?.trim() ? x.key.trim() : null, format: x.format,
}));

/**
 * SAVE ONE DRAFT (a new one, or a new version of one): checked, its bound figures read, its figures checked against this turn's
 * reads, then the draft, its links, its bindings (living content) and its flags written in one transaction. Returns what was saved,
 * or why nothing was (a call that cannot be made into a draft: a marker with no binding, a binding to a view or column that is not
 * there, a revision of another business's or kind's draft, or of a version a newer one already replaced).
 */
export async function saveDraft(businessId: number, input: DraftInput, ctx: { userId?: number | null; said?: string; reads: string[]; /** His business profile, as words: a source beside the reads. */ profile?: string;
  /** A post's picture, made before the save (draftTool.ts): kept on the draft's row. */ imageUrl?: string | null;
  /** A review ask: whether his review link is on file (his Google listing connected). */ reviewLinkOnFile?: boolean }): Promise<SavedDraft | { refused: string }> {
  const kind = String(input.kind ?? "").trim().toLowerCase();
  const content = String(input.content ?? "");
  // A DOCUMENT IS NO LONGER WRITTEN WHOLE AS A DRAFT (plan 11-03, item 2.5 commit 5; DECISIONS 1p): only the kinds a draft is made as are
  // saved; a stored document draft still reads and publishes as it is (1q, rule 18). Refused as data: the kinds it is made as.
  if (!kind || NOT_MADE_AS_DRAFT.indexOf(kind) >= 0) return { refused: resultText("Not saved.", { saved: false, kind: kind || null, madeAs: DRAFT_KINDS.filter((k) => NOT_MADE_AS_DRAFT.indexOf(k) < 0) }) };
  if (!content.trim()) return { refused: "Not saved: the content is empty." };
  const living = LIVING_KINDS.indexOf(kind) >= 0;
  // A post is for one of his accounts, the ones a post is written for (socialPlatforms.ts), the same on every version.
  const platform = String(input.platform ?? "").trim().toLowerCase();
  if (kind === "post" && !platform && input.revises == null) return { refused: "Not saved: a post needs its account (platform): facebook, instagram, twitter, google or yelp." };
  // An email: its subject (the title), what it is for, and who it goes to, each typed.
  const purpose = String(input.purpose ?? "").trim().toLowerCase() || (kind === "email" ? "message" : "");
  let recipients: Array<{ contactId: number | null; name: string | null; email: string | null }> = [];
  // A DRAFT IS NOT A SEND (the owner's rule, F7/10 second run: an email with no recipient was turned back seven times with the same
  // call and nothing was saved): an email takes every part that fits and names each misfit. With no subject or no one to go to yet
  // it is saved and flagged; a recipient that is not on file is named; sending (act send) needs both.
  let badRecipients: string[] = [];
  if (kind === "email") {
    if ((EMAIL_PURPOSES as readonly string[]).indexOf(purpose) < 0) return { refused: `Not saved: purpose is ${EMAIL_PURPOSES.join(", ")}.` };
    const got = await emailRecipients(businessId, input.to ?? []);
    recipients = got.recipients;
    badRecipients = got.misfits;
  }
  const bindings = asBindings(input.data_bindings ?? []);
  const markers = markersIn(content).map((m) => m.name);
  // The call must be whole: every marker bound, every binding's marker in the content, a marker bound once.
  const unbound = Array.from(new Set(markers.filter((m) => !bindings.some((b) => b.marker === m))));
  if (unbound.length) return { refused: `Not saved: ${unbound.map((m) => `{{${m}}}`).join(", ")} ${unbound.length === 1 ? "has" : "have"} no data binding. Bind each marker to its view, row and column, or write the words instead.` };
  const unused = bindings.filter((b) => markers.indexOf(b.marker) < 0).map((b) => b.marker);
  if (unused.length) return { refused: `Not saved: the binding${unused.length === 1 ? "" : "s"} ${unused.join(", ")} ${unused.length === 1 ? "is" : "are"} not in the content as {{marker}}.` };
  const twice = bindings.map((b) => b.marker).filter((m, i, all) => all.indexOf(m) !== i);
  if (twice.length) return { refused: `Not saved: the marker${twice.length === 1 ? "" : "s"} ${Array.from(new Set(twice)).join(", ")} ${twice.length === 1 ? "is" : "are"} bound twice.` };

  // The bound figures, read now from the views: a binding the views cannot answer is a call to correct; a value not on file is flagged.
  const read = await readBound(businessId, bindings);
  if (read.faults.length) return { refused: `Not saved: ${read.faults.map((f) => `{{${f.marker}}}: ${f.why}`).join("; ")}.` };

  // The version it revises: this business's, the same kind, and the newest of its line.
  let previous: DraftRow | null = null;
  // THE VERSION REVISED IS THE NEWEST OF ITS LINE, BY CODE (Rule 6): the #id passed names the line; its newest version is the one revised.
  if (input.revises != null) {
    previous = await newestDraftOf(businessId, Number(input.revises));
    if (!previous) return { refused: `Not saved: there is no draft #${input.revises} to revise.` };
    if (previous.kind !== kind) return { refused: `Not saved: draft #${previous.id} is a ${previous.kind}, not a ${kind}; a revision keeps its kind.` };
  }

  // THE RECORDS IT IS ON (the desk's F7/10, L38: an email about a client's preferred space was on no record): every link passed, its
  // recipients on file, and what the trade ties those to by their own columns (a deal's space and building, a space's one deal in
  // play), each once. Nothing passed is changed.
  const passed: RecordLink[] = [...(input.record_links ?? []), ...recipients.filter((r) => r.contactId != null).map((r) => ({ kind: "contact" as const, id: Number(r.contactId) }))]
    .filter((l, i, all) => all.findIndex((x) => x.kind === l.kind && x.id === l.id) === i);
  // THE ONE DEAL AND THE ONE SPACE THIS TURN READ (the desk's F7/10, third run: the turn read deal #1's parties and suite 42, then
  // drafted with no link): each a link when the turn's own results name exactly one of its kind and none was passed; two or more
  // are named to Claude, none picked. Read from the results' typed ids, never their words.
  const fromReads = recordsInReads(ctx.reads);
  const readNotes: string[] = [];
  // Which version was revised, named (Rule 6): the #id passed was an earlier one of its line.
  if (previous && input.revises != null && previous.id !== Number(input.revises)) readNotes.push(`draft #${input.revises} is an earlier version: the newest of its line, #${previous.id} (version ${previous.version}), is the one revised.`);
  for (const kind of ["deal", "listing"] as const) {
    if (passed.some((l) => l.kind === kind)) continue;
    const ids = Array.from(new Set(fromReads.links.filter((l) => l.kind === kind).map((l) => l.id)));
    if (ids.length === 1) passed.push({ kind, id: ids[0] });
    else if (ids.length > 1) readNotes.push(`this turn read ${ids.length} ${kind === "deal" ? "deals" : "spaces"} (${ids.map((i) => `#${i}`).join(", ")}), so none was linked: pass the one it is about in record_links (kind ${kind}).`);
  }
  // THE ONE ENTRY OF HIS KNOWLEDGE THIS TURN READ THAT MAY GO OUT (Flow 10 step 4, 10-23: a post written from his lease news was on
  // none): from the reads' typed ids (v_knowledge's entry_id, query_records' notes) and the entries the turn held (noteTurns: kept,
  // listed, recalled). Only one a draft may use counts (never a private one, one marked sensitive without his override, an earlier
  // version); exactly one is linked when none was passed, two or more are named to Claude, none picked.
  if (!passed.some((l) => l.kind === "note")) {
    const { entriesHeldThisTurn, usableEntries } = await import("./knowledge");
    const seenIds = Array.from(new Set([...fromReads.links.filter((l) => l.kind === "note").map((l) => l.id), ...(await entriesHeldThisTurn(businessId))]));
    const usable = await usableEntries(businessId, seenIds);
    if (usable.length === 1) passed.push({ kind: "note", id: usable[0] });
    else if (usable.length > 1) readNotes.push(`this turn read ${usable.length} entries of his knowledge that may go out (${usable.map((i) => `#${i}`).join(", ")}), so none was linked: pass each one it uses in record_links (kind note), with revises.`);
  }
  const trade = await (await import("./verticalModule")).moduleObjectFor(businessId);
  const filled0 = trade?.draftRecords ? await trade.draftRecords(businessId, passed, bindings.map((b) => ({ view: b.viewName, id: b.rowId }))) : { add: [], notes: [] };
  const filled = { add: filled0.add, notes: [...readNotes, ...filled0.notes] };
  const linked: RecordLink[] = [...passed, ...filled.add.filter((l): l is RecordLink => (l.kind as string) in LINK_COLUMN) as RecordLink[]];
  // A PAGE ADVERTISES ONLY WHAT HE MAY ADVERTISE (tracker 21-25 W2; TRACE item 7): a page linked to a market space (a listing of the
  // market, never his own) or to a deal his trade's rule keeps off his site (pages.ts notOnSite) is not saved; refused as data.
  if (kind === "page") {
    const market = linked.filter((l) => l.kind === "listing").map((l) => Number(l.id));
    const { notOnSite } = await import("./pages");
    const kept: Array<{ dealId: number; why: string }> = [];
    for (const l of linked.filter((x) => x.kind === "deal")) { const why = await notOnSite(businessId, Number(l.id)); if (why) kept.push({ dealId: Number(l.id), why }); }
    if (market.length || kept.length) return { refused: resultText("Not saved: a page advertises only a listing of your own.", { saved: false, refused: "not_his_listing", ...(market.length ? { marketListings: market } : {}), ...(kept.length ? { deals: kept } : {}) }) };
  }
  // ONE OPEN EMAIL PER DOCUMENT IT CARRIES (LOI fix 1, the owner 10-25: no repeated drafts): a NEW email (no revises) carrying a
  // document that an open email (made, flagged or held; not sent, replaced or erased) already carries is turned back with that
  // draft's #id, to be revised. A revision is never turned back, so emails left open before 10-25 never block one. Typed links only.
  if (kind === "email" && !previous) {
    const carried = linked.filter((l) => l.kind === "document").map((l) => Number(l.id));
    const open = carried.length ? await openEmailsCarrying(businessId, carried, null) : [];
    if (open.length) return { refused: `Not saved: ${open.map((o) => `draft #${o.draftId} (${o.title ? `"${o.title}"` : "an email"}, ${o.status === "held" ? "waiting for his yes" : "not sent"}) already carries document #${o.documentId}`).join("; ")}. Revise it (revises: ${open[0].draftId}) instead of drafting a second email for the same document.` };
    // ONE OPEN EMAIL PER DEAL AND RECIPIENTS (the owner's LOI test 10-26: two identical drafts about the same deal, to the same people, stood
    // side by side; "a remake replaces the old draft"): a NEW email kept with a deal that an open email of that deal already goes to the same
    // people from (by their contact #ids, none being the same as none) is turned back with that draft's #id, to be revised. Typed links only.
    const deals = linked.filter((l) => l.kind === "deal").map((l) => Number(l.id));
    const sameTo = deals.length ? await openEmailsToSame(businessId, deals, recipients.map((r) => r.contactId).filter((c): c is number => c != null)) : [];
    if (sameTo.length) return { refused: `Not saved: draft #${sameTo[0].draftId} (${sameTo[0].title ? `"${sameTo[0].title}"` : "an email"}, not sent) is an open email on the same deal to the same people. Revise it (revises: ${sameTo[0].draftId}) instead of drafting a second one.` };
  }
  // THE ENTRIES OF HIS KNOWLEDGE IT USES (the owner's knowledge feed, 10-22): each one that may go out (never private, never flagged
  // without his override); an internal one becomes approved for public use only on his yes to the draft. Their words are a source
  // for the number check, as his own words are.
  const { quotedEntries } = await import("./knowledge");
  const quoted = await quotedEntries(businessId, linked.filter((l) => l.kind === "note").map((l) => Number(l.id)));
  if ("refused" in quoted) return { refused: `Not saved: ${quoted.refused}` };
  const told = quoted.entries.map((e) => [e.words, e.summary, ...Object.values(e.extras ?? {}).map((x) => `${x.value ?? ""} ${x.raw ?? ""}`)].join("\n"));
  // WHAT IS ON FILE ON THE RECORDS IT IS ABOUT IS A SOURCE TOO (L136, the owner 10-23: the offer he stated a turn before, kept on the deal's
  // round, was flagged in the LOI email): each record it is kept with, read as Claude reads it (query_records by #id; a deal's status
  // with its rounds), in a payload of its own so no card is added to his answer. A read that fails adds nothing.
  const onRecords: string[] = [];
  if (linked.length) {
    const { recordsFor } = await import("./verticalModule");
    const { runQueryRecords } = await import("./records/queryTool");
    const { withTurnPayload } = await import("./_core/turnPayload");
    const kinds = await recordsFor(businessId).catch((e) => optionalRead("recordsFor (an empty answer is used in its place)", e) ?? []);
    for (const l of linked.filter((x) => x.kind !== "note")) {
      const kind = kinds.find((k) => k.kind === l.kind || (l.kind === "listing" && k.kind === "market_listing"));
      if (!kind) continue;
      const args = l.kind === "deal" ? { kind: "deal", view: "status", targetId: `#${l.id}` } : { kind: kind.kind, ids: [Number(l.id)], includeClosed: true };
      const got = await withTurnPayload(() => runQueryRecords(businessId, args as never, kinds, "UTC")).catch((e) => optionalRead("withTurnPayload (an empty answer is used in its place)", e) ?? null);
      if (got) onRecords.push(String((got.result as { text?: string }).text ?? ""));
    }
  }
  // AN EMAIL WITH NO RECIPIENT PASSED: the one contact its records tie it to is its recipient (exactly one, said in the reply); else it
  // is saved with none, and the contacts this turn's reads name (their own records, typed) are said as who it could go to.
  let recipientFrom: SavedDraft["recipientFrom"];
  if (kind === "email" && !recipients.length) {
    const { contactsRead } = await import("./contactsRead");
    const people = await contactsRead<{ id: number; name: string | null; email: string | null }>(businessId);
    const person = (id: number) => { const p = people.find((x) => x.id === id); return p ? { contactId: p.id, name: p.name ?? null, email: (p.email ?? "").trim() || null } : null; };
    const tied = Array.from(new Set(linked.filter((l) => l.kind === "contact").map((l) => l.id))).map(person).filter((p): p is NonNullable<typeof p> => !!p);
    if (tied.length === 1) {
      recipients = [tied[0]];
      recipientFrom = { filled: tied[0], could: [] };
    } else {
      const readTies = trade?.draftRecords ? await trade.draftRecords(businessId, fromReads.links, fromReads.rows) : { add: [], notes: [] };
      const ids = Array.from(new Set([...tied.map((t) => t.contactId), ...[...fromReads.links, ...readTies.add].filter((l) => l.kind === "contact").map((l) => l.id)]));
      recipientFrom = { could: ids.map(person).filter((p): p is NonNullable<typeof p> => !!p) };
    }
  }
  // The number check: Claude's own figures against this turn's reads; a bound figure with no value on file.
  const flagged: SavedDraft["flagged"] = [
    ...figuresNotRead(content, [...ctx.reads, ...(ctx.profile ? [ctx.profile] : []), ...told, ...onRecords]).map((figure) => ({ figure, reason: "not_read" as const })),
    ...read.values.filter((v) => v.shown == null).map((v) => ({ figure: `{{${v.marker}}}`, reason: "not_on_file" as const })),
    ...recipients.filter((r) => !r.email).map((r) => ({ figure: r.name ?? "a contact", reason: "no_address" as const })),
    ...(kind === "email" && !recipients.length ? [{ figure: "to", reason: "no_recipient" as const }] : []),
    ...(kind === "email" && !String(input.title ?? "").trim() ? [{ figure: "subject", reason: "no_subject" as const }] : []),
    ...badRecipients.map((b) => ({ figure: b, reason: "bad_recipient" as const })),
    // A review ask that carries his review link (our own token) while none is on file.
    ...(kind === "email" && purpose === "review_ask" && !ctx.reviewLinkOnFile && content.indexOf("[REVIEW_LINK]") >= 0 ? [{ figure: "[REVIEW_LINK]", reason: "no_review_link" as const }] : []),
  ];
  // One-off content keeps a snapshot: its bound figures written into its words now.
  const shownOf = new Map(read.values.map((v) => [v.marker, v.shown ?? NOT_ON_FILE] as const));
  const words = living ? content : withMarkers(content, (m) => shownOf.get(m) ?? NOT_ON_FILE);
  const status: DraftStatus = flagged.length ? "flagged" : "draft";
  // A page's address: the one its line has, else a new one no page of any account has.
  let slug: string | null = previous?.slug ?? null;
  if (ADDRESS_KINDS.indexOf(kind) >= 0 && !slug) {
    const { uniqueSlug } = await import("./pages");
    slug = await uniqueSlug(String(input.title ?? "").trim() || kind);
  }
  try {
    const draft = await inOneTransaction(businessId, async () => {
      const said = ctx.said ?? "";
      const made = madeRow<DraftRow>(DRAFT_STORE, await DRAFT_STORE.create(businessId, {
        kind, version: previous ? previous.version + 1 : 1, status, content: words,
        ...(previous ? { previousDraftId: previous.id } : {}),
        ...(String(input.title ?? "").trim() ? { title: String(input.title).trim() } : {}),
        ...(slug ? { slug } : {}),
        ...(kind === "post" ? { platform: platform || previous?.platform } : {}),
        ...(kind === "email" ? { purpose, ...(String(input.review_site ?? "").trim() ? { reviewSite: String(input.review_site).trim().toLowerCase() } : {}) } : {}),
      }, { said, columns: { createdBy: ctx.userId ?? null, ...(ctx.imageUrl ? { imageUrl: ctx.imageUrl } : {}) } }));
      if (previous) {
        const w = await DRAFT_STORE.update(businessId, previous.id, { status: "superseded", supersededAt: new Date().toISOString() }, { said, op: "supersede" });
        if (!w.ok) throw new RefusedWrite(w.refused);
      }
      for (const l of linked) {
        const column = LINK_COLUMN[l.kind];
        if (!column) throw new RefusedWrite(`a link names a building, space, contact, deal, client search, document or an entry of his knowledge; "${l.kind}" is none of them.`);
        madeRow(DRAFT_LINK_STORE, await DRAFT_LINK_STORE.create(businessId, { draftId: made.id, [column]: Number(l.id) }, { said }));
      }
      if (living) {
        for (const b of bindings) {
          madeRow(DRAFT_BINDING_STORE, await DRAFT_BINDING_STORE.create(businessId, {
            draftId: made.id, marker: b.marker, viewName: b.viewName, rowId: b.rowId, columnName: b.columnName, format: b.format,
            ...(b.extrasKey ? { extrasKey: b.extrasKey } : {}),
          }, { said }));
        }
      }
      for (const [position, r] of Array.from(recipients.entries())) {
        madeRow(DRAFT_RECIPIENT_STORE, await DRAFT_RECIPIENT_STORE.create(businessId, {
          draftId: made.id, position, ...(r.contactId != null ? { contactId: r.contactId } : {}), ...(r.name ? { name: r.name } : {}), ...(r.email ? { email: r.email } : {}),
        }, { said }));
      }
      for (const f of flagged) madeRow(DRAFT_FLAG_STORE, await DRAFT_FLAG_STORE.create(businessId, { draftId: made.id, figure: f.figure.slice(0, 120), reason: f.reason }, { said }));
      return made;
    });
    return { draft, linked, linkNotes: filled.notes, values: read.values, flagged, quoted: quoted.entries.map((e) => ({ id: e.id, summary: e.summary, usage: e.usage })), ...(recipientFrom ? { recipientFrom } : {}) };
  } catch (e) {
    if (e instanceof RefusedWrite) return { refused: `Not saved: ${e.words}` };
    throw e;
  }
}

/**
 * WHO AN EMAIL GOES TO, AS ON FILE: each contact by its #id (its name and address as on file; an address not on file is none), or
 * an address he gave (with the contact who has it, when one does). An id that is no contact of his, or a malformed address, is a
 * call to correct.
 */
async function emailRecipients(businessId: number, to: EmailTo[]): Promise<{ recipients: Array<{ contactId: number | null; name: string | null; email: string | null }>; misfits: string[] }> {
  const { contactsRead } = await import("./contactsRead");
  const people = await contactsRead<{ id: number; name: string | null; email: string | null }>(businessId);
  const out: Array<{ contactId: number | null; name: string | null; email: string | null }> = [];
  const misfits: string[] = [];
  for (const t of to) {
    if (t.contact_id != null) {
      const p = people.find((x) => x.id === Number(t.contact_id));
      if (!p) { misfits.push(`contact #${t.contact_id} (no such contact on file)`); continue; }
      const given = String(t.email ?? "").trim();
      out.push({ contactId: p.id, name: p.name ?? null, email: (p.email ?? "").trim() || given || null });
      continue;
    }
    const email = String(t.email ?? "").trim();
    // parse-only: an email address's machine form, as Claude passed it
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { misfits.push(`${JSON.stringify(t.email ?? t.name ?? "")} (not an email address)`); continue; }
    const known = people.find((p) => (p.email ?? "").toLowerCase() === email.toLowerCase());
    out.push({ contactId: known?.id ?? null, name: String(t.name ?? "").trim() || known?.name || null, email });
  }
  return { recipients: out, misfits };
}

/**
 * THE RECORDS THIS TURN'S READS NAMED, TYPED (F7/10): each read's own JSON (query_sql's rows by their id columns; query_records' rows by
 * kind and #id), never its words. A read that is not one of those is passed over. Pure.
 */
export function recordsInReads(reads: string[]): { links: Array<{ kind: string; id: number }>; rows: Array<{ view: string; id: number }> } {
  const links: Array<{ kind: string; id: number }> = [];
  const rows: Array<{ view: string; id: number }> = [];
  const KIND: Record<string, string> = { contact: "contact", market_listing: "listing", listing: "listing", deal: "deal", property: "property", client_search: "search", note: "note" };
  // entry_id: v_knowledge's #id of an entry of his knowledge (0130).
  const ID_COLUMN: Record<string, string> = { contact_id: "contact", suite_id: "listing", property_id: "property", deal_id: "deal", entry_id: "note" };
  const FIELD_REF: Record<string, string> = { dealId: "deal", listingId: "listing", marketListingId: "listing", propertyId: "property", searchId: "search", contactId: "contact", noteId: "note" };
  for (const r of reads) {
    let found: Array<Record<string, unknown>> = [];
    // parse-only: the read's own JSON, its first line (the tools write their JSON on one line, notes after it)
    try { found = ((JSON.parse(r.split("\n")[0]) as { rows?: Array<Record<string, unknown>> } | null)?.rows) ?? []; } catch { continue; }
    for (const row of found) {
      const kind = KIND[String(row.kind ?? "")];
      if (kind && Number.isInteger(Number(row.id))) links.push({ kind, id: Number(row.id) });
      for (const [col, k] of Object.entries(ID_COLUMN)) if (Number.isInteger(Number(row[col])) && row[col] != null) links.push({ kind: k, id: Number(row[col]) });
      // A query_records row's own references, typed ({fields: {dealId: {value: 1}}}): a deal party's deal, a reading's listing.
      const fields = (row.fields ?? {}) as Record<string, { value?: unknown } | undefined>;
      for (const [key, k] of Object.entries(FIELD_REF)) {
        const v = fields[key]?.value;
        if (v != null && Number.isInteger(Number(v))) links.push({ kind: k, id: Number(v) });
      }
    }
  }
  return { links, rows };
}

/** An email draft's recipients, in order. */
export async function recipientsOf(businessId: number, draftId: number): Promise<Array<{ contactId: number | null; name: string | null; email: string | null }>> {
  const rows = (await DRAFT_RECIPIENT_STORE.rows(businessId)) as Array<Record<string, unknown>>;
  return rows.filter((r) => Number(r.draftId) === draftId).sort((a, b) => Number(a.position) - Number(b.position))
    .map((r) => ({ contactId: r.contactId == null ? null : Number(r.contactId), name: (r.name as string | null) ?? null, email: (r.email as string | null) ?? null }));
}

/** One action on a draft, logged (draftActions): asked and run on his yes, with who approved it, when, what went out, the result. */
export async function logDraftAction(businessId: number, row: {
  draftId: number; action: string; heldTaskId?: number | null; approvedBy?: number | null; approvedAt?: Date | null;
  wentOut?: string | null; outcome: "done" | "failed"; result?: string | null;
}): Promise<number> {
  const w = await DRAFT_ACTION_STORE.create(businessId, {
    draftId: row.draftId, action: row.action, outcome: row.outcome,
    ...(row.heldTaskId != null ? { heldTaskId: row.heldTaskId } : {}),
    ...(row.approvedBy != null ? { approvedBy: row.approvedBy } : {}),
    ...(row.approvedAt ? { approvedAt: row.approvedAt.toISOString() } : {}),
    ...(row.wentOut?.trim() ? { wentOut: row.wentOut } : {}),
    ...(row.result?.trim() ? { result: row.result } : {}),
  });
  const id = madeRow<{ id: number }>(DRAFT_ACTION_STORE, w).id;
  // SENT, AS A LABEL (the owner's general rule, 10-31): a draft's send, post or publish logged done is what went out.
  // parse-only: our own typed action names, never his words
  if (row.outcome === "done" && ["send", "post", "publish"].includes(row.action)) (await import("./_core/judgmentLabels")).labelJudgment("sent", "draft", [row.draftId]);
  return id;
}

/** Where a draft stands moved by the draft door's own action (held for his yes, done, published), with its change line. */
export async function markDraft(businessId: number, id: number, patch: { status?: DraftStatus; publishedAt?: string }, said = ""): Promise<void> {
  const w = await DRAFT_STORE.update(businessId, id, patch, { said, op: patch.publishedAt ? "publish" : "status" });
  if (!w.ok) throw new RefusedWrite(w.refused);
}
