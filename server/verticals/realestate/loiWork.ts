/**
 * "Draft the LOI", step 7, from chat.
 *
 * Everything this needs already existed: the deal knows its property and parties, the
 * terms know what round the negotiation is on, the firm's own template knows its blanks,
 * and generateLetter fills one from the others. What did not exist was the sentence. The
 * owner said "draft the LOI" between meetings and the model, offered tools that all did
 * something else, answered with prose about letters of intent.
 *
 * The letter states the LATEST round, not the agreed one (useAgreed=false), because an
 * LOI is usually the next offer rather than a record of the last one, the same default
 * templatesRouter.generate ships with, for the same reason.
 *
 * The reply IS the check: every blank, what went into it, and what is still standing
 * open, because the whole safety story of the template filler is that a user reads
 * that list before the letter leaves the building.
 */
import { optionalRead } from "../../notRead";
import { lookOf } from "./documentKinds";
import { dealPaper, isPurchaseKind } from "../../../shared/dealWords";
import { DOCUMENTS_WHERE } from "../../../shared/newDocument";
import { and, desc, eq, lt } from "drizzle-orm";
import { inList } from "../../inList";
import { deliverables } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { fileDocument, readDocumentValues, valuesOf } from "./documentValues";
import { storagePut } from "../../storage";
import { ENV } from "../../_core/env";
import { OPTIONAL_BLANK, type MappedPlaceholder } from "../../templates/mapping";
import { getDeal, listDeals } from "./deals";
import { dealChoices, documentChoices, openDealById, readDealId, saidDealId } from "./dealChoice";
import { focusCandidates } from "./dealContext";
import { saidYes } from "./activeClient";
import { draftedLine, moreWordsLine, fillLetter, generateLetter, isOwnerSide, letterheadSaid, LETTER_FIELDS_SAID, unmatchedSays, writerSays } from "./generate";
import { allFoundFilled, foundFilledChip, READ_BEFORE_IT_GOES } from "../../templates/verify";
import { askForBlanks, MapNotConfirmed, mapToConfirmAsk, NoBlanksPlaced, BLANK_NAMING } from "./blankAsk";
import { resultLine } from "../../sendResult";
import { replyWithCard } from "./cardText";
import { addTurnStated, markStoppedForCorrection } from "../../_core/turnPayload";
import { agentTypeFor } from "../../../shared/workOwners";
import type { DiffCard } from "../../../shared/cards";
import { documentSlug } from "./docSlug";
import { describeTemplates, formText, ONLY_YOU_LETTER, pickTemplate, placedOn, templatesOf } from "./docWork";
import { formKindAsk, formSaid } from "./kindFits";
import { notWorkedOnDeal, workedOnDeal, wroteOnDeal } from "./lastList";
import { partiesWithNames } from "./deals";
import { humanTerm, LEASE_FIELD_LABELS, PURCHASE_FIELD_LABELS, listVersions, timelineFrom } from "./dealTerms";
import { figuresOf, termOnRound } from "./termFigures";
import { BLANK_NAME, blankHints, blankNameFor, namesOnList, ownLineNames, sayForBlank, type ForDeal } from "./blankNames";
import type { BlanksToFill } from "../types";
import { deliverableHeadlines } from "./deliverablesRead";
import { forClaude as noteForClaude } from "../../whichOne";
import { couldNotRead } from "./notRead";
import { namePossessive } from "../../../shared/possessive";
import { shownZoneOfId, type ShownZone } from "../../zone";

// A blank's plain name and what goes in it live in ./blankNames.

/**
 * EVERY FIELD ON THE LETTER, IN ITS ORDER, WITH WHAT IT SAYS.
 *
 * The panel listed only the blanks, so a letter with fifteen fields opened as four rows
 * ("Client", "Rent starts", "Delivery", "Dear line") and the owner asked whether that was
 * the whole form. Every field is shown: filled ones with their value, blanks marked with
 * the sentence that fills them. Kept on the letter, so reopening it later shows exactly
 * what that letter says, not what the deal says now. Each row is named by the field Claude placed
 * on the blank; a blank not placed yet has no row here (the reply lists it), and no template label
 * is judged a name by its length or its ending (the audit, 10-05).
 */
type LetterField = { name: string; value: string | null; state: "ok" | "missing" | "untraced"; say?: string };
export function letterFields(rows: Array<{ field?: string | null; label: string; value: string | null; state: "ok" | "missing" | "untraced" }>, sale: ForDeal = false): LetterField[] {
  const labels: Record<string, string> = { ...(PURCHASE_FIELD_LABELS as Record<string, string>), ...(LEASE_FIELD_LABELS as Record<string, string>) };
  const out = new Map<string, LetterField>();
  for (const r of rows) {
    const f = r.field ?? "";
    const blank = blankNameFor(f, sale);
    // A term under a name of Claude's own (generate.ts OWN_NAME_SAID) is shown by that name in plain words.
    const name = blank?.name ?? labels[f] ?? (f && !f.startsWith("$") ? humanTerm(f) : "");
    if (!name) continue;
    const seen = out.get(name);
    // Two FILLED fields that share a plain name and say different things are both shown, the
    // second as another line of that name (the read of Bug 250: "Your name" and "agent of firm"
    // are one plain name, and once filled rows kept their field one was dropped).
    if (seen && seen.state === "ok" && r.state === "ok" && (r.value ?? "") !== (seen.value ?? "")) {
      const again = `${name} (another line)`;
      if (!out.has(again)) out.set(again, { name: again, value: r.value ?? null, state: r.state });
      continue;
    }
    // One row per name; a filled copy beats a blank one ("Your name" is two template fields).
    if (seen && (seen.state === "ok" || r.state !== "ok")) continue;
    out.set(name, { name, value: r.state === "missing" ? null : (r.value ?? null), state: r.state, ...(blank ? { say: blank.say } : {}) });
  }
  return Array.from(out.values());
}
/** Where a field of the letter stands against the deal's last letter, typed (the phone's "changed from the last one"). */
type ChangeState = "changed" | "same" | "blank" | "check";
type LetterRow = { field: string; after: string; before?: string; state?: ChangeState };

/**
 * A field as a row on the card: its value, or how to fill it. With the deal's last letter (`last`, its stored fields by name),
 * each row says where it stands against it: blank (still to fill), check (on the page but not from his records), same (the last
 * letter said the same), or changed (with what the last letter said, when it said anything). With no last letter there is
 * nothing to compare, and no row says so.
 */
export function fieldRow(f: LetterField, last?: Map<string, LetterField> | null): LetterRow {
  if (f.state === "missing") return { field: f.name, after: f.say ? `still blank: ${f.say}` : "still blank", ...(last ? { state: "blank" as const } : {}) };
  if (f.state === "untraced") return { field: f.name, after: `${f.value ?? ""} (check this: not from your records)`.trim(), ...(last ? { state: "check" as const } : {}) };
  const row: LetterRow = { field: f.name, after: f.value ?? "" };
  if (!last) return row;
  const was = last.get(f.name);
  const before = was && was.state !== "missing" && was.value != null ? was.value : null;
  if (before != null && before === (f.value ?? "")) return { ...row, state: "same" };
  return { ...row, state: "changed", ...(before != null ? { before } : {}) };
}

/**
 * THE DEAL'S LAST LETTER BEFORE THIS ONE, ITS FIELDS BY NAME (as it was drafted: its stored fields, documentValues.ts): the
 * newest ready letter on the deal filed before `thisId`. Null when there is none. Throws when it cannot be read.
 */

/**
 * A BUTTON THAT EMAILS A LETTER: ITS LABEL AND ITS SENTENCE MADE TOGETHER, SO THEY NAME THE SAME PERSON AND THE SAME LETTER (L127, the
 * owner 10-23: "Email it to Daniel" sent "Email the newest LOI ... to the other side"). `letter`: the letter in his words; `to`: the person
 * it goes to, by name, or none (then neither the label nor the sentence names anyone, and the send asks who). Pure.
 */
function emailStep(letter: string, to: string | null): { label: string; say: string } {
  const who = (to ?? "").trim();
  return who
    ? { label: `Approve and email it to ${who}`, say: `Email ${letter} to ${who}` }
    : { label: "Approve and email it", say: `Email ${letter}; ask me who it goes to` };
}

async function lastLetterFields(businessId: number, dealId: number, thisId: number): Promise<Map<string, LetterField> | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [row] = await db.select({ id: deliverables.id }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.kind, "loi"), eq(deliverables.status, "ready"), eq(deliverables.dealId, dealId), lt(deliverables.id, thisId)))
    .orderBy(desc(deliverables.id)).limit(1);
  if (!row) return null;
  const stored = (await valuesOf(businessId, row.id, ["fields"])).fields;
  return new Map((Array.isArray(stored) ? (stored as LetterField[]) : []).map((f) => [f.name, f] as const));
}

/**
 * The letter's rows against the deal's last letter. A last letter that could not be read is said on its own row, never taken
 * for no last letter.
 */
async function rowsAgainstLast(businessId: number, dealId: number | null, thisId: number | null, fields: LetterField[]): Promise<{ rows: LetterRow[]; last: Map<string, LetterField> | null }> {
  if (!dealId || !thisId) return { rows: fields.map((f) => fieldRow(f)), last: null };
  try {
    const last = await lastLetterFields(businessId, dealId, thisId);
    return { rows: fields.map((f) => fieldRow(f, last)), last };
  } catch (e) {
    console.error(`[loiWork] biz=${businessId} deal ${dealId}: the last letter before #${thisId} could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { rows: [{ field: "Changed from the last one", after: "could not be read just now" }, ...fields.map((f) => fieldRow(f))], last: null };
  }
}

/**
 * THE NEWEST LETTER ON A DEAL, AND WHETHER THE TERMS MOVED AFTER IT WAS DRAFTED.
 *
 * The owner changed the term on a deal to five years, asked for "the updated LOI", and got
 * a list with a letter that still said the old term: a letter does not change when its
 * deal does, and nothing said so. A letter is OUT OF DATE when a round with a real change
 * in it was recorded after the letter was drafted. Dates, not a stored version number, so
 * every letter already on file is judged the same way as a new one.
 */
type Round = { version: number; at: unknown; authoredBy?: string | null; figures?: unknown; changes?: Array<{ field: string; label?: string; to?: unknown; removed?: boolean }> };

/** The people a letter prints: the client (tenant or buyer) and the other side. */
const LETTER_ROLES = new Set(["tenant", "buyer", "landlord", "seller"]);
type Person = { name?: string | null; role: string; addedAt?: unknown };

/**
 * What changed after `at` that the letter carries: rounds with a real change, and people it
 * names (client, landlord) put on the deal since. Summed up in words, oldest first.
 *
 * People count since 2026-09-26: "change the client name to Lena Roy", then "show me the
 * new LOI", showed the old letter with Client blank and no word that it was behind, because
 * only a round of terms could make a letter out of date.
 */
export function behindBy(timeline: Round[], at: Date, people: Person[] = [],
  /** The values the letter itself prints (its stored fields): a person it already names is not behind it (night #47). */
  printed: string[] = [],
): null | { version: number; at: Date; whose: "your" | "their"; what: string } {
  const after = timeline.filter((v) => new Date(v.at as string).getTime() > at.getTime() && (v.changes ?? []).length > 0);
  // A stored field equal to the name, never a name found inside other words.
  const onPaper = (name: string) => printed.some((v) => v.trim().toLowerCase() === name.trim().toLowerCase());
  const joined = people.filter((p) => LETTER_ROLES.has(p.role) && p.name && p.addedAt && new Date(p.addedAt as string).getTime() > at.getTime() && !onPaper(p.name));
  const newest = after[0];
  if (!newest && !joined.length) return null;
  // Each term under its label as the deal shows it, the figure first (the test lane's night #47: "ti allowance fifty a foot").
  const terms = Array.from(new Map(after.slice().reverse().flatMap((v) => (v.changes ?? []).map((c) => {
    const name = c.label || humanTerm(c.field);
    // As the round's own line says it (the owner's #3657, 10-14: "Free rent 2 months (2 months free)" here though Claude
    // passed plain): termOnRound honors the plain flag stored with the figure; a round kept before it has none.
    return [c.field, c.removed ? `${name} dropped` : `${name} ${termOnRound(c.field, String(c.to ?? ""), figuresOf(v.figures), name)}`.trim()] as const;
  }))).values());
  const who = joined.map((p) => `${p.name} became the ${p.role}`);
  const latest = Math.max(newest ? new Date(newest.at as string).getTime() : 0, ...joined.map((p) => new Date(p.addedAt as string).getTime()));
  return {
    version: newest?.version ?? 0, at: new Date(latest), whose: newest?.authoredBy === "them" ? "their" : "your", // rule4-ok: zero means no round yet, read by behindSay as its deal
    what: [...terms, ...who].join("; "),
  };
}

/**
 * THE DEAL'S OWN PAPER, BY ITS STORED KIND (B3 on the bridge, 10-06: a buyer's offer was called "the
 * letter of intent"): a sale's (buyer rep, sale listing) is the purchase offer; a lease's the letter of
 * intent. Compared exactly (isPurchaseKind); no words read. Pure.
 */
export function paperOf(kind: string | null | undefined): { one: string; title: string } {
  return isPurchaseKind(kind) ? { one: "purchase offer", title: "Purchase offer" } : { one: "letter of intent", title: "Letter of intent" };
}

/** The forms filed as a letter of intent (docWork.ts TEMPLATE_KIND): their paper is named by the deal's kind (paperOf). */
const LETTER_FORMS = new Set(["loi_lease", "loi_purchase"]);

/**
 * WHAT A DOCUMENT MADE FROM A FORM IS CALLED: WHAT THE FORM CALLS ITSELF (FIX4 D, the owner's yes 11-01: "the document's kind and title
 * come from its template: a proposal is 'Proposal to Lease', not 'letter of intent'"). Its own title, kept on the form (formTitle, read
 * from the form by Claude); a form filed as a letter of intent with none kept, by its kind on the deal (paperOf); null for a form of any
 * other kind whose title is not read yet (it is asked for: formTitleAsk), never a stock name. Pure.
 */
export function formPaper(tpl: { kind?: string | null; formTitle?: string | null }, dealKind: string | null | undefined): { one: string; title: string } | null {
  const own = String(tpl.formTitle ?? "").trim();
  if (own) return { one: own, title: own };
  return LETTER_FORMS.has(String(tpl.kind ?? "")) ? paperOf(dealKind) : null;
}

/**
 * WHAT ANY DOCUMENT MADE FROM A FORM IS TITLED BY (FIX4 D): what the form calls itself (formPaper), else the form itself as he named it
 * (its name on file): always from the form, never a stock name. Pure.
 */
export function formDocumentTitle(tpl: { name: string; kind?: string | null; formTitle?: string | null }, dealKind: string | null | undefined): string {
  return formPaper(tpl, dealKind)?.title ?? tpl.name;
}

/** The paper of a letter on file, by its form's own title when the form keeps one, else as the deal names it (a letter made before 0220). */
export async function paperOfLetter(businessId: number, letter: { templateId?: number | null }, dealKind: string | null | undefined): Promise<{ one: string; title: string }> {
  const tpl = letter.templateId != null ? await (await import("./entities/template")).templateRow(businessId, letter.templateId) : undefined;
  return (tpl && formPaper(tpl as { kind?: string; formTitle?: string | null }, dealKind)) || paperOf(dealKind);
}

/** Said on a letter's card and under it when its "behind its terms" check could not be made. */
const BEHIND_NOT_CHECKED = "Whether it is behind its deal's terms could not be checked just now.";
const BEHIND_NOT_CHECKED_CHIP = "Not checked against its terms";

type LetterOnDeal = {
  id: number; title: string; slug: string | null; at: Date; blanks: string[];
  /** "purchase offer" on a sale, "letter of intent" on a lease (paperOf). */
  paper?: string;
  stale: null | { version: number; at: Date; whose: "your" | "their"; what: string };
};
/** What an optional line left unfilled is said with. */
const LEFT_AS_WRITTEN = "left as your form wrote it, open in the Word file";

/** The form's optional blanks, each named by its own line as the form writes it ("the \"per month, ______.\" line"). Pure. */
export function optionalLinesLeft(placeholders: MappedPlaceholder[]): string[] {
  const names = placeholders.filter((p) => p.field === OPTIONAL_BLANK).map((p) => {
    const before = [p.leadingWord, p.leadingMark].filter(Boolean).join(" ");
    const after = p.trailingWords || p.trailingWord || ""; // rule4-ok: the form's own words beside a blank, template structure
    // parse-only: punctuation after a blank on a form line
    return `the "${[before, p.token].filter(Boolean).join(" ")}${after ? (/^[.,;:]/.test(after) ? after : ` ${after}`) : ""}" line`;
  });
  return Array.from(new Set(names));
}

/** The days of the letters filed on a deal before this one, oldest first. Throws when they cannot be read. */
async function earlierLettersOn(businessId: number, dealId: number, thisId: number): Promise<string[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ id: deliverables.id, dealId: deliverables.dealId, createdAt: deliverables.createdAt }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.kind, "loi"), eq(deliverables.status, "ready")))
    .orderBy(deliverables.id);
  const zone = await shownZoneOfId(businessId);
  return rows.filter((r) => r.id !== thisId && r.id < thisId && r.dealId === dealId)
    .map((r) => shortDate(new Date(r.createdAt as unknown as string), zone));
}

/** The newest letter on a deal, or null when none is filed. No database, or the people on the deal unreadable, is
 *  always thrown: a letter is never shown as current on a failed read. */
async function newestLetterFor(businessId: number, dealId: number, dealKind?: string | null): Promise<LetterOnDeal | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [row] = await db.select({
    id: deliverables.id, title: deliverables.title, slug: deliverables.slug, createdAt: deliverables.createdAt,
  }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.kind, "loi"), eq(deliverables.status, "ready"), eq(deliverables.dealId, dealId)))
    .orderBy(desc(deliverables.id)).limit(1);
  if (!row) return null;
  const at = new Date(row.createdAt as unknown as string);
  // Its blanks and its printed fields, from its own typed rows (documentValues.ts).
  const own = await valuesOf(businessId, row.id, ["paper", "fields"]);
  const blanks = own.paper?.blanks;
  const [versions, people, asked] = await Promise.all([listVersions(businessId, dealId), partiesWithNames(businessId, dealId),
    // A listing's asking changed after it is behind it too, from the record of changes (the listing slice, 10-17).
    (await import("./listingDeals")).askingChangesByDeal(businessId, [{ id: dealId, kind: dealKind }])]);
  const timeline = (await import("./listingDeals")).withAskingChanges(timelineFrom(versions, dealKind), asked.get(dealId) as never); // newest first
  return {
    id: row.id, title: row.title ?? paperOf(dealKind).title, slug: row.slug ?? null, at, paper: paperOf(dealKind).one,
    blanks: Array.isArray(blanks) ? blanks.map(String) : [],
    stale: behindBy(timeline as Round[], at, people as Person[], printedOf(own.fields)),
  };
}

/**
 * WHETHER A DRAFT LETTER IS BEHIND ITS DEAL (the test lane's T5 3, 10-13: a draft LOI made before the landlord's
 * round 2 was listed with no word of it). The ready ones are judged by documentSources; a draft is judged here, by
 * the same behindBy, from its own row whatever its status. Throws when it cannot be read; the caller says so.
 */
export async function draftsBehind(businessId: number, letters: Array<{ id: number; dealId: number; dealKind?: string | null }>): Promise<Map<number, { version: number; what: string }>> {
  const out = new Map<number, { version: number; what: string }>();
  if (!letters.length) return out;
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ id: deliverables.id, createdAt: deliverables.createdAt }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), inList(deliverables.id, letters.map((l) => l.id))));
  const printed = await readDocumentValues(businessId, rows.map((r) => r.id), ["fields"]);
  for (const l of letters) {
    const row = rows.find((r) => r.id === l.id);
    if (!row) continue;
    const [versions, people, asked] = await Promise.all([listVersions(businessId, l.dealId), partiesWithNames(businessId, l.dealId),
      // A listing's asking changed after it is behind it too, from the record of changes (the listing slice, 10-17).
      (await import("./listingDeals")).askingChangesByDeal(businessId, [{ id: l.dealId, kind: l.dealKind }])]);
    const stale = behindBy((await import("./listingDeals")).withAskingChanges(timelineFrom(versions, l.dealKind), asked.get(l.dealId) as never) as Round[], new Date(row.createdAt as unknown as string), people as Person[], printedOf(printed.get(row.id)?.fields));
    if (stale) out.set(l.id, { version: stale.version, what: stale.what });
  }
  return out;
}

/** The values a letter prints, from its stored fields (its deliverableFields rows). Pure. */
export const printedOf = (fields: Array<{ value?: unknown }> | null | undefined): string[] =>
  (fields ?? []).map((f) => String(f?.value ?? "")).filter(Boolean);

const shortDate = (d: Date, zone: ShownZone) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...zone });

/**
 * THE ONE LINE THAT SAYS A LETTER IS OLDER THAN ITS DEAL'S TERMS, the two days first (bug 11-02 b, the owner: "the pull-up says when the
 * letter is older than the deal's terms"; "Show me the LOI" opened the Oct 29 letter and he read its printed lines as the deal's). From
 * the rounds read now, and else from the letter's own typed mark (deliverables.outOfDateAt, stamped when a round was recorded after it).
 */
function staleLine(l: { paper?: string; at: Date; stale: LetterOnDeal["stale"] }, zone: ShownZone, markedAt?: Date | null): string {
  const changed = l.stale?.at ?? markedAt ?? null;
  if (!changed) return "";
  return `**The ${l.paper ?? "letter of intent"} on file is older than the deal's terms.** It was drafted on ${shortDate(l.at, zone)}; the deal's terms changed on ${shortDate(changed, zone)}${l.stale?.what ? `: ${l.stale.what}` : ""}. It still has the old details.`;
}

type Biz = { id: number; name: string };

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** A deal on the purchase side, by its stored kind compared exactly: a sale listing or a buyer rep. Pure. */
export const isPurchaseDeal = isPurchaseKind;

/**
 * The letter Claude said this is, "lease" or "purchase" (its typed argument); with none, the
 * deal's own stored kind compared exactly. Never a pattern on the kind. Pure.
 */
export function letterKindOf(letter: unknown, dealKind: string | null | undefined): "loi_lease" | "loi_purchase" {
  if (letter === "purchase") return "loi_purchase";
  if (letter === "lease") return "loi_lease";
  return isPurchaseDeal(dealKind) ? "loi_purchase" : "loi_lease";
}

/**
 * Which deal they meant, the same rules dealWork.dealOfCall applies: a write
 * (a letter, the agreed terms, a packet, an offer) goes on the deal Claude named by its id and
 * no other; without one it changes nothing and lists the deals the words matched, with their
 * ids and clients. A READ (send_loi) may still find the deal by the name Claude
 * typed; with none, the deals are listed with their ids and nothing is read. The deal written
 * last and the only deal in negotiation are no longer taken.
 */
/**
 * Lines added after a list: with an empty line first when the last line is a bullet, so the
 * sentence is its own paragraph and not more of the last bullet. Changes `lines`.
 */
function addAfterList(lines: string[], more: string[]): void {
  if (!more.length) return;
  if (lines[lines.length - 1]?.startsWith("- ")) lines.push("");
  lines.push(...more);
}

export async function dealOfCallLoosely(
  businessId: number,
  reference: string | undefined,
  said: string,
  dealId?: unknown,
  use: "write" | "read" = "write",
  /** The deal kinds the tool works on, so the deals offered are only those it could be (#38). */
  kinds?: string[],
): Promise<{ dealId: number } | { ask: string }> {
  if (saidDealId(dealId)) {
    const id = readDealId(dealId);
    const deal = id == null ? null : await openDealById(businessId, id);
    if (deal) workedOnDeal(businessId, deal.id); else if (id != null) notWorkedOnDeal(businessId, id);
    // parse-only: our own "#n" id form, echoed back
    return deal ? { dealId: deal.id } : { ask: `There is no open deal #${String(dealId).replace(/^#/, "").trim()}. Nothing was changed.\n${await dealChoices(businessId)}` };
  }
  // NO DEAL IS TAKEN BY ITS NAME (G3.13): an exact title too only narrows the deals listed, each with its #id.
  const candidates = await focusCandidates(businessId);
  if (!candidates.length) {
    return { ask: `There are no deals on file yet.\n\n${noteForClaude('open_deal {"clientId":<the client\'s contact #id>,"kind":"<tenant_rep, buyer_rep or management>","listingIds":[]} opens one (new_client adds a client first); a listing of his own is change_record op open_listing with patch.address and patch.city.')}` };
  }
  // The deal Claude named, against the deals' own names, only NARROWS the deals shown, on a read as
  // on a write (the audit, 10-05); recency never picks one. His sentence is not read.
  const lead = use === "write" ? undefined : "Which deal? Nothing was read; pass its id.";
  // A NAME NARROWS NOTHING: every deal is listed with its #id, and resolve_entity finds the one he named.
  void reference;
  // The deals with their ids, so Claude can pick the one his words name and continue.
  return { ask: await dealChoices(businessId, [], { ...(lead ? { lead } : {}), ...(kinds ? { kinds } : {}) }) };
}

/**
 * What a blank is, by the record field behind it, and for Claude which tool closes it. A blank
 * is a gap in the deal's record; the note names the tool, never words for him to type.
 */
export function howToFill(field: string | null | undefined, dealTitle: string, kind?: string | null): string {
  // By the side he is on: on a listing his client is the landlord or the seller, and
  // the other side is the tenant or the buyer.
  const sale = isPurchaseDeal(kind);
  const listing = kind === "listing_lease" || kind === "listing_sale";
  const other = listing ? (sale ? "buyer" : "tenant") : sale ? "seller" : "landlord";
  const client = listing ? (sale ? "seller" : "landlord") : sale ? "buyer" : "tenant";
  // A BLANK WITH NO FIELD IS NOT FILLED (the test lane's Flow 5, 10-14: this said "it is filled in the Word file"; it is
  // not, generate.ts buildValues leaves it as the form writes it). Said as it is.
  if (!field) return "Nothing on file fills this blank; it is left open in the Word file for you to fill in.";
  const party = (role: string) => noteForClaude(`change_record {"kind":"deal_party","op":"add","patch":{"dealId":<this deal's #id>,"contactId":<their contact #id>,"role":"${role}"}} puts the person he names on the deal and the letter.`);
  if (field === "$recipientName") return `No ${other} on ${dealTitle} yet. ${party(other)}`;
  if (field === "$clientName") return `No client on ${dealTitle}. ${party(client)}`;
  if (field === "$otherPartyName") return `No ${other} on ${dealTitle} yet. ${party(other)}`;
  // On a sale the landlord's blank is the seller's (B3 on the bridge, 10-06).
  if (field === "$landlordName") return sale ? `No seller on ${dealTitle}. ${party("seller")}` : `No landlord on ${dealTitle}. ${party("landlord")}`;
  if (field === "$agentName" || field === "$agentOfBusiness") return `The template has no "Sincerely, <name>" line to read the signer from; it is added to the template once.`;
  // The account's own address, phone or email (account 43, 10-26): read from his profile; none there is said as that.
  if (field === "$agentAddress" || field === "$agentPhone" || field === "$agentEmail") return `Not on file: ${BLANK_NAME[field].say.replace(", from your profile", "")} in your profile.`;
  if (field === "$propertyAddress") return `No address on ${dealTitle}. ${noteForClaude('change_record {"kind":"property","targetId":<the deal\'s building #id>,"op":"update","patch":{"address":"<the address he gives>"}} sets it; a deal with no building on file takes one by op update on the deal with patch.propertyId.')}`;
  if (field === "$today") return "The date line is filled from today's date; if it is still blank the template's date line is not on its own line.";
  // What the blank is, never an example value (bug 52: example names and figures read as
  // suggestions for this deal).
  if (BLANK_NAME[field]) return `Not in the deal's terms yet: ${BLANK_NAME[field].say}.`;
  // A blank placed on a term under a name of Claude's own (generate.ts OWN_NAME_SAID): the name is said to Claude, so his answer fills it.
  if (!field.startsWith("$")) return `Not in the deal's terms yet. ${noteForClaude(`what he gives for it is passed in terms as ${field}.`)}`;
  return `Not on file.`;
}

/** A question for the start to return: typed, so `"ask" in` tells it from the work. */
const askBack = (ask: string): { ask: string } => ({ ask });

/** The two #ids the letter is filled from (fill_letter, S7): the deal and his form, each a whole number; null when not one. Pure. */
const idOf = (v: unknown): number | null => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

/**
 * WHICH DEAL AND WHICH FORM, BY THE TWO #IDS fill_letter TAKES (the owner's plan 11-02, S7: "fill letter: dealId and templateId only,
 * through fillLetter"). Read before anything is written, so the turn says it before the letter goes behind the conversation. Nothing
 * else is taken from the call: every value printed comes from the records (generate.ts fillLetter), and a form of the other kind of
 * deal is drafted as well (the desk's ruling 11-02 (4): its lines of the other kind print as lines and are named, never refused whole).
 */
async function loiStart(biz: Biz, args: Record<string, unknown>) {
  const read = await letterOrderOf(biz, args);
  if ("ask" in read) return askBack(read.ask);
  const { order, deal, tpl } = read;
  const kind: "loi_lease" | "loi_purchase" = tpl.kind === "loi_purchase" ? "loi_purchase" : "loi_lease";
  return { found: { dealId: order.dealId }, deal, kind, order, chosen: { tpl, others: [] as typeof tpl[] } };
}

/**
 * THE LETTER'S ORDER, FROM fill_letter's TYPED INPUTS (S7 as the desk ruled it 11-02; hard rule 1: nothing a broker can do is cut): exactly
 * one of a deal and a person with no deal (L105: filled from that contact's records, dealId 0), checked here; his form; his added lines, the
 * side "our client" takes, and a label, each as typed. A deal, person or form not on file is said, and nothing is drafted.
 */
export async function letterOrderOf(biz: Biz, args: Record<string, unknown>): Promise<{ ask: string } | { order: import("./generate").LetterOrder; deal: NonNullable<Awaited<ReturnType<typeof getDeal>>>; tpl: Awaited<ReturnType<typeof templatesOf>>[number] }> {
  const dealId = idOf(args.dealId), contactId = idOf(args.contactId), uploadId = idOf(args.uploadId);
  if ((dealId == null) === (contactId == null)) return { ask: `No letter was drafted: a letter is for one deal or for one person with no deal. ${noteForClaude("pass the deal in dealIds or the person in contactIds, one of them.")}` };
  if ((idOf(args.templateId) == null) === (uploadId == null)) return { ask: `No letter was drafted: it is filled on one form. ${noteForClaude("pass his form in templateIds, or the Word form he sent in uploadIds, one of them.")}` };
  // THE WORD FORM HE SENT, FILED AS HIS FORM AND USED (a user's run, 10-05; kept by the desk's sweep 11-02): one filed before from the same file is that form.
  let templateId = idOf(args.templateId);
  if (uploadId != null) {
    const filed = await (await import("./docWork")).templateFromUpload(biz.id, uploadId, "loi");
    if ("ask" in filed) return { ask: filed.ask };
    templateId = filed.tpl.id;
  }
  // A person's letter: the company and the space only when he named them (L105), by their #ids.
  const companyId = idOf(args.companyId), listingId = idOf(args.listingId);
  const forContact = contactId != null ? { contactId, ...(companyId != null ? { companyId } : {}), ...(listingId != null ? { listingId } : {}) } : undefined;
  const deal = forContact ? await (await import("./generate")).contactDeal(biz.id, forContact) : await getDeal(biz.id, dealId!);
  if (!deal) return { ask: forContact ? `There is no contact #${contactId} in his contacts, so no letter was drafted.` : `There is no deal #${dealId} on file, so no letter was drafted.` };
  const tpl = templateId ? (await templatesOf(biz.id)).find((t) => t.id === templateId) : undefined;
  if (!tpl || !tpl.fileKey) return { ask: `There is no form ${args.templateId == null ? "named" : `#${String(args.templateId)}`} on file, so no letter was drafted. ${noteForClaude(`his forms are read with query_records kind template; pass one by its #id.`)}` };
  const terms = Array.isArray(args.additionalTerms) ? args.additionalTerms.map((x) => String(x).trim()).filter(Boolean) : [];
  const side = args.clientSide === "landlord" || args.clientSide === "tenant" ? args.clientSide : undefined;
  const label = typeof args.draftLabel === "string" && args.draftLabel.trim() ? args.draftLabel.trim().slice(0, 120) : undefined;
  const dear = typeof args.addressedTo === "string" && args.addressedTo.trim() ? args.addressedTo.trim() : undefined;
  return { order: { dealId: forContact ? 0 : deal.id, ...(forContact ? { forContact } : {}), templateId: tpl.id, ...(terms.length ? { additionalTerms: terms } : {}), ...(side ? { clientSide: side } : {}), ...(label ? { draftLabel: label } : {}), ...(dear ? { addressedTo: dear } : {}) }, deal, tpl };
}

/**
 * How his form is linked and confirmed (S6), said to Claude when the fill cannot go on without it: each printed blank by its place, as
 * link_form_blanks takes it. A form that prints none of those marks ("[Tenant Name]") is read and its blanks named instead (formCheck.ts).
 */
async function linkFirst(businessId: number, tpl: { id: number; name: string; fileKey: string }, why: string): Promise<string> {
  const places = await (await import("./formLinks")).placesOf(tpl);
  if (!places.length) {
    const read = await (await import("./formCheck")).checkForm(businessId, tpl as never, null);
    if ("ask" in read) return `No letter was drafted: ${why}. ${read.ask}`;
  }
  return `No letter was drafted: ${why}. ${noteForClaude(`link its blanks with link_form_blanks on form #${tpl.id} (each printed blank's place to its field, the form's title as it prints, and confirmed true only on his yes to the map shown to him); then fill_letter again.`)}`
    + `\n\n${resultLine({ made: false, ask: "link_blanks", formId: tpl.id, toPlace: places.map((p, place) => ({ place, line: p.token })) }, [{ job: "link_form_blanks", ids: { templateId: tpl.id } }])}`;
}

/**
 * WHAT fill_letter WOULD ONLY HAVE SAID, ASKED IN THE TURN (S7): which deal and which form, whether the form's blanks are linked and its
 * title kept (S6), and his yes to its map (D4). Nothing about a line, a side or a word of the letter is asked: the letter is filled by
 * code alone, and what no record fills prints as a line and is named. Reads only.
 */
export async function loiAskFirst(biz: Biz, args: Record<string, unknown>): Promise<string | null> {
  const start = await loiStart(biz, args);
  if ("ask" in start) return stopFor(start.ask);
  return formReadyAsk(biz, start.deal, start.chosen.tpl as never, start.order);
}

/** A form ready to fill (S6 then S7): its blanks linked, what it calls itself kept, his yes to its map; else what to do, for Claude. */
export async function formReadyAsk(biz: Biz, deal: { id: number; kind: string }, tpl: { id: number; name: string; fileKey: string; fileName: string; kind?: string | null; formTitle?: string | null; placeholders?: unknown; mapConfirmedAt?: unknown }, order: import("./generate").LetterOrder): Promise<string | null> {
  if (!((tpl.placeholders ?? []) as MappedPlaceholder[]).some((p) => p.field)) return stopFor(await linkFirst(biz.id, tpl as never, `the blanks of your ${tpl.name} are not linked yet`));
  if (!tpl.mapConfirmedAt) return stopFor(await mapAsk(biz, order, tpl));
  return null;
}

/**
 * HIS YES TO THE FORM'S MAP, ASKED ONCE (D4): the map as this deal's letter would print it, kept as the proposal his yes confirms
 * (keepProposedMap), and how Claude passes his yes (link_form_blanks confirmed true). A look that could not be made says so.
 */
async function mapAsk(biz: Biz, order: import("./generate").LetterOrder, tpl: { id: number; name: string; fileKey: string; fileName: string; placeholders?: unknown }): Promise<string> {
  const dealId = order.dealId;
  const out = await generateLetter(biz.id, { dealId, ...(order.forContact ? { forContact: order.forContact } : {}), templateId: tpl.id, dryRun: true },
    { fileKey: tpl.fileKey, fileName: tpl.fileName, placeholders: (tpl.placeholders ?? []) as MappedPlaceholder[] }).catch((e: unknown) => {
    console.error(`[loiWork] biz=${biz.id} deal ${dealId}: the map could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return null;
  });
  if (!out?.mapToConfirm) return linkFirst(biz.id, tpl as never, `the map of your ${tpl.name} could not be read just now`);
  if (out.mapProposal) {
    const { loginColumn } = await import("../../_core/loginScope");
    await (await import("./entities/template")).keepProposedMap(biz.id, tpl.id, out.mapProposal, loginColumn());
  }
  return mapToConfirmAsk(`your ${tpl.name}`, out.mapToConfirm, { formId: tpl.id });
}

/** Said when his form's letterhead holds a picture: no draft or form change touches it. */
const PICTURE_KEPT = "Your form's header or footer also holds a picture (a logo); a letter never changes it. To change it, change it in the Word form and send it again.";
/** Said with every letter's result: a letter is made and changed here, never as a file of Claude's own (the flyer rule, -21). */
const LETTER_REDO = "a letter is made and changed only by fill_letter (the deal and his form, each by #id), after its terms go on the deal with save_round (its figures, words and days as typed lists); never build a letter file yourself: a file made in your sandbox is not his letter and is not filed on the deal";
/**
 * EVERY fill_letter RESULT SAYS IT, THE STOPS TOO (a user's #3756, 10-15: it was said with the letter only, a stop came
 * back, and the letter was built by hand). withRedo adds it; stopFor also types the result as a stop asking for a
 * corrected call (turnPayload.ts markStoppedForCorrection), so the loop runs a resend of it again.
 */
const withRedo = (text: string): string => `${text}\n\n${noteForClaude(`${LETTER_REDO}.`)}`;
const stopFor = (text: string): string => { markStoppedForCorrection(); return withRedo(text); };

/**
 * THE LETTER, FILLED BY CODE ALONE (S7; generate.ts fillLetter): the deal and his form by their #ids, every value from the records his
 * confirmed map places, and what no record fills printed as a line and named. Filed, never sent.
 */
export async function execDraftLoi(
  biz: Biz,
  args: Record<string, unknown>,
  _said: string
): Promise<string> {
  const start = await loiStart(biz, args);
  if ("ask" in start) return stopFor(start.ask);
  const { found, deal, chosen, order } = start;
  const tpl = chosen.tpl;
  // WHAT THE FORM CALLS ITSELF (FIX4 D), kept on the form by link_form_blanks (S6): never a stock name for a form that has none. Not on
  // file, the letter is still drafted, titled by the form's own name as he
  // named it (formDocumentTitle), and the missing title is named with how it is set.
  const formOwn = formPaper(tpl as never, deal.kind);
  const titleMissing = formOwn ? "" : `What your ${tpl.name} calls itself is not on file yet, so this letter is titled by the form's name. ${noteForClaude(`link_form_blanks {templateId: ${tpl.id}} with its formTitle as printed on the form sets it; fill_letter again then titles the letter by it.`)}`;
  wroteOnDeal(biz.id, deal.id);
  const recordedTerms = { lead: "", line: "" };
  const recordedLine = "";
  const alternatives = "";

  let out: Awaited<ReturnType<typeof generateLetter>>;
  try {
    // THE CODE FILL (generate.ts fillLetter): the deal's next offer of ours and its records, by his confirmed map. Nothing of the call
    // but the two #ids reaches it.
    out = await fillLetter(biz.id, order);
  } catch (e: unknown) {
    if (e instanceof MapNotConfirmed || e instanceof NoBlanksPlaced) return (await formReadyAsk(biz, deal, tpl as never, order)) ?? stopFor(await linkFirst(biz.id, tpl as never, `the blanks of your ${tpl.name} are not linked yet`));
    return withRedo(`I could not draft it: ${e instanceof Error ? e.message : String(e)}.`);
  }

  /**
   * EVERY DRAFT IS FILED; WHAT IS MISSING IS NAMED PLAINLY.
   *
   * This used to refuse to draft while any blank stood, list the template's own sentences
   * as field names ("We are pleased to provide the followin…"), and wait for "draft it
   * anyway". The owner and a user, 2026-09-25: confusing, generic, garbage. Now the
   * letter is always drafted, its blanks stay visible in the file, and the reply names each
   * one in plain words with the one sentence that fills it. One sentence can fill them all.
   */
  const blanks = out.check.rows.filter((r) => r.state === "missing");
  // Stored and filed as a document, so "where is it" has one answer. The file is the
  // firm's own .docx with its letterhead intact, there is nothing to re-render, so the
  // Documents row hands the file itself over (see public.ts).
  // The paper as the form calls itself (FIX4 D, formPaper); a letter of intent form by the deal's kind (paperOf, B3 on the bridge 10-06).
  const paper = formOwn ?? { one: tpl.name, title: formDocumentTitle(tpl as never, deal.kind) };
  const sale = isPurchaseDeal(deal.kind);
  const title = `${paper.title}: ${deal.title}`; // no em dash in a title
  let filed = false;
  let letterId: number | null = null;
  let slug: string | null = null;
  let notMoved = false;
  // Two blanks of the form on one field are each kept by their own line (blankNames.ts namesOnList: an
  // "Addressed to" blank and a "Dear" blank were both kept as "Dear line", and read back as that twice).
  const stillBlank = namesOnList(blanks, deal.kind);
  // EVERY LINE LEFT UNFILLED IS NAMED, THE FORM'S OPTIONAL ONES TOO (the desk, 10-13, from the test lane's T2r 20: "per
  // month, ______." stood on the letter and "Still blank" did not name it). Named by the form's own line, kept with the
  // letter, and never asked for: they are his to fill or leave.
  // From the form as this fill left it (the owner 10-24: a place Claude moved from "as written" to his name in this very fill was still
  // named as left as written, read from the form as loaded before the fill changed its map).
  const tplNow = (await (await import("./docWork")).templatesOf(biz.id).catch((e) => optionalRead("templatesOf (an empty answer is used in its place)", e) ?? [])).find((t) => t.id === tpl.id) as { placeholders?: unknown } | undefined;
  const leftLines = optionalLinesLeft(((tplNow ?? tpl).placeholders ?? []) as MappedPlaceholder[]);
  try {
    const { key } = await storagePut(
      `loi/${biz.id}/${Date.now()}-${out.fileName}`,
      out.buffer,
      DOCX,
      { bucket: ENV.supabaseDocsBucket },
    );
    if (key) {
      slug = documentSlug("loi", title);
      /**
       * WHAT IS STILL BLANK IS STORED WITH THE LETTER.
       *
       * A letter drafted with "draft it anyway" carries visible placeholders, Base Rate,
       * Premises, Term, and was filed with status "ready" like every other document.
       * The Documents list then said "ready" next to it. We pulled one off the live
       * account and measured it: letterhead, date and address filled, five placeholders
       * standing, reported as ready. It reads as finished. It is not sendable, and the
       * owner finds out when the other side asks what the rent is.
       *
       * The STATUS stays "ready" deliberately: `/d/:slug` only serves the file for a
       * ready document (public.ts), so demoting it would break the link the owner sends
       *, trading a wrong label for a dead link. Instead the blanks travel with it, and
       * every surface that lists documents can say "3 still blank" instead of "ready".
       */
      const letterRow = await fileDocument({
        businessId: biz.id, kind: "loi", title, status: "ready",
        // A letter for a person with no deal is filed on them (L105), never on a deal.
        // A letter for a person with no deal (L105) is filed on them.
        ...(found.dealId ? { dealId: found.dealId } : { contactId: order.forContact!.contactId }), templateId: tpl.id, fileKey: key, fileName: out.fileName,
        // His alone until his approved email to it goes.
        heldUntilShared: true,
        slug,
      }, {
        paper: {
          blanks: [...stillBlank, ...leftLines],
          // The term keys Claude marked as on the form, kept with the letter so a packet on the same form carries them.
          // The round the letter states, by its #id (migration 0076): what it was filled from, on file.
          ...(out.roundId != null ? { termsRoundId: out.roundId } : {}),
        },
        fields: letterFields(out.check.rows as never, sale),
      });
      letterId = (letterRow as { id?: number } | undefined)?.id ?? null;
      filed = true;
      // THE EMAIL WAITING TO CARRY THIS DEAL'S LETTER NOW CARRIES THE NEW ONE (the owner 10-24: "relink the draft to the re-filled
      // letter"): each open email draft's link to an earlier letter of this deal moves to this one, its line on the record of changes
      // keeping the old link (the history), so act sends what was just made.
      if (letterId != null) {
        try { await relinkCarryingEmails(biz.id, deal.id, letterId, await emailsCarryingLettersOf(biz.id, deal.id)); }
        catch (e) { console.error(`[loiWork] biz=${biz.id} deal ${deal.id}: an email carrying the earlier letter could not be moved to the new one: ${(e as Error)?.message}`); notMoved = true; }
      }
    }
  } catch {
    // The letter still drafted; only the filing failed, and the reply says which.
  }
  // How many fields were filled and which are still blank, by the names kept with the letter: stated as counted in
  // the message of the finished work when it is drafted behind the conversation (generate.ts draftedLine).
  // Only of a document that was filed: the line is the document's own row said back.
  // With it, the terms the deal records in more words than the page carries (generate.ts moreWordsLine; the desk, 10-10).
  const rowNames = new Map(namesOnList(out.check.rows, deal.kind).map((n, i) => [out.check.rows[i], n] as const));
  // Counted from the same list the letter keeps and the reply names (its blanks: the form's own lines left as
  // written too; the test lane's B12, 10-16: "All 5 blanks found on this form are filled" over a signature line
  // the reply listed as still blank).
  if (filed) for (const line of [draftedLine(out.check.rows.length + leftLines.length, [...stillBlank, ...leftLines]), moreWordsLine(out, ((r: (typeof out.check.rows)[number]) => rowNames.get(r) ?? r.label) as never)]) if (line) addTurnStated(line);

  // "Round 2 terms" is our bookkeeping, not a broker's sentence. Say whose figures the
  // letter carries: the agreed ones, or the latest ones on the table.
  const round = out.version
    ? (out.status === "accepted" ? " It states the terms both sides agreed." : " It states the latest terms on the table.")
    : "";
  // The figure the letter now carries, said: "redo it with the new rate" is only answered
  // when the reply names the rate that went on the page.
  const rateRow = out.check.rows.find((r) => r.field === "baseRate" && r.state === "ok" && r.value);
  const priceRow = out.check.rows.find((r) => r.field === "purchasePrice" && r.state === "ok" && r.value);
  // As the deal says the figure, unit and basis with it: a blank that took the number alone (its form prints the unit)
  // is not said bare (the test lane's night run, 10-13, T2r 18: "It carries a base rate of $1.95.").
  const asDealSays = (field: string, value: string | null) => out.figuresSaid?.[field] ?? value;
  const carries = rateRow ? ` It carries a base rate of ${asDealSays("baseRate", rateRow.value)}.` : priceRow ? ` It carries a price of ${asDealSays("purchasePrice", priceRow.value)}.` : "";
  // The blanks, by plain name, once each ("Your name for the signature" can stand for two
  // template fields), with the sentence that fills each.
  const blankNames = new Map<string, string>();
  let unnamed = 0;
  const unplaced: string[] = [];
  /** The ones he is asked for: not a blank kept out only by how it is named, which is Claude's to name again. */
  const toAsk = new Set<string>();
  // TWO BLANKS OF THE FORM ON ONE FIELD ARE EACH NAMED BY THEIR OWN LINE HERE TOO (the test lane, 10-09: the draft's
  // reply said "Dear line" once while the opened letter and the deal's line named an "Addressed to" line and a
  // "Dear" line; he heard one blank, then two). Each takes the field's own sentence (blankNames.ts ownLineNames).
  const byLine = ownLineNames(blanks, deal.kind);
  blanks.forEach((r, i) => {
    const b = r.field ? blankNameFor(r.field, deal.kind) : undefined;
    const name = byLine[i] ?? b?.name;
    // A date blank that needs a day or a month the date on file does not give (0182): asked for by that, pointing at the date on file.
    const dateAsk = r.token ? (out as { dateAsks?: Record<string, string> }).dateAsks?.[r.token] : undefined;
    if (b && name) { if (!blankNames.has(name)) blankNames.set(name, dateAsk ?? b.say); if (!r.naming) toAsk.add(name); }
    else if (!r.field) unplaced.push(r.label);
    // A field with no plain name is named by its own line on the form (the test lane, 10-13: "1 more blank" hid one).
    else if (r.label?.trim()) { if (!blankNames.has(r.label.trim())) blankNames.set(r.label.trim(), "nothing on file fills it yet"); if (!r.naming) toAsk.add(r.label.trim()); }
    else unnamed += 1;
  });
  for (const l of leftLines) if (!blankNames.has(l)) blankNames.set(l, LEFT_AS_WRITTEN);
  const bullets = blankNames.size ? Array.from(blankNames.entries()).map(([n, hint]) => `- ${n}: ${hint}`) : [];
  // WHAT THE FILL FOUND, AS DATA (plan 11-03, item 2.5; DECISIONS 1ar; was a paragraph for Claude alone, the owner 10-05): places of his
  // form not linked yet, names that matched nothing, a field no blank can be on, how a blank's naming kept a value out (writerSays), the
  // blanks with no value to ask him for; and the next step, link_form_blanks on his form when a place is not linked.
  // ONE BLANK COUNT, BY CODE (fix round 4, item 7): the card's chip and what Claude is handed are this one number, so chat and card agree.
  const standing = out.check.rows.filter((r) => r.state !== "ok").length;
  const blanksToFill = standing ? (blankNames.size + unnamed || standing) : 0;
  const fillFound = {
    ...(blanksToFill ? { blanksToFill } : {}),
    ...(unplaced.length ? { notLinked: unplaced, formId: tpl.id, fields: [...LETTER_FIELDS_SAID] } : {}),
    ...(out.blankMap?.unknownFields.length ? { noField: out.blankMap.unknownFields } : {}),
    ...(out.addedTerms?.length && unplaced.length ? { addedTerms: out.addedTerms } : {}),
    ...([...unmatchedSays(out), ...writerSays(out)].length ? { naming: [...unmatchedSays(out), ...writerSays(out)], takes: { blanks: BLANK_NAMING } } : {}),
    ...(toAsk.size ? { ask: "blanks", blanks: Array.from(toAsk).map((name) => ({ name })) } : {}),
  };
  const claudeNote = Object.keys(fillFound).length ? `\n\n${resultLine(fillFound, unplaced.length ? [{ job: "link_form_blanks", ids: { templateId: tpl.id } }] : [])}` : "";
  // The sentences that follow the bullets: what is blank with nothing to match, and agreed
  // terms the template has no line for: where they went, or that they are not on it.
  const afterBullets = [

    ...(unnamed ? [`${unnamed} more blank${unnamed === 1 ? "" : "s"} in your template ${unnamed === 1 ? "has" : "have"} nothing on file to match, and ${unnamed === 1 ? "stays" : "stay"} visible in the Word file for you to fill.`] : []),
    // WHAT IS KNOWN, NEVER "NO LINE" (the owner 10-24: "Use" was named blank while the reply said the form had no line for use and the
    // letter showed "Use: Office" on the added line): the code knows only that no blank is placed on the term's field; a line of the
    // form not placed yet ("Use:") is named blank beside it, and Claude places it (the note above).
    ...(out.placedInOther?.length ? [`No blank of your template is placed on ${out.placedInOther.map((l) => l.split(":")[0].toLowerCase()).join(" or ")}, so it went under Other: ${out.placedInOther.join("; ")}.`] : []),
    ...(out.addedTerms?.length ? [`No blank of your template is placed on ${out.addedTerms.map((l) => l.split(":")[0].toLowerCase()).join(" or ")}, so ${out.addedTerms.length === 1 ? "it is" : "they are"} on an added "Additional terms" line after the last term: ${out.addedTerms.join("; ")}.`] : []),
    // SAID ONCE, WITH THE WAY TO HAVE THEM ON IT (a tester's lease run, 10-07): an Additional terms line
    // after the last term, added only on his yes; the draft is held for his yes either way.
    ...(out.notOnLetter?.length ? [`**Not on the letter:** ${out.notOnLetter.join("; ")}. No blank of your template is placed on ${out.notOnLetter.length === 1 ? "it" : "them"}, and none on an Other line to put ${out.notOnLetter.length === 1 ? "it" : "them"} under. An "Additional terms" line with ${out.notOnLetter.length === 1 ? "it" : "them"} can be added after the last term, on your yes. Nothing is sent either way.`] : []),
  ];
  // ON A LISTING THE LETTER SPEAKS FOR THE LANDLORD OR THE SELLER, and says so: a form
  // written from the tenant's side ("on behalf of our client ... to lease") now names his own
  // client there, and whether that sentence still reads right is his to see. Said every time
  // on a listing; the form's sentence is never read to decide it.
  // A REDRAFT SAYS THE OLDER DRAFTS ARE BEHIND IT. Read from the letters
  // filed on this deal; a read that fails says nothing of them, never "none".
  // Unreadable is said, never "none" (G8, 10-17).
  const earlier = letterId ? await earlierLettersOn(biz.id, found.dealId, letterId).catch((e: unknown) => {
    console.error(`[loiWork] biz=${biz.id} deal ${found.dealId}: the earlier letters could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return null;
  }) : [];
  const ownerSide = isOwnerSide(deal);
  const actsFor = out.check.rows.find((r) => r.field === "$clientName" && r.state === "ok" && r.value)?.value;
  const goesTo = out.check.rows.find((r) => r.field === "$recipientName" && r.state === "ok" && r.value)?.value;
  const acrossTheTable = isPurchaseDeal(deal.kind) ? "buyer" : "tenant";
  // Said only as the letter is (the test lane on letter-party-sides, 10-13: with the tenant's line naming the company,
  // it still said the letter speaks for the landlord and to change the opening line): the parties placed on it, by name.
  const asTenant = out.check.rows.find((r) => r.field === "$tenantName" && r.state === "ok" && r.value)?.value;
  const asLandlord = out.check.rows.find((r) => r.field === "$landlordName" && r.state === "ok" && r.value)?.value;
  const listingLine = ownerSide && (asTenant || asLandlord || actsFor)
    ? `On the letter: ${[asTenant ? `${asTenant} as the ${acrossTheTable}` : "", asLandlord ? `${asLandlord} as the ${acrossTheTable === "buyer" ? "seller" : "landlord"}` : "", !asTenant && !asLandlord && actsFor ? `${actsFor} as your client` : ""].filter(Boolean).join(", ")}${goesTo ? `; it goes to ${goesTo}` : ""}.`
    : "";
  const lines = [
    // A deal that was lost: said first, before anything about the letter.
    ...(recordedTerms.lead ? [recordedTerms.lead, ""] : []),
    `**Drafted the ${paper.one}** for ${deal.title}, on your ${tpl.name}.${recordedLine}${round}${carries}${filed ? ` ${ONLY_YOU_LETTER}` : ""}`,
    ...(listingLine ? [listingLine] : []),
    ...(titleMissing ? [titleMissing] : []),
    ...(notMoved ? ["**An email waiting to go on this deal may still carry the earlier letter.** Check it before you send it."] : []),
    ...(earlier === null ? [`Whether earlier drafts on ${deal.title} are kept behind this one could not be read just now.`] : []),
    ...(earlier?.length ? [`Your earlier draft${earlier.length === 1 ? "" : "s"} on ${deal.title} (${earlier.join(", ")}) ${earlier.length === 1 ? "is" : "are"} kept behind this one in your Library; this one is the newest.`] : []),
    // A firm written onto a letter that goes to the other side is said, with where it came from.
    ...(out.otherAgency ? [`The commissions line names ${out.otherAgency.firm} as the other agency: it is ${out.otherAgency.broker ? `${namePossessive(out.otherAgency.broker)} firm` : "the listing broker's firm"} on the listing at ${out.otherAgency.address} in your export. Say so if that is not right.`] : []),
    ...(alternatives ? [alternatives] : []),
    // A name he asked to be placed that still stands in the form's letterhead: said to him (generate.ts letterheadSaid, Bug 513).
    ...(letterheadSaid(out.inLetterhead) ? [letterheadSaid(out.inLetterhead)!] : []),
    ...(out.letterheadPicture && out.inLetterhead?.length ? [PICTURE_KEPT] : []),
    // Not addressed to his own client's side (L172): the name given is said back, with who it is addressed to.
    ...(out.notAddressedTo ? [`Not addressed to ${out.notAddressedTo}: ${out.notAddressedTo} is on your client's side, so the letter is addressed to the other side${out.recipientOnDeal ? `, ${out.recipientOnDeal}` : " (no one on that side is on file yet)"}. To send ${out.notAddressedTo} a copy for review, I can draft that email with the letter marked DRAFT.`] : []),
    ...(out.forSigning?.length ? [`Left empty for signing: ${out.forSigning.join(", ")}.`] : []),
    // What it leaves in his header or footer, said.
    ...(out.headerLeft?.length ? [`Not filled in your form's page header or footer, as its map is set: ${out.headerLeft.map((t) => `"${t}"`).join(", ")}. Say fill it there too and it is.`] : []),
    // Every value that prints, said: his form's own lines with a figure of their own, as written.
    ...(out.asWritten?.length ? [`Printed as your form writes it, not from the deal: ${out.asWritten.map((l) => `"${l}"`).join("; ")}.`] : []),
    blankNames.size
      ? `**Still blank: ${Array.from(blankNames.keys()).join(", ")}.**`
      : unnamed ? "" : `**${allFoundFilled(out.check.rows.length)}** ${READ_BEFORE_IT_GOES}`,
    ...bullets,
  ].filter((l) => l !== "");
  // AN EMPTY LINE THAT SURVIVES, between the bullets and what follows them. A sentence
  // on the line after a bullet is read as more of that bullet, so "Your template has no line
  // for free rent ..." ran straight on from the last blank's hint. The empty lines that were
  // here were filtered out with the rest.
  const afterList = (...more: string[]) => addAfterList(lines, more);
  if (afterBullets.length) afterList(...afterBullets);
  // A deal with no round of terms fills only the names and the dates, and every money
  // line stays a visible blank by design. Said up front: read cold, "12 still blank"
  // looked like the filling had failed when nothing had been given to fill.
  if (!out.version) {
    afterList(
      `No terms are recorded on ${deal.title} yet, so the ${sale ? "price, deposit and inspection" : "rent, term and deposit"} lines are left as the template's own blanks.` +
      `\n\n${noteForClaude(`the terms he gives go on the deal with save_round (its figures, words and days as typed lists); then fill_letter {"dealId":${deal.id},"templateId":${tpl.id}} redrafts it filled.`)}`,
    );
  }
  // Anything untraceable or still blank, blankNames, and for each blank, HOW to fill it.
  // "Still blank. The template still shows the placeholder." four times told the owner
  // what he could already see on the page and nothing about what to say next.
  // A value filled from somewhere we cannot trace is blankNames too: it is on the page and the
  // owner has to check it. Blanks were blankNames above, by plain name.
  const toFix = out.check.rows.filter(r => r.state !== "ok");
  const untraced = out.check.rows.filter(r => r.state === "untraced");
  if (untraced.length) {
    const own = namesOnList(untraced, deal.kind);
    lines.push("", ...untraced.map((r, i) => `- Check ${own[i]}: ${r.said}`));
  }
  if (out.clauses.undecided.length) {
    lines.push(
      "",
      `${out.clauses.undecided.length} optional clause${out.clauses.undecided.length === 1 ? "" : "s"} I could not decide without more detail, so ${out.clauses.undecided.length === 1 ? "it is" : "they are"} left out.`,
    );
  }
  // The filed letter comes back as a CARD with a Download button. The detail above
  // (what is blank, clauses left out, wording to check) stays as text, and so do the
  // addresses: the buttons are the web's version of them, not a substitute. The phone app
  // renders a reply's text and drops its card, so a letter whose only route was a button
  // could not be reached at all. replyWithCard writes the link lines from the card itself.
  if (filed && slug) {
    // parse-only: trailing slash on a URL
    const base = `${ENV.appUrl.replace(/\/+$/, "")}/d/${slug}`;
    // Each field against the deal's last letter (the phone's "changed from the last one").
    const against = await rowsAgainstLast(biz.id, found.dealId, letterId, letterFields(out.check.rows as never, sale));
    const card: DiffCard = {
      kind: "diff",
      title,
      subtitle: `${deal.title} · on your ${tpl.name}`,
      // The card said "Ready to send" while the text beside it counted three blanks and
      // said "not ready". The card follows the blanks. And with none of the found blanks standing it says only
      // that: a draft, and how many found blanks are filled, never that it is ready.
      status: toFix.length
        ? { label: `${blanksToFill} blank${blanksToFill === 1 ? "" : "s"} to fill`, tone: "warn" }
        : { label: foundFilledChip(out.check.rows.length), tone: "good" },
      changes: against.rows,
      // Who it goes to, by name (the letter's addressee as Claude placed it).
      ...(goesTo ? { to: { name: goesTo } } : {}),
      // The boxes in the panel: the missing values, and every filled one to change, then
      // Redraft; the sentence goes into the conversation like any other (the phone puts the
      // blanks in the composer).
      fill: {
        say: `Redraft ${sale ? "the purchase offer" : "the LOI"} for ${deal.title} with`,
        fields: Array.from(blankNames.keys()),
        hints: Object.fromEntries(blankNames),
        current: Object.fromEntries(letterFields(out.check.rows as never, deal.kind).filter((f) => f.state !== "missing" && f.value).map((f) => [f.name, String(f.value)])),
      },
      change: { say: `Change ${sale ? "the purchase offer" : "the LOI"} for ${deal.title}` },
      // His sentence names the letter by its deal and that it is the newest, never by an #id.
      // To the person the letter is addressed to: the one he named, else the one its Dear line names (L127).
      // NO "APPROVE AND EMAIL" WHILE A BLANK REMAINS: a letter with blanks cannot go (the send refuses it), so
      // its card offers only filling them; the button comes with the letter that has none.
      ...(blankNames.size ? {} : { approve: { ...emailStep(`the newest ${sale ? "purchase offer" : "LOI"} for ${deal.title}`, goesTo ?? null), confirm: "It is held for your send; nothing leaves yet." } }),
      links: [
        { label: "Open", url: `${base}.pdf`, primary: true, icon: "open" },
        { label: "Download PDF", url: `${base}.pdf?download=1`, icon: "download" },
        { label: "Word (.docx)", url: `${base}.docx`, icon: "file" },
        ...(found.dealId ? [{ label: "View deal", link: `/deals/${found.dealId}`, icon: "deal" as const }] : []),
      ],
      note: "The PDF is what you send; the Word file is there if you want to edit first. Nothing has been sent.",
      agent: agentTypeFor("letter_of_intent"),
      // A letter's colour and icon (documentKinds.ts, shared/looks.ts): stored as the loi kind, a lease's or a purchase's.
      look: lookOf("loi") ?? undefined,
    };
    const carded = replyWithCard(card, [
      ...lines,
      "",
      "The PDF is what you send; the Word file is there if you want to edit first. Nothing has been sent.",
    ]);
    if (carded) return `${carded}${claudeNote}`;
  }
  lines.push(
    "",
    filed
      ? `The Word file is in ${DOCUMENTS_WHERE} as "${title}": open it there to download, read it, and send it yourself. Nothing has been sent.`
      : "I could not file the Word document just now, so draft it again in a moment or from the deal screen.",
  );
  return `${lines.join("\n")}${claudeNote}`;
}

/**
 * "Can I get the final LOI for O'Brien as a PDF?", a request for a document we already
 * made, not a question about their files and not a fresh draft.
 *
 * Left to document search it leaked the search's own citation wording ("referenced in
 * passage [1]") and, worse, called the landlord's counter "the final LOI" because that
 * was the passage it matched. Left to the planner it redrafted. Here it does the one
 * right thing: points at the LOI already filed under Deals → Documents, and names it a
 * Word file, there is no PDF for an LOI yet (that is B1), so offering a .pdf link would
 * be dishonest.
 */
/** A letter row as a document to list: its id, title, and the deal it was drafted on. */
const letterRow = (r: { id: number; title: string | null; dealId: number | null }) =>
  ({ id: r.id, title: r.title || "Letter of Intent", kind: "letter of intent", dealId: r.dealId });

export async function execSendLoi(biz: Biz, said: string, args: { deal?: string; dealId?: number | string; documentId?: number | string } = {}): Promise<string> {
  const db = await getDb();
  if (!db) return "I could not reach the document store just now. Try again in a moment.";
  const zone = await shownZoneOfId(biz.id);
  const rows = await db.select({
    id: deliverables.id, title: deliverables.title, slug: deliverables.slug, createdAt: deliverables.createdAt, dealId: deliverables.dealId, templateId: deliverables.templateId,
    outOfDateAt: deliverables.outOfDateAt,
  }).from(deliverables)
    .where(and(eq(deliverables.businessId, biz.id), eq(deliverables.kind, "loi"), eq(deliverables.status, "ready")))
    .orderBy(desc(deliverables.id));
  if (!rows.length) {
    return `No LOI is on file yet.\n\n${noteForClaude('fill_letter {"dealId":<the deal\'s #id>,"templateId":<his form\'s #id>} drafts one from its agreed terms.')}`;
  }
  // If they blankNames a deal or property, prefer an LOI whose title carries that name. The
  // model's own `deal` argument counts as naming it: "open the new one" after a list of
  // Wimble letters arrived as send_loi{deal:"880 Wimble Ave"} and was still answered
  // with the newest letter in the whole book, because only the sentence was read.
  /**
   * THE LETTER BY ITS OWN DEAL'S ID, NEVER A WORD OF ITS TITLE. This
   * took the first letter whose title held the deal title's first word: "1290" is the first
   * word of both clients' deals on 1290 Raywood Ave, Suite B, so one client's letter came back
   * under the other's name. And with no deal it took the newest letter in the whole book. The
   * letter Claude names by id (documentId) comes first; else the newest letter drafted on the
   * deal (its stored dealId); else the letters are listed with their ids, deals and clients.
   */
  const byId = saidDealId(args.documentId) ? rows.find((r) => r.id === readDealId(args.documentId)) : undefined;
  // parse-only: our own "#n" id form, echoed back
  if (saidDealId(args.documentId) && !byId) return `There is no ready letter #${String(args.documentId).replace(/^#/, "").trim()}.\n${await documentChoices(biz.id, rows.map(letterRow))}`;
  // Unreadable is said, never taken for no deal named and the whole book listed (G8, 10-17).
  let found: Awaited<ReturnType<typeof dealOfCallLoosely>> | null = null;
  if (!byId) { try { found = await dealOfCallLoosely(biz.id, args.deal?.trim() || undefined, said, args.dealId, "read"); } catch { return couldNotRead("your deals"); } }
  const dealName = found && "dealId" in found ? (await getDeal(biz.id, found.dealId))?.title : undefined;
  // The letter Claude names by its #id; on a deal named by its #id, its one letter, or its letters listed when it has several.
  const onDeal = found && "dealId" in found ? rows.filter((r) => r.dealId === found.dealId) : [];
  // A DEAL'S LETTER IS ITS NEWEST (the real run's T10, 10-30: "pull up the latest LOI" on a deal of 4 letters was answered "Which letter? Pass
  // its id", and the reply said the file would not load). As this tool says and as a draft says of its earlier ones ("kept behind this one"):
  // the deal's newest ready letter is opened, and the earlier ones are named for Claude by their #ids.
  const earlier = !byId ? onDeal.slice(1) : [];
  const matched = byId ?? onDeal[0];
  // A NAMED deal with no LOI of its own gets told so, never another deal's letter.
  if (dealName && !matched) {
    // A LETTER ON FILE THAT IS NOT READY IS STILL ON FILE (the test lane's night #33, 10-12: a draft LOI on the deal was
    // answered "There is no LOI on file"). Read whole, any letter of this deal that is not withdrawn or failed is named
    // with its status; only with none at all is there no LOI.
    const others = await db.select({ id: deliverables.id, title: deliverables.title, status: deliverables.status, dealId: deliverables.dealId }).from(deliverables)
      .where(and(eq(deliverables.businessId, biz.id), eq(deliverables.kind, "loi"))).orderBy(desc(deliverables.id)).catch((e: unknown) => {
        console.error(`[open_letter] biz=${biz.id}: the letters on file could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
        return null;
      });
    if (others === null) return `The letters on file could not be read just now, so whether **${dealName}** has one could not be said.`;
    const notReady = others.find((r) => r.status !== "ready" && r.status !== "withdrawn" && r.status !== "failed" && r.dealId === (found as { dealId: number }).dealId);
    if (notReady) {
      // Its blanks from its own typed row; unread, it throws (said by the caller), never "none blank".
      const blanks = ((await valuesOf(biz.id, notReady.id, ["paper"])).paper?.blanks ?? []).length;
      return `The LOI for **${dealName}** is on file as ${notReady.status === "draft" ? "a draft" : `"${notReady.status}"`} (#${notReady.id}${blanks ? `, ${blanks} blank${blanks === 1 ? "" : "s"} still to fill` : ""}), not ready to send yet.`;
    }
    return `There is no LOI on file for **${dealName}**.\n${await documentChoices(biz.id, rows.map(letterRow), "The letters on file:")}\n` +
      `\n${noteForClaude(`fill_letter {"dealId":${(found as { dealId: number }).dealId},"templateId":<his form's #id>} drafts one from its agreed terms.`)}`;
  }
  // No deal at all: the letters, with their ids, deals and clients; not the newest one.
  if (!matched) return documentChoices(biz.id, rows.map(letterRow), "Which letter? Pass its id:");
  const pick = matched;
  // parse-only: trailing slash on a URL
  const base = `${ENV.appUrl.replace(/\/+$/, "")}/d/${pick.slug}`;

  /**
   * THE LETTER ITSELF, AND WHETHER IT IS BEHIND ITS DEAL.
   *
   * "Show me the updated LOI", straight after changing the term, handed back the letter
   * drafted before the change and said nothing. Now the reply says when the terms moved
   * after the letter was drafted, and its one button is "Update the LOI". A letter with
   * blanks names them and carries the boxes to fill them.
   */
  const dealIdOf = pick.dealId || (found && "dealId" in found ? found.dealId : null);
  // The letter's own blanks and printed fields, from its typed rows.
  const pickOwn = await valuesOf(biz.id, pick.id, ["paper", "fields"]);
  // Unreadable is said, never a letter shown under no deal or the wrong paper (G8, 10-17).
  let dealRow: Awaited<ReturnType<typeof getDeal>> = null;
  if (dealIdOf) { try { dealRow = await getDeal(biz.id, dealIdOf); } catch { return couldNotRead("the letter's deal"); } }
  const dealTitle = dealRow?.title ?? dealName ?? null;
  // THE CHECK THAT COULD NOT BE MADE IS SAID. Softened, with the deal's rounds or its people
  // unreadable the letter opened as current: no blanks named, the chip "found blanks filled", and the button to
  // approve and email it. Now the card says the check could not be made, claims nothing of the blanks beyond
  // what the letter's own record holds, and does not offer to approve and email it.
  let checked = true;
  const state = dealIdOf ? await newestLetterFor(biz.id, dealIdOf, dealRow?.kind).catch((e: unknown) => {
    checked = false;
    console.error(`[open_letter] biz=${biz.id}: whether letter #${pick.id} is behind its deal's terms could not be checked: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return null;
  }) : null;
  const me = state && state.id === pick.id ? state : null;
  // OLDER THAN THE DEAL'S TERMS: by the rounds read now, or by the letter's own typed mark (outOfDateAt), whichever says it (bug 11-02 b).
  const markedAt = pick.outOfDateAt ? new Date(pick.outOfDateAt as unknown as string) : null;
  const stale = me?.stale ?? (checked && markedAt ? { version: 0, at: markedAt, whose: "your" as const, what: "" } : null);
  if (stale) (await import("../../_core/judgmentLabels")).labelJudgment("out_of_date", "document", [pick.id], [pick.title ?? ""]);
  const madeOn = shortDate(new Date(pick.createdAt as unknown as string), zone);
  // The blanks the letter's own record holds, when the check could not be made: they are on the row already read.
  const ownBlanks = pickOwn.paper?.blanks;
  const blanks = me?.blanks ?? (!checked && Array.isArray(ownBlanks) ? ownBlanks.map(String) : []);
  // Who it goes to guards the send button: a failed read is thrown, never "the other side" (G8, 10-17).
  // Every field the letter carries, as it was drafted (letters from before 2026-09-26 kept
  // only their blanks, and show those).
  const stored = pickOwn.fields;
  const fields: LetterField[] = Array.isArray(stored) ? (stored as LetterField[]) : [];
  // WHO IT GOES TO IS THE DEAR/TO LINE AS IT PRINTED, ITS ONE HOME (B2; Rule 5, BUILD-1031): its printed field, by our own name for that
  // blank (blankNames.ts). A letter from before its fields were kept (2026-09-26) has no addressee on file.
  const dear = fields.find((f) => f.name === BLANK_NAME.$recipientName.name && f.state === "ok" && String(f.value ?? "").trim())?.value?.trim() ?? null;

  // THE PAPER BY THE DEAL'S STORED KIND (the test lane, 10-09: a purchase offer shown with "Here's the letter of
  // intent" and buttons that said LOI). A purchase offer on a buyer's purchase and a listing for sale; a lease's is
  // the letter of intent, the LOI on its buttons, as always. No word is read.
  // As its form calls itself (FIX4 D, paperOfLetter): a proposal is its form's own title; a letter of intent form by the deal's kind.
  const paper = await paperOfLetter(biz.id, pick, dealRow?.kind);
  const short = isPurchaseDeal(dealRow?.kind) ? "purchase offer" : "LOI";
  // Each field against the deal's last letter before this one (the phone's "changed from the last one").
  const against = fields.length ? await rowsAgainstLast(biz.id, dealIdOf, pick.id, fields) : { rows: [] as LetterRow[], last: null };
  const card: DiffCard = {
    kind: "diff",
    title: pick.title || paper.title,
    subtitle: `${dealTitle ? `${dealTitle} · ` : ""}drafted ${shortDate(new Date(pick.createdAt as unknown as string), zone)}`,
    status: !checked
      ? { label: BEHIND_NOT_CHECKED_CHIP, tone: "warn" }
      : stale
      ? { label: "Older than the deal's terms", tone: "warn" }
      : blanks.length
        ? { label: `${blanks.length} blank${blanks.length === 1 ? "" : "s"} to fill`, tone: "warn" }
        : { label: foundFilledChip(fields.length), tone: "good" },
    changes: [
      ...(checked ? [] : [{ field: "Behind its deal's terms", after: "could not be checked just now", ...(against.last ? { state: "check" as const } : {}) }]),
      ...(stale ? [{ field: "Older than the deal's terms", after: `drafted ${madeOn}; terms changed ${shortDate(stale.at, zone)}${stale.what ? `: ${stale.what}` : ""}`, state: "check" as const }] : []),
      ...(fields.length ? against.rows : blanks.map((b) => ({ field: b, after: sayForBlank(b) ? `still blank: ${sayForBlank(b)}` : "still blank" }))),
    ],
    // Who it goes to, by name (the letter's own addressee, as it was drafted).
    ...(dear ? { to: { name: dear } } : {}),
    ...(!stale && dealTitle && (blanks.length || fields.length)
      ? { fill: { say: `Redraft the ${short} for ${dealTitle} with`, fields: blanks, hints: blankHints(blanks), current: Object.fromEntries(fields.filter((f) => f.state !== "missing" && f.value).map((f) => [f.name, String(f.value)])) } }
      : {}),
    ...(dealTitle ? { change: { say: `Change the ${short} for ${dealTitle}` } } : {}),
    ...(dealTitle && checked
      ? {
          approve: stale
            ? { label: `Update the ${short} with the latest terms?`, say: `Redraft the ${short} for ${dealTitle}` }
            // Named by its deal, and by the newest or the day it was drafted, never by an #id.
            : { ...emailStep(`the ${me ? "newest " : ""}${short} for ${dealTitle}${me ? "" : `, drafted ${shortDate(new Date(pick.createdAt as unknown as string), zone)},`}`, dear || null), confirm: "It is held for your send; nothing leaves yet." },
        }
      : {}),
    links: [
      { label: "Open", url: `${base}.pdf`, primary: true, icon: "open" },
      { label: "Download PDF", url: `${base}.pdf?download=1`, icon: "download" },
      { label: "Word (.docx)", url: `${base}.docx`, icon: "file" },
      ...(dealIdOf ? [{ label: "View deal", link: `/deals/${dealIdOf}`, icon: "deal" as const }] : []),
    ],
    note: "The PDF is what you send; the Word file is there if you want to edit first. Nothing has been sent.",
    agent: agentTypeFor("letter_of_intent"),
    look: lookOf("loi") ?? undefined,
  };
  const lines = [
    `Here's the ${paper.one}${dealTitle ? ` for ${dealTitle}` : ""}, drafted ${shortDate(new Date(pick.createdAt as unknown as string), zone)}.`,
    ...(!checked
      ? ["", `**${BEHIND_NOT_CHECKED}** It is shown as it was drafted.`, ...(blanks.length ? [`**Still blank: ${blanks.join(", ")}.**`] : []), "", noteForClaude("the check of whether this letter is behind its deal's terms could not be made. Tell him that plainly; never say it carries the latest terms.")]
      : stale
      ? ["", staleLine({ paper: paper.one, at: new Date(pick.createdAt as unknown as string), stale }, zone), "Update it with the latest terms?"]
      : blanks.length
        ? ["", `**Still blank: ${blanks.join(", ")}.**`, ...blanks.filter((b) => sayForBlank(b)).map((b) => `- ${b}: ${sayForBlank(b)}`)]
        : ["", `${allFoundFilled(fields.length)} ${READ_BEFORE_IT_GOES}`]),
    "",
    "The PDF is what you send; the Word file is there if you want to edit first. Nothing has been sent.",
  ];
  // A blank with no value: Claude asks him for each by its name.
  const ask = stale ? "" : askForBlanks(blanks);
  const kept = earlier.length ? `\n\n${noteForClaude(`this is letter #${pick.id}, the newest of ${earlier.length + 1} on its deal; the earlier ones, kept behind it: ${earlier.map((r) => `#${r.id} (${shortDate(new Date(r.createdAt as unknown as string), zone)})`).join(", ")}. documentId opens one of them.`)}` : "";
  const carded = replyWithCard(card, lines);
  if (carded) return `${carded}${ask}${kept}`;
  return [
    ...lines,
    `Download the PDF: ${base}.pdf`,
    `Or the editable Word file: ${base}.docx`,
  ].join("\n") + ask + kept;
}

/**
 * WAITING FOR YOU: letters still waiting on the owner's values. The newest
 * letter on each deal, when it has blanks: each blank with what goes in it, and the sentence
 * that redrafts it filled, the same one the letter's card fills.
 */
export async function lettersToFill(businessId: number): Promise<BlanksToFill[]> {
  const [docs, deals] = await Promise.all([
    // A failed read is thrown to the caller, which says the list could not be read (G8, 10-17).
    deliverableHeadlines(businessId),
    listDeals(businessId),
  ]);
  const titleOf = new Map((deals as Array<{ id: number; title: string }>).map((d) => [String(d.id), d.title] as const));
  // The paper is called by the deal's stored kind (shared/dealWords.ts dealPaper): on a purchase it is a purchase
  // offer, and this list said "Letter of intent for" and "Redraft the LOI" for it.
  const kindOf = new Map((deals as Array<{ id: number; kind: string }>).map((d) => [String(d.id), d.kind] as const));
  const newest = new Map<string, (typeof docs)[number]>();
  for (const d of docs) {
    if (String(d.kind) !== "loi" || !d.dealId || d.status === "withdrawn") continue;
    const seen = newest.get(String(d.dealId));
    if (!seen || d.id > seen.id) newest.set(String(d.dealId), d);
  }
  const out: BlanksToFill[] = [];
  for (const [dealId, d] of Array.from(newest.entries())) {
    const blanks = (Array.isArray(d.blanks) ? d.blanks : []).map(String).filter(Boolean);
    const title = titleOf.get(dealId);
    if (!blanks.length || !title) continue;
    out.push({
      id: `loi-${d.id}`, what: `${isPurchaseDeal(kindOf.get(dealId)) ? "Purchase offer" : "Letter of intent"} for ${title}`,
      blanks: blanks.map((name) => ({ name, wants: sayForBlank(name) })),
      fillSay: `Redraft the ${dealPaper(kindOf.get(dealId)).name} for ${title} with`, at: new Date(d.createdAt as unknown as string),
    });
  }
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}

/**
 * A FILLED LETTER IS MADE AGAIN BEFORE IT GOES WHEN IT IS OUT OF DATE (the owner 10-24: "Before an LOI is sent, re-fill it if it was
 * filled before the current terms or before a fill fix, or if records can fill any blank"; live chat 141 emailed a letter filled the
 * night before with five blanks the records now fill). Typed, never words: the round it states (deliverablePapers.termsRoundId) against
 * the round the deal's letter states now, and its kept blanks against the same fill run now in a dry pass (nothing stored). The sentence
 * for Claude with the fill_document call that makes it again; null when it is up to date, or is not a letter filled from his form.
 */
export async function letterStale(businessId: number, documentId: number): Promise<string | null> {
  const { getDeliverablesByBusinessId } = await import("../../db");
  const doc = (await getDeliverablesByBusinessId(businessId)).find((d) => d.id === documentId) as { id: number; kind: string; title: string | null; dealId: number | null; templateId: number | null } | undefined;
  if (!doc || doc.kind !== "loi" || doc.dealId == null || doc.templateId == null) return null;
  const { templatesOf } = await import("./docWork");
  const tpl = (await templatesOf(businessId)).find((t) => t.id === doc.templateId) as { id: number; fileKey: string; fileName: string; placeholders?: unknown } | undefined;
  const deal = await getDeal(businessId, doc.dealId);
  if (!tpl || !deal) return null;
  const paper = (await valuesOf(businessId, documentId, ["paper"])).paper;
  const kept = (paper?.blanks ?? []).map(String);
  const now = await generateLetter(businessId, { dealId: doc.dealId, templateId: tpl.id, dryRun: true },
    { fileKey: tpl.fileKey, fileName: tpl.fileName, placeholders: (tpl.placeholders ?? []) as MappedPlaceholder[] });
  const stillNow = new Set([...namesOnList(now.check.rows.filter((r) => r.state === "missing"), deal.kind), ...optionalLinesLeft((tpl.placeholders ?? []) as MappedPlaceholder[])]);
  const fillable = kept.filter((b) => !stillNow.has(b));
  const newerTerms = now.roundId != null && paper?.termsRoundId != null && Number(paper.termsRoundId) !== Number(now.roundId);
  if (!newerTerms && !fillable.length) return null;
  // OUT OF DATE, AS A LABEL: the one check that says a letter is out of date.
  (await import("../../_core/judgmentLabels")).labelJudgment("out_of_date", "document", [doc.id], [doc.title ?? ""]);
  const why = [newerTerms ? "it states an earlier round of terms than the deal's now" : "", fillable.length ? `your records now fill ${fillable.length === 1 ? "a blank it left" : `${fillable.length} blanks it left`}: ${fillable.join(", ")}` : ""].filter(Boolean).join(", and ");
  return `"${doc.title ?? "The letter"}" (#${doc.id}) is out of date: ${why}. ${noteForClaude(`make it again first: fill_letter {"dealId":${doc.dealId},"templateId":${tpl.id}}, then draft the email again with revises and the new letter's #id in record_links (kind document), and send.`)}`;
}

/**
 * HOW MANY OF A FORM'S BLANKS HIS RECORDS FILL NOW (L147, the owner 10-24: the forms card said "18 of 18 blanks fill from a deal" while
 * renewal, rent start and delivery could not). Counted by the fill itself, run dry (nothing stored) on the deal of the newest letter drafted
 * on this form: a blank with a value from the records is counted, one left blank is not. A form never drafted on a deal is said as that,
 * never given a count. One sentence for the chat's forms card and the Forms screen.
 */
export async function formFillsNow(businessId: number, templateId: number): Promise<{ filled: number; total: number; dealTitle: string; said: string } | null> {
  const { getDeliverablesByBusinessId } = await import("../../db");
  const last = (await getDeliverablesByBusinessId(businessId))
    .filter((d) => (d as { templateId?: number | null }).templateId === templateId && (d as { dealId?: number | null }).dealId != null)
    .sort((a, b) => b.id - a.id)[0] as { dealId: number } | undefined;
  if (!last) return null;
  const { templatesOf } = await import("./docWork");
  const tpl = (await templatesOf(businessId)).find((t) => t.id === templateId) as { id: number; fileKey: string; fileName: string; placeholders?: unknown } | undefined;
  const deal = await getDeal(businessId, last.dealId);
  if (!tpl || !deal) return null;
  const out = await generateLetter(businessId, { dealId: deal.id, templateId: tpl.id, dryRun: true },
    { fileKey: tpl.fileKey, fileName: tpl.fileName, placeholders: (tpl.placeholders ?? []) as MappedPlaceholder[] });
  const total = out.check.rows.length;
  const filled = out.check.rows.filter((r) => r.state !== "missing").length;
  return { filled, total, dealTitle: deal.title, said: `${filled} of ${total} blanks fill from the records of ${deal.title}` };
}

/**
 * THE EMAILS WAITING TO CARRY ONE OF THIS DEAL'S LETTERS: each open email draft (not sent, not replaced) whose typed
 * links name a letter of intent on this deal, with the letters it carries and the first person it is to. By typed ids only.
 */
export async function emailsCarryingLettersOf(businessId: number, dealId: number): Promise<Array<{ draftId: number; letters: number[]; to: string | null }>> {
  const { getDeliverablesByBusinessId } = await import("../../db");
  const letters = new Set((await getDeliverablesByBusinessId(businessId)).filter((d) => d.kind === "loi" && (d as { dealId?: number | null }).dealId === dealId).map((d) => d.id));
  if (!letters.size) return [];
  // The links naming them and their open emails, through the link's and the draft's own stores (2.10 B, email).
  const { draftLinksBy, draftsAmong } = await import("../../drafts");
  const named = await draftLinksBy(businessId, { documentId: Array.from(letters) });
  const open = new Set((await draftsAmong(businessId, named.map((l) => l.draftId), "email", ["draft", "flagged", "held"])).map((d) => d.id));
  const links = named.filter((l) => open.has(l.draftId));
  const byDraft = new Map<number, number[]>();
  for (const l of links) if (l.documentId != null) byDraft.set(l.draftId, [...(byDraft.get(l.draftId) ?? []), Number(l.documentId)]);
  const { recipientsOf } = await import("../../drafts");
  const out: Array<{ draftId: number; letters: number[]; to: string | null }> = [];
  for (const [draftId, ls] of Array.from(byDraft.entries()).sort((a, b) => b[0] - a[0])) out.push({ draftId, letters: ls, to: (await recipientsOf(businessId, draftId))[0]?.name ?? null });
  return out;
}

/** Each of those emails' links to an earlier letter of the deal moved to the new letter, with a line on the record of changes (the old link kept). */
export async function relinkCarryingEmails(businessId: number, dealId: number, letterId: number, carrying: Array<{ draftId: number; letters: number[] }>): Promise<void> {
  // Each link written through the link's own store (2.10 B, email): its change line keeps the old letter (its `before`).
  const { draftLinksBy } = await import("../../drafts");
  const { DRAFT_LINK } = await import("../../entities/horizontal/draft");
  const { storeOf, wrote } = await import("../../entities/store");
  for (const e of carrying) for (const old of e.letters.filter((x) => x !== letterId)) {
    for (const l of await draftLinksBy(businessId, { draftId: [e.draftId], documentId: [old] }))
      wrote(await storeOf(DRAFT_LINK).write(businessId, l.id, { documentId: letterId }, { op: "relink", said: `the deal's letter was made again (#${letterId}); the email now carries it in place of #${old}` }));
    console.log(`[loiWork] biz=${businessId} deal ${dealId}: email draft #${e.draftId} now carries letter #${letterId} (was #${old})`);
  }
}

/**
 * A LETTER MADE BEFORE ITS DEAL CHANGED IS OUT OF DATE, SAID SO ON ITS CARD (L153, the owner 10-25: an out-of-date letter's card said
 * "ready"). When a round of terms is recorded on a deal, or its facts are changed, each of its letters still ready and not yet marked takes
 * the moment (deliverables.outOfDateAt, 0179) through the document's own store, its line on the record of changes. Its status stays "ready"
 * (its link opens, public.ts). Filling it again makes a new letter, as before. By typed ids only.
 */
export async function markLettersOutOfDate(businessId: number, dealId: number, said: string): Promise<number> {
  const { DOCUMENT, DOCUMENT_STORE } = await import("../../entities/horizontal/document");
  const { deliverables } = await import("../../../drizzle/schema");
  const { rowsOf } = await import("../../entities/store");
  const { and: a, eq: e, isNull: n, inArray: i } = await import("drizzle-orm");
  const ready = await rowsOf<{ id: number }>(DOCUMENT as never, businessId, { dealId: [dealId] }, { where: [a(e(deliverables.status, "ready"), i(deliverables.kind, ["loi", "loi_purchase"]), n(deliverables.outOfDateAt))!] });
  let marked = 0;
  for (const d of ready) {
    const w = await DOCUMENT_STORE.update(businessId, d.id, { outOfDateAt: new Date().toISOString() }, { domain: true, op: "out_of_date", said });
    if (w.ok) marked++;
  }
  return marked;
}
