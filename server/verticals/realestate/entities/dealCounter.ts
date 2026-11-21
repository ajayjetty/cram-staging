/**
 * A ROUND READ FROM ONE OF HIS FILES (deals rebuilt on the descriptions, 10-18): the old record_terms fromFile (an offer
 * letter read onto its company's deal) and review_counter (their redraft or their full agreement checked against what was
 * agreed, or against our last letter), one capability, the round's op from_file.
 *
 * Claude reads the file (read_file) and passes the deal and the file by #id, each term with its figure and the file's own
 * words for it (`quotes`, VERBATIM). With `review`, it also passes where the file states each agreed term (`found`, with
 * whether it is as agreed), what it sets that was never agreed (`added`) and what of our last letter it drops (`dropped`),
 * each with its words: nothing here reads the file for a term, compares words, or checks Claude's quotes (rule 4). Until
 * Claude has passed what the check needs, the op is turned back with what to read for (the agreed terms, or our letter's
 * text), and nothing is held.
 *
 * Then it waits for his yes with each term beside the file's words and the check; his yes records their round through the
 * round's own propose behaviour, and, for their full agreement, keeps on the deal that it was read (its closing's "lease
 * drafted" step reads it). Nothing is sent.
 */
import { resultLine } from "../../../sendResult";
import { z } from "zod";
import { and, desc, eq, inArray } from "drizzle-orm";
import { deliverables } from "../../../../drizzle/schema";
import { getBusinessDocumentOf } from "../../../db";
import { storageGetBytes } from "../../../storage";
import { textOf } from "../../../templates/docx";
import { SCAN_CHECK, scannedRow } from "../../../documentLimits";
import type { Applied, ApplyCtx, Patch, RecordRow } from "../../../records/types";
import { rowOfProjection } from "../../../records/doors";
import { RefusedWrite } from "../../../entities/store";
import { handOffCard } from "../cardText";
import { carryLines, carryOf } from "../carryList";
import { readTrack, withAgreementRead } from "../dealStages";
import { TERMS_ROUND, TERM_KEYS, TERM_LABELS, termFields, type TermKey } from "./termsRound";
import { termSaid, standing } from "./dealViews";
import { dealRec, roundsOf, trackWrite, type DealRec } from "./dealWrites";
import { inputId } from "../../../records/inputId";

const QUOTED = z.object({ label: z.string().trim().min(1).max(200).describe("What it is, in a few words."), quote: z.string().trim().min(1).describe("Its words in the file, VERBATIM.") }).strict();
export const FROM_FILE_FORM = {
  fromFile: z.number().int().positive().describe("The upload the terms were read from, by its #id."),
  // Some terms, not all (T-7, 10-20): in zod 4 a record keyed by an enum needs every key; partialRecord takes the ones given.
  quotes: z.partialRecord(z.enum(TERM_KEYS), z.string().trim().min(1)).optional().describe("Each term given, by its key: its own words in the file, VERBATIM."),
  review: z.boolean().optional().describe("true to check the file against what was agreed on the deal (or, with nothing agreed, against our last letter)."),
  agreement: z.boolean().optional().describe("true when the file is their full agreement (the lease) read against the agreed terms: kept on the deal for its closing."),
  found: z.array(z.object({ key: z.enum(TERM_KEYS), quote: z.string().trim().min(1).describe("The file's words for it, VERBATIM."), changed: z.boolean().describe("true when it is not as agreed.") }).strict()).optional()
    .describe("With review: where the file states each agreed term."),
  added: z.array(QUOTED).optional().describe("With review: what the file sets that was never agreed (or is not in our letter), each with its words."),
  dropped: z.array(QUOTED).optional().describe("With review and nothing agreed: each clause of our last letter the file drops, with its words in our letter."),
};
/** The working fields of the op: not facts of the round, never shown as fields on its card. */
export const FROM_FILE_WORKING = Object.keys(FROM_FILE_FORM);

/**
 * `given`: the terms given that carry the file's words (quotes), the ones recorded; `unquoted`: terms given with no words from
 * the file, never recorded, each named (T-7, the lifecycle's rule 3, 10-20: one term with no quote refused every term read).
 */
type Ctx = { deal: DealRec; file: { name: string; scanned: boolean }; agreed: Record<string, unknown> | null; given: TermKey[]; unquoted: TermKey[] };
const termsOf = (patch: Patch): TermKey[] => TERM_KEYS.filter((k) => termFields(k).some((f) => patch[f] !== undefined));

/** The text of the last letter we drafted on this deal, the one their counter answers; null when none is on file. */
async function ourLetterText(businessId: number, dealId: number): Promise<string | null> {
  const { db } = await import("./dealWrites");
  const [row] = await (await db()).select({ fileKey: deliverables.fileKey }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.dealId, dealId), inArray(deliverables.kind, Array.from((await import("../documentKinds")).LETTER_KINDS))))
    .orderBy(desc(deliverables.id)).limit(1);
  const key = row?.fileKey;
  return key ? textOf(await storageGetBytes(key)) : null;
}

/** The deal, the file, what was agreed and the terms given; refused in his words when the deal or the file is not on file. */
async function contextOf(businessId: number, patch: Patch): Promise<Ctx | string> {
  const deal = await dealRec(businessId, inputId(patch.dealId, "dealId"));
  if (!deal) return `There is no deal #${String(patch.dealId)}. Nothing was recorded.`;
  const doc = await getBusinessDocumentOf(businessId, Number(patch.fromFile));
  if (!doc) return `There is no upload #${String(patch.fromFile)}. Nothing was recorded.`;
  const { agreed } = standing(await roundsOf(businessId, deal.id));
  const d = doc as { fileName?: string | null; label?: string | null; extractedText?: string | null; mimeType?: string | null; fileSize?: number | null };
  const quotes = (patch.quotes ?? {}) as Record<string, string>;
  const all = termsOf(patch);
  return { deal, file: { name: d.label || d.fileName || `upload #${String(patch.fromFile)}`, scanned: scannedRow(d) }, agreed: agreed ? rowOfProjection(TERMS_ROUND, agreed).fields : null,
    given: all.filter((k) => !!quotes[k]?.trim()), unquoted: all.filter((k) => !quotes[k]?.trim()) };
}

/** The agreed terms, each by its key and as the round says it. */
const agreedList = (agreed: Record<string, unknown>) => TERM_KEYS.map((k) => ({ k, v: termSaid(agreed, k) })).filter((x): x is { k: TermKey; v: string } => !!x.v);

/**
 * WHAT THE OP NEEDS BEFORE ANYTHING IS HELD: the deal and the file on file, each term's words in the file, and for a check,
 * what Claude read for it. Its words back (what to read, what to pass), or null.
 */
export async function fromFileCheck(businessId: number, _row: RecordRow | null, patch: Patch): Promise<string | null> {
  const c = await contextOf(businessId, patch);
  if (typeof c === "string") return c;
  // EVERY TERM WITH THE FILE'S WORDS IS TAKEN (T-7, rule 3): one with none is named and left out, never the whole read refused.
  // Only when no term given has its words is nothing recorded.
  if (c.unquoted.length && !c.given.length) return `Each term needs the file's own words: ${c.unquoted.map((k) => TERM_LABELS[k]).join(", ")} came with none. Nothing was recorded.\n\n${unquotedForClaude(c)}`;
  const review = patch.review === true || patch.agreement === true;
  if (!review) return c.given.length ? null : "No terms were given. Nothing was recorded.";
  // The check not made yet stops the op only when there are no terms to record; with terms it is said beside them.
  const missing = await reviewMissing(businessId, c, patch);
  return missing && !c.given.length ? missing : null;
}

/**
 * WHAT HIS YES WRITES, SHOWN ON THE HELD CHANGE (records/types.ts OpSpec.onHold): the round's terms that carry the file's
 * words; each term given with none is left out of the card and named (fromFileRun leaves it out of the round). Pure.
 */
export function fromFileOnHold(patch: Patch): { writes: Patch; leftOut: Array<{ field: string; why: string }> } {
  const quotes = (patch.quotes ?? {}) as Record<string, string>;
  const unquoted = termsOf(patch).filter((k) => !quotes[k]?.trim());
  const left = new Set(unquoted.flatMap((k) => termFields(k)));
  const writes: Patch = Object.fromEntries(Object.entries(patch).filter(([k]) => !left.has(k)));
  return { writes, leftOut: unquoted.map((k) => ({ field: k, why: "no words from the file were given for it" })) };
}

/** The terms left out for want of the file's words, as data (2.10): the file and each term's key, its words needed. Pure. */
const unquotedForClaude = (c: Ctx): string => resultLine({ needsQuotes: { file: c.file.name, terms: c.unquoted } });
/** The terms left out for want of the file's words, said by name; "" with none. Pure. */
const unquotedSaid = (c: Ctx): string => c.unquoted.length
  ? `Not recorded, no words from ${c.file.name} were given for ${c.unquoted.length === 1 ? "it" : "them"}: ${c.unquoted.map((k) => TERM_LABELS[k]).join(", ")}.\n\n${unquotedForClaude(c)}` : "";

/** What a check of the file still needs from Claude before it can be made (what to read, what to pass); null when it can be made. */
async function reviewMissing(businessId: number, c: Ctx, patch: Patch): Promise<string | null> {
  if (patch.review !== true && patch.agreement !== true) return null;
  if (c.agreed) {
    if (!Array.isArray(patch.found) || !patch.found.length) {
      return `Read ${c.file.name} first, then pass found: where it states each agreed term (its key, its words as printed, and changed when it is not as agreed), and added for what it sets that was never agreed. The agreed terms: ${agreedList(c.agreed).map((t) => `${t.k} (${t.v})`).join("; ")}. Nothing was checked.`;
    }
    return null;
  }
  if (patch.agreement === true) return `Nothing is recorded as agreed on **${c.deal.title}** yet, so there is nothing to check their agreement against. Nothing was checked.`;
  const ours = await ourLetterText(businessId, c.deal.id);
  if (!ours) return `Nothing is agreed on **${c.deal.title}** yet, and there is no letter of ours on file to read their draft against. Nothing was checked.${c.given.length ? " Without review, the terms read from it are recorded as their round." : ""}`;
  if (!Array.isArray(patch.added) && !Array.isArray(patch.dropped)) {
    return `Nothing is agreed on **${c.deal.title}** yet, so ${c.file.name} is read against our last letter. Read ${c.file.name} first, then pass added (what their draft says that our letter does not, with its words) and dropped (each clause of our letter their draft drops, with its words in our letter); an empty list for either when there is none. Nothing was checked yet. Our last letter:\n\n${ours.trim()}`;
  }
  return null;
}

/**
 * Where a term of their paper stands, typed (the owner's phone redesign, 10-22: each term Matches / Differs / Never agreed): matches
 * (as agreed), differs (not as agreed), never_agreed (their paper sets it and nothing agreed it, or it is not in our letter),
 * not_found (an agreed term their paper does not state, as read), dropped (a clause of our letter their draft drops).
 */
export type CheckState = "matches" | "differs" | "never_agreed" | "not_found" | "dropped";
type CheckRow = { name: string; meta: string; right: string; tone: "good" | "warn"; check: CheckState };

/** The check, in lines, and its card's rows: each agreed term where the file states it (or not found), what it adds, what it drops. */
export function checkOf(c: Ctx, patch: Patch): { lines: string[]; rows: CheckRow[]; headline: string } | null {
  if (patch.review !== true && patch.agreement !== true) return null;
  const added = (Array.isArray(patch.added) ? patch.added : []) as Array<{ label: string; quote: string }>;
  const dropped = (Array.isArray(patch.dropped) ? patch.dropped : []) as Array<{ label: string; quote: string }>;
  const rows: CheckRow[] = [];
  const lines: string[] = [];
  let headline: string;
  if (c.agreed) {
    const found = (Array.isArray(patch.found) ? patch.found : []) as Array<{ key: TermKey; quote: string; changed: boolean }>;
    const findings = agreedList(c.agreed).map((t) => {
      const hit = found.find((x) => x.key === t.k);
      if (!hit) return { label: TERM_LABELS[t.k], state: "missing" as const, said: `${TERM_LABELS[t.k]} (agreed: ${t.v}) is not in their ${patch.agreement ? "agreement" : "draft"}, as read. Check it is still there.` };
      return hit.changed
        ? { label: TERM_LABELS[t.k], state: "changed" as const, said: `${TERM_LABELS[t.k]} was agreed at ${t.v}. The file says: "${hit.quote}".` }
        : { label: TERM_LABELS[t.k], state: "unchanged" as const, said: `${TERM_LABELS[t.k]} is as agreed: ${t.v} ("${hit.quote}").` };
    });
    const rank = { missing: 0, changed: 1, unchanged: 2 } as const;
    findings.sort((a, b) => rank[a.state] - rank[b.state]);
    const left = findings.filter((f) => f.state !== "unchanged").length;
    headline = left ? `Checked ${findings.length} agreed term${findings.length === 1 ? "" : "s"}: ${left} not as agreed.` : `Every agreed term is in their ${patch.agreement ? "agreement" : "draft"} as agreed (${findings.length}).`;
    lines.push(`**${headline}**`, `Read ${c.file.name} against what was agreed on ${c.deal.title}.`, ...findings.map((f) => `- ${f.said}`));
    const said = { missing: "not found", changed: "not as agreed", unchanged: "as agreed" } as const;
    const typed = { missing: "not_found", changed: "differs", unchanged: "matches" } as const;
    rows.push(...findings.map((f) => ({ name: f.label, meta: f.said, right: said[f.state], tone: f.state === "unchanged" ? "good" as const : "warn" as const, check: typed[f.state] })));
    if (added.length) lines.push("", patch.agreement ? "Set in the agreement, never agreed:" : "New in their draft, never agreed:", ...added.map((a) => `- ${a.label}: "${a.quote}"`));
  } else {
    headline = added.length || dropped.length ? `${c.file.name} against our last letter: ${added.length} added, ${dropped.length} dropped.` : `${c.file.name} keeps every clause of our last letter and adds nothing, as read.`;
    lines.push(`**${headline}**`, `Nothing is agreed on ${c.deal.title} yet, so their draft was read against our last letter.`);
    if (added.length) lines.push("", "New in their draft, not in our letter:", ...added.map((a) => `- ${a.label}: "${a.quote}"`));
  }
  if (dropped.length) lines.push("", "Clauses in our letter that their draft drops:", ...dropped.map((x) => `- ${x.label}: "${x.quote}"`));
  rows.push(...added.map((a) => ({ name: a.label, meta: `"${a.quote}"`, right: c.agreed ? "never agreed" : "not in our letter", tone: "warn" as const, check: "never_agreed" as const })));
  rows.push(...dropped.map((x) => ({ name: x.label, meta: `"${x.quote}"`, right: "dropped from ours", tone: "warn" as const, check: "dropped" as const })));
  if (c.file.scanned) lines.push(`Their file is a scan: what follows was ${SCAN_CHECK}.`);
  return { lines, rows, headline };
}

/** The lease check's one main action: his sentence to draft the reply to their paper, naming the file and the deal. Pure. */
export const draftReplyAction = (c: Pick<Ctx, "file" | "deal">): { label: string; prompt: string } =>
  ({ label: "Draft the reply", prompt: `Draft my reply to ${c.file.name} on ${c.deal.title}, from this check of its terms` });

/** Each term read, beside the file's words. */
function termsRead(c: Ctx, patch: Patch): string[] {
  const quotes = (patch.quotes ?? {}) as Record<string, string>;
  return c.given.map((k) => `- ${TERM_LABELS[k]}: ${termSaid(patch, k) ?? ""} ("${quotes[k]}")${c.file.scanned ? `, ${SCAN_CHECK}` : ""}`);
}

/** What is said beside the held change, before his yes: the terms with the file's words, and the check. */
export async function fromFileHeldNote(businessId: number, patch: Patch): Promise<string | null> {
  const c = await contextOf(businessId, patch);
  if (typeof c === "string") return c;
  const missing = await reviewMissing(businessId, c, patch);
  const check = missing ? null : checkOf(c, patch);
  return [
    ...(c.given.length ? [`From ${c.file.name}, each term with the file's own words:`, ...termsRead(c, patch), ""] : []),
    ...(c.unquoted.length ? [unquotedSaid(c), ""] : []),
    ...(missing ? [`Not checked yet: ${missing}`, ""] : []),
    ...(check?.lines ?? []),
    "",
    c.given.length ? "Check each figure against the file; on your yes this is recorded as their round on the deal." : "",
  ].filter((x, i, a) => x !== "" || (i > 0 && a[i - 1] !== "")).join("\n").trim();
}

/**
 * HIS YES: the round recorded through the round's own propose behaviour (`record`), their side unless Claude said ours, with
 * the file named on its change line; for their full agreement, its read kept on the deal; the check said with it.
 */
export async function fromFileRun(businessId: number, patch: Patch, ctx: ApplyCtx, record: (patch: Patch, ctx: ApplyCtx) => Promise<Applied>): Promise<Applied> {
  const c = await contextOf(businessId, patch);
  if (typeof c === "string") throw new RefusedWrite(c);
  const missing = await reviewMissing(businessId, c, patch);
  const check = missing ? null : checkOf(c, patch);
  // One main action: the reply to their paper, drafted from this check (it is drafted for his yes; nothing goes from here).
  if (check) handOffCard({ kind: "list", title: check.headline, subtitle: `${c.file.name} against ${c.deal.title}`, rows: check.rows, actions: [draftReplyAction(c)] } as never);
  // What the negotiation said to carry into the lease, listed first, to look for in their paper.
  const carry = check ? carryLines((await carryOf(businessId, c.deal.id))?.items ?? []) : [];
  // Their agreement is kept as read against the agreed terms only when that check was made.
  if (patch.agreement === true && !missing) {
    const d = await dealRec(businessId, c.deal.id);
    if (d) await trackWrite(businessId, d, withAgreementRead(readTrack(d.stageTrack), { uploadId: Number(patch.fromFile), fileName: c.file.name, at: new Date().toISOString(), ...(c.file.scanned ? { scanned: true as const } : {}) }), "agreement_read", ctx.reason);
  }
  const lines = [...carry, ...(check?.lines ?? []), ...(missing ? [`Not checked yet: ${missing}`] : []), ...(c.unquoted.length ? [unquotedSaid(c)] : [])];
  if (!c.given.length) {
    return { before: { id: 0, label: c.deal.title, fields: { dealId: c.deal.id } }, after: { id: 0, label: c.deal.title, fields: { dealId: c.deal.id } }, wrote: patch.agreement === true && !missing, changed: [], said: [...lines, patch.agreement === true && !missing ? `Kept on ${c.deal.title}: their agreement in ${c.file.name} was read against the agreed terms.` : ""].filter(Boolean).join("\n") };
  }
  // The round takes the terms with the file's words; a term given with none is left out (named in lines).
  const left = new Set(c.unquoted.flatMap((k) => termFields(k)));
  const round: Patch = {};
  for (const [k, v] of Object.entries(patch)) if (FROM_FILE_WORKING.indexOf(k) < 0 && !left.has(k)) round[k] = v;
  const quotes = (patch.quotes ?? {}) as Record<string, string>;
  const source = `From ${c.file.name}: ${c.given.map((k) => `${TERM_LABELS[k]} "${quotes[k]}"`).join("; ")}`;
  const a = await record(round, { ...ctx, reason: `${source}. ${ctx.reason}`.trim() });
  return { ...a, note: [a.note, `Recorded from ${c.file.name}, as you were shown it.${c.file.scanned ? ` Each term was ${SCAN_CHECK}.` : ""}`, ...(lines.length ? ["", ...lines] : [])].filter((x) => x != null).join("\n") };
}
