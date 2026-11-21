/**
 * The book of documents and his forms: the shared helpers their ops, views and screens use (10-18: the old document_info,
 * delete_document, list_templates and rename_template are rebuilt on the descriptions, entities/documentOps.ts,
 * documentViews.ts, templateOps.ts, templateDoor.ts; their handlers are deleted from here).
 *
 * A document is never deleted. Taking it off the shelf sets its status to "withdrawn" and keeps the status it had, so
 * bringing it back restores it exactly. A withdrawn document leaves every list (deliverablesRead.ts) and its public link
 * stops answering (public.ts serves only a ready document). Anything already sent stays sent. His forms are picked by the
 * #id Claude names (pickTemplate), filed from an upload (templateFromUpload), and read for their blanks (formCheck.ts).
 */
import { and, eq, isNull } from "drizzle-orm";
import { inList } from "../../inList";
import { deliverableLegalFlags, deliverables } from "../../../drizzle/schema";
import { rewriteDocument, valuesOf } from "./documentValues";
import { DOCUMENT_HOLDS, DOCUMENT_LEGAL_FLAGS } from "../../entities/horizontal/document";
import { getBusinessByUserId, getBusinessDocumentRows, getDb, updateDeliverable } from "../../db";
import { addTemplate, writeTemplate } from "./entities/template";
import { TEMPLATE_KIND } from "./entities/template";
import { storageGetBytes } from "../../storage";
import { textOf } from "../../templates/docx";
import { indexChunks, removeSource, splitIntoChunks } from "../../retrieval/index";
import { flattenSections } from "../../recall";
import { turnUserId } from "../../_core/turnPayload";
import { resolveReview, reviewsForSubject } from "../../reviewQueue";
import { releaseHeldDocument } from "../../deliverables/publish";
import { listArchivedDeals, listDeals } from "./deals";
import { readDealId, saidDealId } from "./dealChoice";
import { resultLine, resultText } from "../../sendResult";
import { backgroundWriteFailed, optionalRead } from "../../notRead";




/** Every deal title by id, open and archived, so a document's deal is named whatever became of it. */
export async function dealTitles(businessId: number): Promise<Map<number, string>> {
  const [open, archived] = await Promise.all([listDeals(businessId), listArchivedDeals(businessId)]);
  return new Map([...open, ...archived].map((d) => [d.id, d.title] as const));
}

/** Every deal's stored kind by id, open and archived: what tells a purchase's paper from a lease's on the documents list (deliverablesRouter.ts list). */
export async function dealKinds(businessId: number): Promise<Map<number, string>> {
  const [open, archived] = await Promise.all([listDeals(businessId), listArchivedDeals(businessId)]);
  return new Map([...open, ...archived].map((d) => [d.id, String(d.kind ?? "")] as const));
}

/* ── off the shelf, and back ──────────────────────────────────────────────── */

/** Take one document off the shelf, keeping the status it had (its withdrawnFrom column). The door and the web button both call this. */
export async function withdrawDocument(businessId: number, id: number, opts: { op?: string; said?: string } = {}): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [row] = await db.select({ status: deliverables.status }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.id, id))).limit(1);
  if (!row) throw new Error("That document is gone.");
  if (row.status === "withdrawn") return;
  await updateDeliverable(businessId, id, { status: "withdrawn", withdrawnFrom: row.status, withdrawnAt: new Date() }, opts);
  await offTheSearch(businessId, id);
}

/**
 * A DOCUMENT OFF THE SHELF IS OUT OF SEARCH TOO (Bug 249). Its passages were indexed when it
 * was made and nothing took them out when it was withdrawn or replaced, so "what did the
 * October statement say" could still quote one he had taken off the shelf. Taken out here;
 * put back when the document comes back (onTheSearch). Never in the way of the change itself.
 */
export async function offTheSearch(businessId: number, id: number): Promise<void> {
  await removeSource(businessId, "deliverable", id).catch((e) => backgroundWriteFailed(`taking document ${id} out of search`, e));
}

async function onTheSearch(businessId: number, id: number): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const [row] = await db.select({ title: deliverables.title, status: deliverables.status, sections: deliverables.sections }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.id, id))).limit(1);
  // Back as it was when it was made: a ready document and one still held for his yes are both
  // indexed when made (deliverablesRouter.ts), so both come back (the reader, 10-01).
  if (!row || (row.status !== "ready" && row.status !== "needs_owner") || !row.sections) return;
  void indexChunks(businessId, splitIntoChunks(flattenSections(row.sections)).map((text, ord) => ({
    sourceType: "deliverable" as const, sourceId: id, ord, label: row.title, text,
  }))).catch((e) => backgroundWriteFailed(`putting document ${id} back in search`, e));
}

/**
 * Bring a document back onto the shelf, as it was.
 *
 * A DOCUMENT THAT WAS REPLACED COMES BACK IN PLACE OF ITS REPLACEMENT (Bug 228's reader). An
 * owner statement made again takes the earlier one off the shelf and marks it with the one
 * that replaced it. Bringing the earlier one back as it stood left two ready statements for
 * one building and month, and the readers went on counting the newer: restoring the one with
 * the fee did not bring the fee back. The replacement is taken off the shelf in its turn
 * (kept, marked as replaced by this one), and the caller is told so it can say it.
 */
export async function restoreDocument(businessId: number, id: number, opts: { op?: string; said?: string } = {}): Promise<{ took?: { id: number; title: string } }> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [row] = await db.select({ withdrawnFrom: deliverables.withdrawnFrom }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.id, id))).limit(1);
  // Back with the status it had, as kept when it was taken off; none on file is never taken as "ready" (Rule 4, BUILD-1031).
  const back = row?.withdrawnFrom;
  if (!back) throw new Error("The status this document had before it was taken off is not on file, so it was not put back. Make it again instead.");
  // The one that replaced it, by its link (one only: a run that replaced it with several is not undone by this).
  const replacedBy = (await valuesOf(businessId, id, ["links"])).links?.replaced_by ?? [];
  // Back with the status it had; the marks of its withdrawal and of what replaced it are taken off (the link marked, kept).
  await rewriteDocument(businessId, id, { status: back, withdrawnFrom: null, withdrawnAt: null }, { links: { replaced_by: [] } }, opts);
  await onTheSearch(businessId, id).catch((e) => backgroundWriteFailed(`putting document ${id} back in search`, e));
  const otherId = replacedBy.length === 1 ? replacedBy[0] : NaN;
  if (!Number.isInteger(otherId) || otherId <= 0) return {};
  const [other] = await db.select({ id: deliverables.id, title: deliverables.title, status: deliverables.status }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.id, otherId))).limit(1);
  if (!other || (other.status !== "ready" && other.status !== "needs_owner")) return {};
  await rewriteDocument(businessId, other.id, { status: "withdrawn", withdrawnFrom: other.status, withdrawnAt: new Date() }, { links: { replaced_by: [id] } }, opts);
  await offTheSearch(businessId, other.id);
  return { took: { id: other.id, title: other.title } };
}

/** THE GATE'S HOLD ON A DOCUMENT, AS ITS COLUMNS AND ROWS KEEP IT (deliverables/publish.ts writes them; step 6). */
export type Gate = {
  heldForOwner?: boolean | null; heldSaid?: string | null; gateHeldUntilShared?: boolean | null;
  legalFlags?: Array<{ match?: string | null; why?: string | null }>;
};

/** The documents held for his look, newest first, each with its hold (its gate columns and its legal flags' rows). */
export async function heldDocs(businessId: number) {
  if (!(await getDb())) return [];
  // Through the document's contract: its named view (entities/horizontal/document.ts DOCUMENT_HOLDS).
  const rows = await DOCUMENT_HOLDS.rows(businessId, [eq(deliverables.status, "needs_owner")]);
  const flags = await legalFlagsOf(businessId, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, legalFlags: flags.get(r.id) ?? [] }));
}

/** The legal flags the gate put on these documents, by id, in order (deliverableLegalFlags). */
export async function legalFlagsOf(businessId: number, ids: number[]): Promise<Map<number, Array<{ match: string; why: string }>>> {
  const out = new Map<number, Array<{ match: string; why: string }>>();
  if (!ids.length) return out;
  // Through the legal flag's contract: its named view (entities/horizontal/document.ts DOCUMENT_LEGAL_FLAGS).
  const rows = await DOCUMENT_LEGAL_FLAGS.rows(businessId, [inList(deliverableLegalFlags.deliverableId, ids), isNull(deliverableLegalFlags.removedAt)]);
  for (const r of rows) out.set(r.deliverableId, [...(out.get(r.deliverableId) ?? []), { match: r.match, why: r.why }]);
  return out;
}

/** Why a document was held, in the words the gate wrote, without the closing advice. */
export function heldBecause(g: Gate | null | undefined): string {
  const said = String(g?.heldSaid ?? "");
  // parse-only: our own closing line written by the confidentiality gate
  const conf = said.split("\n").map((l) => l.trim().replace(/^-\s*/, "")).filter((l) => l && !/^Some of these are fine/i.test(l)).join(" ");
  // A legal flag (not an appraisal): the phrase and why, as the gate wrote them.
  const legal = (g?.legalFlags ?? [])
    .map((f) => `it says "${String(f.match ?? "")}": ${String(f.why ?? "").trim()}`).join(" ");
  return [conf, legal].filter(Boolean).join(" ");
}

/**
 * HELD ONLY UNTIL HE SHARES IT (the test lane, 10-14): a survey kept for his eyes by rule, with nothing private in it
 * and no legal flag. His yes to send it, or to share its link, is its release. From the typed mark the gate wrote. Pure.
 */
export function onlyUntilShared(g: Gate | null | undefined): boolean {
  return g?.gateHeldUntilShared === true && g.heldForOwner !== true && !heldBecause(g);
}
/** What his screens say of a survey only he can open. */
export const ONLY_YOU_SAID = "Only you can see this survey until you send it or share its link.";
/** What his screens say of a letter only he can open (letterHeldUntilSent). */
export const ONLY_YOU_LETTER = "Only you can see this letter until you send it or share its link.";
/** And of a packet only he can open (the desk, 10-15). */
export const ONLY_YOU_PACKET = "Only you can see this packet until you send it or share its link.";
/** The line his screens say of a letter or packet only he can open, by its stored kind. */
export const onlyYouLine = (kind: unknown): string => (kind === "packet" ? ONLY_YOU_PACKET : kind === "availability_survey" ? ONLY_YOU_SAID : ONLY_YOU_LETTER);

/**
 * A survey only he can see, asked to be sent: the owner behind this turn, whose yes to the held email releases it as
 * it goes (the desk, 10-14). "not his" when no owner is behind the turn; null when it is not such a survey.
 */
/** Held only until he sends it: a survey marked only-him-until-shared. A confidentiality hold is released by his release alone, never a send. Pure. */
const heldUntilSent = (d: { kind: string } & Gate): boolean => d.kind === "availability_survey" && onlyUntilShared(d);

/**
 * A LETTER IS HIS ALONE UNTIL HIS APPROVED EMAIL TO IT GOES (the desk, 10-15, from the test lane's Flow 1: a letter's
 * links opened with no sign-in). A letter made from 10-15 carries the typed mark (its heldUntilShared column); the send
 * writes when it went (its sharedAt column). Its status stays "ready", so every read of a letter finds it as before. A letter
 * made before carries no mark and stays open as it was. Pure.
 */
export function letterHeldUntilSent(d: LetterHold | null | undefined): boolean {
  // A packet filled from his forms (packetWork.ts) is held the same way (the desk, 10-15).
  // And a tenant letter filled on his form (tenancyLetter.ts, kind "form"): a notice, a renewal offer, a late notice.
  return (d?.kind === "loi" || d?.kind === "packet" || d?.kind === "form") && d.status === "ready" && d.heldUntilShared === true && !d.sharedAt;
}
/** A document's hold until he sends or shares it, as its columns keep it: the letter's mark and when it was shared; the gate's survey mark and release. */
export type LetterHold = { kind?: unknown; status?: unknown; heldUntilShared?: boolean | null; sharedAt?: Date | string | null; gateHeldUntilShared?: boolean | null; releasedAt?: Date | string | null };

/**
 * THE OLD OPEN LINKS (the owner's yes, 10-16; the desk's word, no date): the -35 and -37 fixes held only what was made
 * with the mark; every letter, survey, packet and tenant letter still "ready" with no mark, never sent or shared,
 * whenever it was made, is held the same way, decided here at read time and never by writing rows.
 */
const OLD_LINK_KINDS = new Set(["loi", "packet", "form", "availability_survey"]);

/**
 * A document of those kinds, still "ready", with no held mark and no share or release written on it: held unless
 * a send of it is on record (oldLinkSent). Pure.
 */
export function oldOpenLink(d: LetterHold | null | undefined): boolean {
  if (!d || !OLD_LINK_KINDS.has(String(d.kind)) || d.status !== "ready") return false;
  return d.heldUntilShared !== true && !d.sharedAt && d.gateHeldUntilShared !== true && !d.releasedAt;
}

/**
 * The documents of this account a provider confirmed as sent by email: from the held messages' rows marked sent
 * (heldSendStore.ts: each row's documentId, and the /d/<slug>.pdf link our own code wrote on its draft).
 * Throws when the rows cannot be read; the caller then keeps the document held.
 */
export async function documentsSent(businessId: number): Promise<{ ids: Set<number>; slugs: Set<string> }> {
  const { heldRowsOf } = await import("./heldSendStore");
  const rows = await heldRowsOf(businessId, { status: ["sent"] });
  const ids = new Set<number>();
  const slugs = new Set<string>();
  for (const r of rows) {
    const d = r.draft;
    if (r.documentId != null) ids.add(r.documentId);
    if (typeof d.attachedFor?.documentId === "number") ids.add(d.attachedFor.documentId);
    if (d.attachment?.url) {
      // parse-only: URL / tel link format
      try { const slug = decodeURIComponent(new URL(d.attachment.url).pathname.replace(/^\/d\//, "").replace(/\.pdf$/, "")); if (slug && !slug.includes("/")) slugs.add(slug); } catch { /* not our link */ }
    }
  }
  return { ids, slugs };
}

const toldOld = new Set<number>();
/** Said once per document, to the log, when an old one is first served as held. */
function logOldHeld(d: { id?: unknown; businessId?: unknown; kind?: unknown }, where: string): void {
  const id = Number(d.id);
  if (!Number.isFinite(id) || toldOld.has(id)) return;
  toldOld.add(id);
  console.log(`[old link] biz=${String(d.businessId)} ${String(d.kind)} #${id} with no held mark, served as held (${where})`);
}

/**
 * Held for him alone until sent or shared, at read time: a marked letter (letterHeldUntilSent), or an old open one with
 * no send of it on record (oldOpenLink). `sent`: the account's sent documents when the caller has read them already.
 */
export async function heldUntilSentNow(
  d: (LetterHold & { id?: unknown; businessId?: unknown; slug?: unknown; createdAt?: unknown }) | null | undefined,
  where: string,
  sent?: { ids: Set<number>; slugs: Set<string> } | null,
): Promise<boolean> {
  if (letterHeldUntilSent(d)) return true;
  if (!d || !oldOpenLink(d)) return false;
  let got = sent ?? null;
  if (!got) {
    try { got = await documentsSent(Number(d.businessId)); }
    catch (e) { console.error(`[old link] biz=${String(d.businessId)} #${String(d.id)}: its sends could not be read, so it stays held:`, (e as Error)?.message); }
  }
  if (got && (got.ids.has(Number(d.id)) || got.slugs.has(String(d.slug ?? "")))) return false;
  logOldHeld(d, where);
  return true;
}

/** The letter of this account by its id, when it is held until sent (heldUntilSentNow); null otherwise. */
export async function heldLetter(businessId: number, id: number): Promise<{ id: number } | null> {
  const db = await getDb();
  if (!db) return null;
  const [row] = await db.select({ id: deliverables.id, businessId: deliverables.businessId, slug: deliverables.slug, kind: deliverables.kind, status: deliverables.status, createdAt: deliverables.createdAt, ...HOLD_COLUMNS })
    .from(deliverables).where(and(eq(deliverables.businessId, businessId), eq(deliverables.id, id))).limit(1);
  return row && (await heldUntilSentNow(row, "send or share")) ? { id: row.id } : null;
}

/** The columns a document's hold until sent or shared is read from (LetterHold), for a select. */
export const HOLD_COLUMNS = {
  heldUntilShared: deliverables.heldUntilShared, sharedAt: deliverables.sharedAt,
  gateHeldUntilShared: deliverables.gateHeldUntilShared, releasedAt: deliverables.releasedAt,
};

/**
 * A letter his alone until sent or shared, opened: who and when are written beside what it holds; nothing else on it
 * changes. By his approved send (releaseOnSend) or his "share the link" (the document op release, entities/documentOps.ts). False when it is no such letter.
 */
export async function openLetter(businessId: number, id: number, by: number, how: string, opts: { blanksShown?: boolean } = {}): Promise<boolean> {
  const letter = await heldLetter(businessId, id);
  if (!letter) return false;
  // A LETTER WITH BLANKS GOES TO THE OTHER SIDE ONLY ON HIS YES TO THE HOLD THAT NAMED THEM (the desk's ruling 11-02 (2), plan step 6): its
  // blanks print as lines. Every other opening still refuses a form with an empty blank (L104).
  if (!opts.blanksShown) await noBlanksLeft(businessId, [letter.id]);
  const at = new Date();
  await updateDeliverable(businessId, letter.id, { sharedById: by, sharedAt: at });
  console.log(`[release] biz=${businessId} letter=${letter.id} opened by ${how}, user ${by}, at ${at.toISOString()}`);
  return true;
}

export async function sharedBySend(businessId: number, id: number): Promise<{ by: number } | "not his" | null> {
  const held = (await heldDocs(businessId)).find((d) => d.id === id);
  if (!(held && heldUntilSent(held)) && !(await heldLetter(businessId, id))) return null;
  const userId = turnUserId();
  // Unread, it throws: never "not his".
  const owner = userId ? await getBusinessByUserId(userId) : null;
  if (!userId || owner?.id !== businessId) return "not his";
  return { by: userId };
}

/**
 * THE BLANKS A FILLED FORM STILL HAS, READ BEFORE AN EMAIL THAT CARRIES IT IS HELD OR SENT (the owner, 10-23, L104): its own typed
 * list of the lines still blank, the one the fill writes (deliverablePapers.blanks, documentValues.ts), with its title. Null when
 * none is empty, or it is no filled paper. Throws when it cannot be read (the send is then not held).
 */
export async function blanksLeftOnSend(businessId: number, documentId: number): Promise<{ title: string; blanks: string[] } | null> {
  const blanks = (await import("./filedPaper")).blanksOf((await valuesOf(businessId, documentId, ["paper"])).paper?.blanks ?? []);
  if (!blanks.length) return null;
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [d] = await db.select({ title: deliverables.title }).from(deliverables).where(and(eq(deliverables.businessId, businessId), eq(deliverables.id, documentId))).limit(1);
  return { title: String(d?.title ?? "").trim() || "the document", blanks };
}

/**
 * EVERY WAY A FILLED FORM LEAVES, ONE RULE (L104, the owner 10-23): an email or a text that carries it, at the one place every held
 * send goes out (heldSend.ts sendDraft: his yes on the web, the phone or in chat), and its link opened for others (openLetter,
 * releaseDocument: the chat's release, the Documents page's button, a send that shares it). Each document's empty blanks, said in
 * one sentence; none: []. Throws when a document cannot be read (nothing then goes).
 */
export async function blanksOfDocuments(businessId: number, ids: number[]): Promise<Array<{ title: string; blanks: string[] }>> {
  const out: Array<{ title: string; blanks: string[] }> = [];
  for (const id of Array.from(new Set(ids))) { const b = await blanksLeftOnSend(businessId, id); if (b) out.push(b); }
  return out;
}
/** The empty blanks, each named, in his words; the one sentence every door says. Pure. */
export const blanksSaid = (empty: Array<{ title: string; blanks: string[] }>): string =>
  `${empty.map((e) => `"${e.title}" still has ${e.blanks.length === 1 ? "an empty blank" : `${e.blanks.length} empty blanks`}: ${e.blanks.join(", ")}`).join("; ")}. Fill ${empty.reduce((n, e) => n + e.blanks.length, 0) === 1 ? "it" : "them"} in first.`;
/** A filled form with an empty blank is never opened to others: thrown with the sentence, so no writer can go round it. */
export class BlanksLeft extends Error { constructor(readonly empty: Array<{ title: string; blanks: string[] }>) { super(blanksSaid(empty)); this.name = "BlanksLeft"; } }
export async function noBlanksLeft(businessId: number, ids: number[]): Promise<void> {
  const empty = await blanksOfDocuments(businessId, ids);
  if (empty.length) throw new BlanksLeft(empty);
}

/**
 * THE SEND RELEASES IT (the desk, 10-14): a survey only he could see, as his approved email to it really goes out. Its
 * link then opens for whoever he sent it to. True when it is released, or was already; false when it could not be.
 */
export async function releaseOnSend(businessId: number, documentId: number, by: number, opts: { blanksShown?: boolean } = {}): Promise<boolean> {
  if (await openLetter(businessId, documentId, by, "the send", opts)) return true;
  const held = (await heldDocs(businessId)).find((d) => d.id === documentId);
  if (!held) return true;
  if (!heldUntilSent(held)) return false;
  await releaseDocument(businessId, held, by);
  return true;
}

/**
 * The release itself, for the chat's tool and for the Release button on the Documents page:
 * the same write, the same record of who and when, the same flags marked as seen. Returns why
 * it was held. The caller has checked the document is this account's and is held.
 */
export async function releaseDocument(businessId: number, doc: { id: number } & Gate, userId: number): Promise<string> {
  await noBlanksLeft(businessId, [doc.id]);
  const why = heldBecause(doc);
  const at = new Date().toISOString();
  await releaseHeldDocument(businessId, doc.id, userId, at);
  // After the release: its flags marked as seen. Unread or unwritten, they stay open on his list (logged, named).
  for (const r of (await reviewsForSubject(businessId, "deliverable", doc.id).catch((e) => optionalRead(`the flags on released document ${doc.id}`, e))) ?? []) {
    const row = r as { id: number; kind?: string; status?: string };
    if ((row.kind === "flag_confidential" || row.kind === "flag_compliance") && row.status !== "done" && row.status !== "dismissed") await resolveReview(businessId, row.id, "done").catch((e) => backgroundWriteFailed(`marking flag ${row.id} as seen`, e));
  }
  console.log(`[release] biz=${businessId} deliverable=${doc.id} released by user ${userId} at ${at}`);
  return why;
}

/* ── templates ────────────────────────────────────────────────────────────── */

/** His forms on file, newest first, each with its blanks from their own rows (entities/template.ts templateRows). */
export async function templatesOf(businessId: number) {
  const { templateRows } = await import("./entities/template");
  return templateRows(businessId);
}
type TemplateRow = Awaited<ReturnType<typeof templatesOf>>[number];

/**
 * His templates, for Claude to choose from: each with its #id and kind, the kind asked for first,
 * the ones a name Claude typed points at before the rest. One paragraph, for Claude alone. Pure.
 */
export function templateNote(
  all: Array<{ id: number; name: string; kind: string; fileName: string }>, kind: string, choice?: string,
  lead = "no template was named by its id, so nothing was drafted.",
  /** His Word uploads not filed as a template yet: each can be used as his form by its upload #id. */
  uploads: Array<{ id: number; fileName: string }> = [],
  /**
   * How the tool that asked takes a form's id (a tester's live turn, 10-08: the packet tool takes `forms`, a list;
   * it was told "with templateId" four times, passed it, had it dropped, and gave the work up). Named by the caller.
   */
  idArg: { one: string; upload?: string } = { one: "templateId set to the one that fits", upload: "uploadId set to the upload that is his form" },
): string {
  // The forms of the kind asked for first, by their stored kind; no word of the choice narrows them (rule 14, 10-16).
  const shown = [...all].sort((a, b) => Number(b.kind === kind) - Number(a.kind === kind));
  // None of the kind asked for (break 54, 10-05: a purchase letter with only a lease form on file listed the lease form as
  // if it fit). Said plainly, with each form's kind below: whether one of them is his form is his to say.
  const label = TEMPLATE_KIND[kind];
  // AS DATA (2.10): his templates (the kind asked for first), the Word uploads not filed as forms yet, whether none is of the kind
  // asked for, and the kinds filed more than once: each a fact. Whether one is his form, and which, is his to say.
  const noneOfKind = !!(all.length && label && kind !== "other" && !all.some((t) => t.kind === kind));
  const sameKind = Array.from(new Set(shown.map((t) => t.kind))).filter((k) => k !== "other" && (kind === "other" || !label || k === kind))
    .map((k) => shown.filter((t) => t.kind === k)).filter((g) => g.length > 1);
  return resultLine({
    notDone: lead,
    templates: shown.map((t) => ({ templateId: t.id, name: t.name, kind: t.kind, fileName: t.fileName })),
    ...(uploads.length ? { uploadsNotFiled: uploads.map((u) => ({ uploadId: u.id, fileName: u.fileName })) } : {}),
    ...(noneOfKind ? { noneOfKind: kind } : {}),
    ...(sameKind.length ? { sameKind: sameKind.map((g) => ({ kind: g[0].kind, templates: g.map((t) => t.id) })) } : {}),
    takes: idArg,
  });
}

/**
 * THE TEMPLATE CLAUDE NAMED BY ITS #ID, AND NO OTHER (the owner's rule, 10-05). With no id nothing
 * is picked: the newest of the kind used to be taken, and a fixed word list ("other", "another",
 * "different") chose the one not used last. Now Claude is handed his templates with their ids
 * (templateNote) and passes one back. A name Claude typed only orders the list shown. The
 * template Claude names is used whatever kind it is filed as: nothing is refused on a stored
 * kind. `kind` only puts that kind first in the list. Null only when no template is on file.
 */
export async function pickTemplate(
  businessId: number, kind: string, choice: string | undefined,
  /** Kept for the callers' shape; the deal no longer chooses a template. */
  _dealId?: number,
  templateId?: unknown,
  /** A Word file he uploaded, by its upload #id, that Claude says is his form: filed as a template and used. */
  uploadId?: unknown,
  /** How the asking tool takes a form's id, for the note (templateNote idArg). */
  idArg?: { one: string; upload?: string },
  /**
   * ONE FORM OF THE KIND ASKED FOR IS THE FORM (the test lane, 10-09: a default notice, one default-notice form on
   * file, and the tool still answered "no template was named by its id" and listed every form: a round more than
   * needed). Only where the tool's kind is Claude's own typed choice (a tenancy notice's kind), and only when
   * exactly one template is filed as that kind: the forms' stored kinds compared exactly, nothing read. Two of the
   * kind, or none, is as before.
   */
  opts?: { oneOfKindIsIt?: boolean },
): Promise<{ tpl: TemplateRow; others: TemplateRow[] } | { ask: string } | null> {
  const all = await templatesOf(businessId);
  const othersOf = (tpl: TemplateRow) => all.filter((t) => t.kind === tpl.kind && t.id !== tpl.id);
  if (saidDealId(uploadId)) {
    const got = await templateFromUpload(businessId, readDealId(uploadId)!, kind, all);
    return "ask" in got ? got : { tpl: got.tpl, others: othersOf(got.tpl) };
  }
  // A "#12" typed where the name goes is the id (parse-only: digits of an id, never a meaning).
  const id = saidDealId(templateId) ? templateId : readDealId(choice) != null ? choice : undefined;
  if (saidDealId(id)) {
    const tpl = all.find((t) => t.id === readDealId(id));
    // parse-only: our own #id format
    if (!tpl) return { ask: templateNote(all, kind, undefined, `there is no template #${String(id).replace(/^#/, "").trim()}, so nothing was drafted.`, await wordUploads(businessId, all), idArg) };
    return { tpl, others: othersOf(tpl) };
  }
  const ofKind = opts?.oneOfKindIsIt && kind !== "other" ? all.filter((t) => t.kind === kind) : [];
  if (ofKind.length === 1) return { tpl: ofKind[0], others: [] };
  const uploads = await wordUploads(businessId, all);
  if (!all.length && !uploads.length) return null;
  return { ask: templateNote(all, kind, choice, undefined, uploads, idArg) };
}

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** A Word file, by its stored type or its name's ending: the file's format, never its meaning. Pure. */
export const isWordFile = (d: { fileName: string; mimeType?: string | null }): boolean =>
  // parse-only: file extension
  // resolver-ok: a file's type by its extension, not a record found by name
  d.mimeType === DOCX || d.fileName.trim().toLowerCase().endsWith(".docx");

/** His Word uploads not filed as one of his forms yet, newest first (#121): for "no form on file" never to be said while one waits. */
export async function unfiledWordUploads(businessId: number): Promise<Array<{ id: number; fileName: string }>> {
  return (await wordUploads(businessId, await templatesOf(businessId))).sort((a, b) => b.id - a.id).map((u) => ({ id: u.id, fileName: u.fileName }));
}

/** His Word uploads with their original kept, not filed as a template yet (no template holds the same stored file). */
async function wordUploads(businessId: number, all: TemplateRow[]): Promise<Array<{ id: number; fileName: string; fileKey: string; label: string | null }>> {
  const rows = await getBusinessDocumentRows(businessId);
  const held = new Set(all.map((t) => t.fileKey));
  return rows.filter((d) => !!d.fileKey && isWordFile(d) && !held.has(d.fileKey!))
    .map((d) => ({ id: d.id, fileName: d.fileName, fileKey: d.fileKey!, label: d.label ?? null }));
}

/**
 * AN UPLOADED WORD FILE CLAUDE SAYS IS HIS FORM, FILED AS HIS TEMPLATE (the realtor's run, 10-05).
 * He uploaded "LOI Template - Office Lease.docx" (upload #303); the letter was passed #303 as a
 * template id and said no template #303 exists, so the letter could not be drafted on his own form.
 * The upload's stored original becomes a template of the letter's kind, with no blanks placed: they
 * are placed when it is first filled (blanks), as for a form uploaded on the Forms page. One filed
 * before from the same stored file is that template, never a second. Nothing is read for meaning.
 */
export async function templateFromUpload(businessId: number, uploadId: number, kind: string, all?: TemplateRow[], done = "drafted"): Promise<{ tpl: TemplateRow } | { ask: string }> {
  const have = all ?? await templatesOf(businessId);
  const rows = await getBusinessDocumentRows(businessId);
  const doc = rows.find((d) => d.id === uploadId);
  const left = rows.filter((d) => !!d.fileKey && isWordFile(d) && !have.some((t) => t.fileKey === d.fileKey)).map((d) => ({ id: d.id, fileName: d.fileName }));
  const note = (lead: string) => ({ ask: templateNote(have, kind, undefined, lead, left) });
  if (!doc) return note(`there is no upload #${uploadId}, so nothing was ${done}.`);
  if (!isWordFile(doc)) return note(`upload #${uploadId} (${doc.fileName}) is not a Word file, and a form is filled as a Word file, so nothing was ${done}. Ask him for the Word version.`);
  if (!doc.fileKey) return note(`the original of upload #${uploadId} (${doc.fileName}) was not kept, so it cannot be filled and nothing was ${done}. Ask him to drop it again.`);
  const filed = have.find((t) => t.fileKey === doc.fileKey);
  if (filed) return { tpl: filed };
  // Opened once, to know it can be filled; a file that does not open as Word files nothing.
  try { textOf(await storageGetBytes(doc.fileKey)); }
  catch { return note(`upload #${uploadId} (${doc.fileName}) could not be opened as a Word document, so nothing was ${done}.`); }
  // parse-only: file extension
  const bare = doc.fileName.trim().toLowerCase().endsWith(".docx") ? doc.fileName.trim().slice(0, -5) : doc.fileName.trim();
  const name = (doc.label?.trim() || bare).slice(0, 200);
  const tpl = await addTemplate(businessId, {
    name, kind: TEMPLATE_KIND[kind] ? kind : "other", fileName: doc.fileName.slice(0, 300), fileKey: doc.fileKey, placeholders: [],
  } as never);
  console.log(`[templates] biz=${businessId} upload #${uploadId} filed as template #${(tpl as TemplateRow).id} (${kind})`);
  return { tpl: tpl as TemplateRow };
}

/** Rename one template; the web's rename and the chat door both call this. */
export async function renameTemplate(businessId: number, id: number, name: string): Promise<void> {
  await writeTemplate(businessId, id, { name: name.trim().slice(0, 200) });
}

/** The kinds a form is filed as, for Claude: "loi_lease (lease letter of intent), ...". */
export const templateKindsSaid = (): string => Object.entries(TEMPLATE_KIND).map(([k, v]) => `${k} (${v})`).join(", ");

export { TEMPLATE_KIND };
export type { TemplateRow };

/** "your Short LOI, or your Kestrow LOI": the alternatives a letter names under itself. */
export function describeTemplates(ts: TemplateRow[]): string {
  return ts.map((t) => `your ${t.name}`).join(", or ");
}

/** A stored form's own text, for Claude to place its blanks from (10-05). A form that cannot be read throws: never an empty form. */
export async function formText(tpl: { fileKey?: string | null }): Promise<string> {
  if (!tpl.fileKey) return "";
  const { formBytes, letterheadText, textOf } = await import("../../templates/docx");
  return storageGetBytes(tpl.fileKey).then((b) => withLetterhead(textOf(formBytes(b)), letterheadText(b)));
}

/**
 * The form's text with its letterhead said first, as one marked line (Bug 513): what the header and footer hold,
 * that a blank written as a blank there is filled like any other (the desk, 10-10), and that a draft changes no
 * other word of it, so Claude knows whose letterhead the form carries and that a name standing there is not a
 * blank it can fill. First, because a long form's text is cut at its end. Pure.
 */
export function withLetterhead(text: string, letterhead: string): string {
  const head = (letterhead ?? "").split("\n").map((l) => l.trim()).filter(Boolean).join(" | ");
  return head ? `[IN THE FORM'S HEADER AND FOOTER (ITS LETTERHEAD), WHICH A DRAFT NEVER CHANGES AND NO BLANK CAN BE PLACED IN, EXCEPT A BLANK WRITTEN AS A BLANK THERE (IN BRACKETS, BETWEEN STARS, BEHIND A # OR A $), WHICH YOU NAME AND WHICH IS FILLED LIKE ANY OTHER: ${head}]\n${text}` : text;
}

/** Claude passed blanks for this draft ({"<blank as written>":"<field>"}): at least one named. Pure. */
export function blanksPassed(blanks: unknown): boolean {
  return !!blanks && typeof blanks === "object" && !Array.isArray(blanks) && Object.keys(blanks as Record<string, unknown>).length > 0;
}

/**
 * A LETTER FORM OF THE OTHER KIND IS NOT USED WITHOUT CLAUDE'S WORD (item 71, 10-05: the LEASE letter
 * named for a purchase drafted the purchase on it). When the form Claude named is filed as the other
 * kind of letter, Claude is given its kind and its text in the turn and judges: confirmed: true when he
 * said to use it, or when its text is the letter this needs (a form filed under the wrong kind);
 * otherwise Claude tells him plainly and nothing is drafted. Null when the kinds agree, the form is not
 * a letter of intent, or Claude confirmed.
 */
/** A template with at least one blank placed. Pure. */
export const placedOn = (t: { placeholders?: unknown }): boolean => Array.isArray(t.placeholders) && t.placeholders.length > 0;

export async function otherKindAsk(tpl: { id: number; name: string; kind: string; fileKey?: string | null }, want: "loi_lease" | "loi_purchase", confirmed: unknown): Promise<string | null> {
  const letters = ["loi_lease", "loi_purchase"];
  // parse-only: typed template kinds
  if (!letters.includes(tpl.kind) || tpl.kind === want) return null;
  // parse-only: coercing a typed boolean-ish arg
  if (confirmed === true || (typeof confirmed === "string" && ["true", "yes"].includes(confirmed.trim().toLowerCase()))) return null;
  // Its text whole (rule 1: no cut; the old line cut it at 8,000 characters).
  const form = (await formText(tpl)).split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim()).join("\n");
  return resultLine({ notDrafted: { templateId: tpl.id, name: tpl.name, filedAs: tpl.kind, wanted: want }, confirmTakes: "his_word", ...(form ? { formText: form } : {}) });
}

/**
 * A WORD FILE OF HIS THAT IS NOT ONE OF HIS FORMS YET, SAID WHEN IT IS NAMED (the tester's #3656, 10-14: a dropped "Late Rent
 * Notice Template.docx" was read, its blanks listed, and the reply said it "isn't filed as one of your forms yet" with no
 * offer to file it; forms are the product). Whether it is a blank form, and of which kind, is Claude's to read from the file;
 * code only knows it is a Word file not yet filed. "" when it is not a Word file or is already one of his forms.
 */
export async function wordFileNotAFormNote(businessId: number, documentId: number): Promise<string> {
  const doc = (await getBusinessDocumentRows(businessId)).find((d) => d.id === documentId);
  if (!doc || !isWordFile(doc) || !doc.fileKey) return "";
  if ((await templatesOf(businessId)).some((t) => t.fileKey === doc.fileKey)) return "";
  return resultLine({ uploadId: documentId, fileName: doc.fileName, isForm: false, kinds: Object.keys(TEMPLATE_KIND) }, [{ job: "change_a_record", kind: "template", ids: { uploadId: documentId }, args: { op: "file" } }]);
}

/**
 * EVERY RECIPIENT IS ON HIS OWN CLIENT'S SIDE OF THE DOCUMENT'S DEAL (L172, the owner's LOI retest 10-26: a tenant-side letter was made to our
 * own client's contact, and a draft to his own client for review is a separate thing from who the letter is to). The document's deal by its
 * typed dealId; the parties in the client's role on it (deals.ts CLIENT_ROLE) and the people tied to them (contact ties); each recipient by
 * contact #id. False with no deal, no recipient, or any recipient outside that side. No word is read.
 */
export async function ownSideOnly(businessId: number, documentId: number, contactIds: number[]): Promise<boolean> {
  if (!contactIds.length) return false;
  const { getDeliverablesByBusinessId } = await import("../../db");
  const doc = (await getDeliverablesByBusinessId(businessId)).find((d) => d.id === documentId) as { dealId?: number | null } | undefined;
  if (!doc?.dealId) return false;
  const { getDeal, partiesFor, CLIENT_ROLE } = await import("./deals");
  const deal = await getDeal(businessId, doc.dealId);
  const role = deal ? CLIENT_ROLE[String(deal.kind)] : undefined;
  if (!role) return false;
  const clientParties = (await partiesFor(businessId, doc.dealId)).filter((p) => p.role === role).map((p) => Number(p.contactId));
  const { tiesOf } = await import("../../contactEntities");
  const ties = await tiesOf(businessId, clientParties);
  const side = new Set<number>([...clientParties, ...clientParties.flatMap((id) => (ties.get(id) ?? []).map((t) => t.contactId))]);
  return contactIds.every((id) => side.has(id));
}

/** A PDF stamped DRAFT on every page (L172): a draft to his own client, its blanks maybe still empty. Pure but for the PDF library. */
export async function stampedDraft(pdf: Buffer): Promise<Buffer> {
  const { PDFDocument, StandardFonts, rgb, degrees } = await import("pdf-lib");
  const doc = await PDFDocument.load(pdf);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    page.drawText("DRAFT", { x: width * 0.18, y: height * 0.38, size: 110, font, color: rgb(0.8, 0.8, 0.8), opacity: 0.45, rotate: degrees(35) });
  }
  return Buffer.from(await doc.save());
}
