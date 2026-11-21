/**
 * A LETTER TO A TENANT ON THE OWNER'S OWN FORM (New features 53 and 52, the part that was not
 * built; plan: Next Phase - Planning Phase/PLAN-new-features-52-53-on-his-own-forms.md).
 *
 * His own Word forms were filled from a DEAL only. A late-rent notice and a lease renewal offer
 * are about a TENANCY. This fills his form from one: the tenant, the premises, what is owed
 * (the record's), the lease's end and rent (the record's), and the days and figures he said in
 * this sentence (pay by, new end, new rent, reply by). The filled file is kept as a document;
 * the tools that call this hold the email it rides on.
 *
 * A WRONG VALUE ON A NOTICE IS WORSE THAN A BLANK. So a blank is filled ONLY when its label is
 * exactly one this file knows ("(Amount Due)", "(New Lease End Date)"). A label it does not
 * know exactly stays a blank, visible on the page and named in the reply, for him to map once
 * in Templates. There is no guessing from a word inside a longer label: "(Landlord Address)"
 * is not the landlord, "(Tenant Since)" is not the tenant, "(Offer Expiration Date)" is not
 * the lease's end. (An independent read on 10-01 found the first build did all three.)
 *
 * WHAT IT NEVER DOES. It works out no figure: the amount due is the tenancy's balance, and a
 * late fee is each lease's term and stays a blank. It sends nothing. While a blank stands, or
 * a day or figure he said found no blank to go in, nothing is held.
 *
 * No model call.
 */
import { rentMonthlyShown } from "./rentWords";
import { addFiledPaperCard } from "./filedPaper";
import { zoneOf } from "./zone";
import { safeZone } from "../../timezone";
import { contactOf, noContactWhy } from "./repairTenant";
import { randomUUID } from "node:crypto";
import { ENV } from "../../_core/env";
import { getCustomersByBusinessId, getDb, insertFeedItem } from "../../db";
import { fileDocument, rewriteDocument, valuesOf, type FieldRow } from "./documentValues";
import { writeTemplate } from "./entities/template";
import { completeTask, onList } from "../../taskStore";
import { contactsNotRead, contactsRead, logContactsNotRead } from "../../contactsRead";
import { and, desc, eq } from "drizzle-orm";
import { inList } from "../../inList";
import { deliverables, documentTemplates, recordChanges, tasks } from "../../../drizzle/schema";
import type { LeaseTerms } from "./leaseTerms";
import { agentTypeFor } from "../../../shared/workOwners";
import { storageGetBytes, storagePut } from "../../storage";
import { blankTokensOf, blanksIn, fillDocx, findClauseBlocks, textOf } from "../../templates/docx";
import { applyBlankMap, blankEntry, mapPlaceholders, OPTIONAL_BLANK, type MappedPlaceholder } from "../../templates/mapping";
import { checkFilled } from "../../templates/verify";
import { absoluteUrl } from "./cardText";
import { documentSlug } from "./docSlug";
import { formText, letterHeldUntilSent, pickTemplate, sharedBySend, templatesOf } from "./docWork";
import { buildValues, formatLetterDate, lineAsFilled, mergePlaceholders, type LetterContext } from "./generate";
import { askForBlanks, placeBlanksFirst } from "./blankAsk";
import { listingLandlordOf } from "./listingDeals";
import { heldDraftsBlock, type HeldDraft } from "./heldSend";
import { appendToRepair } from "./tenantOps";
import { byTask, heldRowsOf, holdOnTask, insertHeldTask, latestRoundOf, markResolved } from "./heldSendStore";
import { keepHeldDocument, logHeldDocumentNotKept, tasksCarrying } from "./heldDocuments";
import { earlierHeld, heldNotRead, logHeldNotRead } from "./heldLookup";
import { forClaude } from "../../whichOne";
import { resultLine, resultText } from "../../sendResult";
import { failedWords } from "./typedArgs";
import { sayUnit, unitNumberOf } from "./units";
import { namePossessive } from "../../../shared/possessive";
import { listArg } from "../../listArg";
import { isoDay, isoLocalTime } from "./isoDay";
import { backgroundWriteFailed } from "../../notRead";
import { asPeriod, periodForm, periodSaid } from "../../entities/datePrecision";

/**
 * The kinds of template a tenancy's letter is filled on. The first two since New features 53 and
 * 52; the six after them are the rest of lease administration's letters (New feature 75).
 */
export type TenancyLetterKind = "late_notice" | "renewal_offer" | "rent_increase" | "entry_notice" | "default_notice" | "option_reminder" | "estoppel" | "move_out";

/** Each kind of tenancy template, with what it is called in a sentence. */
export const TENANCY_TEMPLATE_KINDS: Record<TenancyLetterKind, string> = {
  late_notice: "late rent notice",
  renewal_offer: "lease renewal offer",
  rent_increase: "rent increase notice",
  entry_notice: "notice of entry",
  default_notice: "default and cure notice",
  option_reminder: "option reminder",
  estoppel: "estoppel certificate",
  move_out: "move-out letter",
};
/** Each kind as a title: on Templates, on the filed document. */
export const TENANCY_KIND_TITLES: Record<TenancyLetterKind, string> = {
  late_notice: "Late rent notice",
  renewal_offer: "Lease renewal offer",
  rent_increase: "Rent increase notice",
  entry_notice: "Notice of entry",
  default_notice: "Default and cure notice",
  option_reminder: "Option reminder",
  estoppel: "Estoppel certificate",
  move_out: "Move-out letter",
};
export const isTenancyTemplateKind = (kind: string | null | undefined): kind is TenancyLetterKind =>
  !!kind && Object.prototype.hasOwnProperty.call(TENANCY_TEMPLATE_KINDS, kind);

/** A blank he keeps for himself: a signature line, a late fee. It stays on the page and stops nothing. */
export const LEAVE_BLANK = "leaveBlank";

/** What a tenancy can fill a blank with, and what each is called on the "what fills this blank" list. */
export const TENANCY_FIELD_LABELS: Record<string, string> = {
  tenantName: "Tenant's name",
  premisesAddress: "The premises (building, and unit when there is one)",
  // The test lane's T6 hand run: "Premises: Suite [SUITE], [PROPERTY ADDRESS]" read the suite twice.
  buildingAddress: "The building's address alone, without the unit (for a form that prints the unit itself)",
  unit: "Unit or suite, as kept (Suite 110)",
  // T6, the tester's retest 10-12: a form that prints "Suite" before its blank printed "Suite Suite 110".
  unitNumber: "The unit or suite number alone (110), for a form that prints the word Suite or Unit itself",
  amountDue: "Amount due (the balance on file)",
  balanceAsOf: "The day the balance was recorded",
  payBy: "Pay by (the day he said)",
  letterDate: "Today's date",
  currentRent: "Current rent (on the lease)",
  leaseEnd: "Lease end (on the lease)",
  newEnd: "New lease end (as he said it)",
  newRent: "New rent (as he said it)",
  respondBy: "Reply by (the day he said)",
  ownerName: "The building's owner or landlord (the contact on file as its owner, else our client on its listing deal)",
  managerName: "The business's own name (the manager)",
  // New feature 75: the rest of lease administration's letters.
  effectiveOn: "Effective date (the day he said, or the lease's rent step)",
  entryOn: "Day and time of entry (as he said it)",
  entryReason: "Reason for entry (his words)",
  defaultWhat: "What the default is (his words)",
  optionTerms: "The option (the lease's words)",
  optionNoticeBy: "Option notice due by (from the lease)",
  leaseStart: "Lease start (on the lease)",
  // T6: "Lease dated" was filled with the lease start. The day a lease is dated is not kept on the tenancy: it is the
  // day he says (leaseDated, Flow 2 row 11, 10-14), never filled with another date.
  leaseDated: "The day the lease is dated or was signed (the day he said, never the lease start)",
  deposit: "Security deposit (the lease's words)",
  moveOutOn: "Move-out (as he said it)",
  [LEAVE_BLANK]: "Leave it blank: I write this one by hand",
};
export type TenancyField = keyof typeof TENANCY_FIELD_LABELS & string;
const TENANCY_FIELDS = new Set(Object.keys(TENANCY_FIELD_LABELS));


export type TenancyBlank = MappedPlaceholder & { why?: string };

/**
 * A form's blanks, as Claude named them (the audit, 10-05): each blank as the form writes it, to the
 * tenancy field that fills it (TENANCY_FIELD_LABELS) or "leaveBlank". Kept on the form, so the next
 * letter from it fills the same way; a blank named now is laid over the stored one. No label is read
 * by a word list, and no blank is found by a pattern. Pure.
 */
export function tenancyBlanks(text: string, stored: MappedPlaceholder[] | null | undefined, blanks?: unknown): TenancyBlank[] {
  return placeTenancyBlanks(text, stored, blanks).placeholders;
}

/**
 * THE SAME, WITH WHAT CLAUDE PASSED THAT WAS NOT PLACED (the tester's #3785: blanks {"Option Notice Date":"May 1, 2029"}
 * passed a day where a field is taken; applyBlankMap set it aside as no field, and the blank stood with no word why).
 * Each pair whose value is no field, and each name that is no blank of the form, is said back: nothing is placed for it.
 */
function placeTenancyBlanks(text: string, stored: MappedPlaceholder[] | null | undefined, blanks?: unknown): { placeholders: TenancyBlank[]; notPlaced: string[] } {
  const map = blanks && typeof blanks === "object" && !Array.isArray(blanks) ? blanks as Record<string, unknown> : {};
  // A blank Claude names by its label is the blank as the form writes it (blankTokensOf).
  const asWritten = blankTokensOf(text, Object.keys(map));
  const given = Object.fromEntries(Object.entries(map).map(([k, v]) => [asWritten.get(k) ?? k, v]));
  const named = [...(stored ?? []).map((p) => p.token), ...Object.keys(given)];
  let placeholders: MappedPlaceholder[] = mergePlaceholders(stored ?? [], mapPlaceholders(blanksIn(text, named)));
  const notPlaced: string[] = [];
  if (Object.keys(given).length) {
    const applied = applyBlankMap(placeholders, given, Object.keys(TENANCY_FIELD_LABELS));
    placeholders = applied.placeholders;
    const noField = new Set(applied.unknownFields);
    for (const [k, v] of Object.entries(map)) {
      const f = blankEntry(v)?.field;
      if (f && noField.has(f)) notPlaced.push(`"${k}": "${f}" is not a field, so nothing was placed in that blank (blanks takes the field that fills a blank, never its value)`);
    }
    for (const b of applied.unknownBlanks) notPlaced.push(`"${b}" is not a blank on this form, so nothing was placed for it`);
  }
  return { notPlaced, placeholders: placeholders.map((p) => {
    const f = p.field === OPTIONAL_BLANK ? LEAVE_BLANK : p.field;
    return f && TENANCY_FIELDS.has(f) ? { ...p, field: f } : { ...p, field: null, why: "not placed yet: read the form and pass blanks {\"<the blank as the form writes it>\":\"<field>\"}" };
  }) };
}

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
/** An ISO day as a letter says it. Anything else is printed as it was written. */
const sayDay = (v: string | null | undefined): string | undefined => {
  const s = (v ?? "").trim();
  if (!s) return undefined;
  // A period kept as said ("2029-02", FIX3) goes on the letter as said: "February 2029".
  const period = asPeriod(s);
  if (period && period.precision !== "day") return periodSaid(period.day, period.precision);
  // parse-only: ISO date format
  return /^\d{4}-\d{2}-\d{2}$/.test(s)
    ? new Date(`${s}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
    : s;
};
/**
 * A DAY, OR A DAY AND TIME, AS A LETTER SAYS IT (the tester's #3782, 10-16: the notice of entry printed
 * "2026-10-29T14:00"). Read by the value's shape only (isoDay, isoLocalTime): "Thursday, October 29, 2026 at 2pm".
 * Anything else is printed as it was written. Pure.
 */
export function sayDayTime(v: string | null | undefined): string | undefined {
  const s = (v ?? "").trim();
  if (!s) return undefined;
  const day = isoDay(s.slice(0, 10));
  const words = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  if (day && s.length === 10) return words(day);
  if (day && isoLocalTime(s, "UTC")) {
    const h = Number(s.slice(11, 13)), m = Number(s.slice(14, 16));
    return `${words(day)} at ${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
  }
  return s;
}

export type TenancyForLetter = {
  id: number; tenantName: string; unit: string | null;
  /** The lease's end day and its rent a month, typed: the one place each lives (0084). */
  leaseEndOn: string | null; rentMonthly: number | null; leaseStartOn?: string | null;
  /** The building the tenancy is in, by id: the letter is filed on it (g9b-propertyid). */
  propertyId?: number | null;
};
/** What he said in this sentence, already checked against his words by the tool that calls. Days are ISO. */
export type LetterSaid = {
  payBy?: string; newEnd?: string; newRent?: string; respondBy?: string;
  // New feature 75. Days are ISO; the entry's time, the reason and the default are his words.
  effectiveOn?: string; entryOn?: string; entryReason?: string; defaultWhat?: string; moveOutOn?: string;
  /** How exact the move-out was said (2.11a): day, month, season, quarter, half, third or year; none is a day. */
  moveOutOnPrecision?: string;
  /** The day the lease is dated, ISO, as he said it (Flow 2 row 11, 10-14: the blank had no input and was asked forever). */
  leaseDated?: string;
};
const SAID_FIELDS: Array<[keyof LetterSaid, string]> = [
  ["payBy", "the pay-by day"], ["newEnd", "the new lease end"], ["newRent", "the new rent"], ["respondBy", "the reply-by day"],
  ["effectiveOn", "the effective day"], ["entryOn", "the day and time of entry"], ["entryReason", "the reason for entry"], ["defaultWhat", "what the default is"], ["moveOutOn", "the move-out day"],
  ["leaseDated", "the day the lease is dated"],
];
/** From the lease read with lease_terms (New feature 72), each the lease's own value. */
/** `rentNow`: the rent in force today by the lease's own stored step, as money; on a rent increase it is the rent the notice raises from. */
export type LetterLease = { optionTerms?: string; optionNoticeBy?: string; leaseStart?: string; deposit?: string; rentNow?: string; /** The day the lease is dated, kept on its terms from an earlier notice. */ leaseDated?: string };

/**
 * Every value a tenancy's letter may carry. From the record: who, where, what is owed, the
 * lease's end and rent. From his sentence, already checked by the caller: the days and figures
 * in `said`. A field with nothing behind it is absent, so its blank stays visible. Pure.
 */
export function tenancyValues(input: {
  t: TenancyForLetter;
  balance?: { amount: number; asOf: string; since?: string } | null;
  building?: { address: string; city?: string | null } | null;
  bizName: string;
  /** The building's owner, when one is on file for it. */
  ownerName?: string | null;
  timezone?: string | null;
  said?: LetterSaid;
  lease?: LetterLease;
  now?: Date;
}): Partial<Record<TenancyField, string>> {
  const { t, balance, building, said } = input;
  const address = building?.address ? `${building.address}${t.unit ? `, ${sayUnit(t.unit)}` : ""}${building.city ? `, ${building.city}` : ""}` : undefined;
  const out: Partial<Record<TenancyField, string | undefined>> = {
    tenantName: t.tenantName || undefined,
    premisesAddress: address,
    buildingAddress: building?.address ? `${building.address}${building.city ? `, ${building.city}` : ""}` : undefined,
    unit: t.unit || undefined,
    unitNumber: unitNumberOf(t.unit) || undefined,
    // The balance on file, and only when something is owed: a notice for $0 is not a notice.
    amountDue: balance && balance.amount > 0 ? usd(balance.amount) : undefined,
    balanceAsOf: balance && balance.amount > 0 ? sayDay(balance.asOf) : undefined,
    payBy: sayDay(said?.payBy),
    letterDate: formatLetterDate(input.now ?? new Date(), input.timezone),
    currentRent: input.lease?.rentNow?.trim() || (t.rentMonthly != null ? rentMonthlyShown(t.rentMonthly) : undefined),
    leaseEnd: sayDay(t.leaseEndOn ?? undefined),
    newEnd: sayDay(said?.newEnd),
    newRent: said?.newRent?.trim() || undefined,
    respondBy: sayDay(said?.respondBy),
    ownerName: input.ownerName || undefined,
    managerName: input.bizName || undefined,
    effectiveOn: sayDay(said?.effectiveOn),
    // Said as he said it ("Tuesday October 14 at 10am"): the time is part of a notice of entry.
    entryOn: sayDayTime(said?.entryOn),
    entryReason: said?.entryReason?.trim() || undefined,
    defaultWhat: said?.defaultWhat?.trim() || undefined,
    // As he said it (2.11a): a month prints "March 2027" (periodSaid, through the period's form), a day as a day.
    moveOutOn: sayDay(said?.moveOutOn ? periodForm(said.moveOutOn, said.moveOutOnPrecision) : undefined),
    leaseDated: sayDay(said?.leaseDated ?? input.lease?.leaseDated),
    optionTerms: input.lease?.optionTerms?.trim() || undefined,
    optionNoticeBy: sayDay(input.lease?.optionNoticeBy),
    leaseStart: sayDay(input.lease?.leaseStart ?? t.leaseStartOn ?? undefined),
    deposit: input.lease?.deposit?.trim() || undefined,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => !!v)) as Partial<Record<TenancyField, string>>;
}

const MONEY_FIELDS = new Set(["amountDue", "currentRent", "newRent", "deposit"]);
/**
 * Between a money field and its side of the form's "$" in the key a figure is filled under. It was a
 * NUL character, and the fields are kept on the filed document as JSON: Postgres refuses NUL in jsonb,
 * so every notice with a rent on it failed to file (Flow 4 on the bridge, 10-06). The stored rows
 * carry the field alone (fieldAlone).
 */
const SIDE = "|";
const fieldAlone = (field: unknown) => (typeof field === "string" ? field.split(SIDE)[0] : field);
/**
 * A figure beside the form's own dollar sign. "Amount due: $(Amount Due)" must not print
 * "$$2,400", and a bare "4,500" on a line with no sign gets one. Anything that is not a plain
 * figure ("$2.10/SF NNN") is printed as it was written.
 */
function moneyFor(value: string, formPrintsSign: boolean): string {
  const m = /^\$?\s*(\d[\d,]*(?:\.\d{1,2})?)$/.exec(value.trim());
  if (!m) return value;
  // EVERY PLAIN FIGURE WRITTEN THE SAME WAY (the test lane's Flow 4, 10-14: "from $4100 to $4,100"): grouped by thousands,
  // with the cents as written. The same figure, only its writing.
  const [whole, cents] = m[1].replaceAll(",", "").split(".");
  const figure = `${Number(whole).toLocaleString("en-US")}${cents != null ? `.${cents.padEnd(2, "0")}` : ""}`;
  return formPrintsSign ? figure : `$${figure}`;
}

export type Standing = { label: string; field: string | null; why?: string };
export type Filled = {
  buffer: Buffer;
  /** Blanks still standing that stop the letter: unmapped, with no value, or not replaced in the file. */
  blanks: Standing[];
  /** Blanks he keeps for himself (mapped "leave it"): on the page, and they stop nothing. */
  left: string[];
  filledCount: number; total: number;
  /** The fields that landed in a blank of the form. */
  landed: Set<string>;
  /** Lines of underscores still in the form: this reader cannot fill those, and says so. */
  underscores: number;
  fields: unknown[];
  /** Each filled blank with the form's own words around it, as its line now reads ("Suite [Suite 110]"), for Claude to read. */
  aroundBlanks: string[];
  /** Every filled blank with the form's own words around it, typed, each with its line as it will print: Claude reads each (the owner
   *  10-25: "check every blank"); was only those whose value began with the form's word before it. */
  linesToRead: Array<{ token: string; blank: string; field: string; line: string }>;
  /** What Claude passed in blanks that was not placed, and why (placeTenancyBlanks). */
  notPlaced: string[];
};

/**
 * The form's bytes with its blanks filled. For a form uploaded as a notice or an offer, the
 * mapping stored with it is the one used, blank by blank (his own choices in Templates
 * included); a blank it does not hold is read afresh. Bytes in, bytes out.
 */
export function fillTenancyForm(bytes: Buffer, stored: MappedPlaceholder[] | null | undefined, values: Partial<Record<TenancyField, string>>, blankMap?: unknown): Filled {
  const text = textOf(bytes);
  const { placeholders, notPlaced } = placeTenancyBlanks(text, stored, blankMap);
  const mine = placeholders.filter((p) => p.field !== LEAVE_BLANK);
  const shaped: Record<string, string | undefined> = {};
  for (const [field, v] of Object.entries(values)) if (v) shaped[field] = v;
  // Money beside the form's own "$": per blank, so the same field can sit on both kinds of line.
  const perToken = mine.map((p) => {
    if (!p.field || !MONEY_FIELDS.has(p.field) || !shaped[p.field]) return p;
    // parse-only: a dollar sign before a blank's token (DOCX structure)
    const signed = text.includes(`$${p.token}`) || text.includes(`$ ${p.token}`);
    const key = `${p.field}${SIDE}${signed ? "signed" : "bare"}`;
    shaped[key] = moneyFor(shaped[p.field] as string, signed);
    return { ...p, field: key };
  }).map((p) => {
    // ONE FULL STOP, NOT TWO (the retest, 10-15: "writing.."): his words ending in a stop, on a blank the form follows
    // with its own, go in without his. By the characters alone; per blank.
    const v = p.field ? shaped[p.field] : undefined;
    // parse-only: a full stop after a blank's token (DOCX structure)
    if (!p.field || !v || !/[^.]\.$/.test(v.trim()) || !text.includes(`${p.token}.`)) return p;
    const key = `${p.field}${SIDE}stop`;
    shaped[key] = v.trim().slice(0, -1);
    return { ...p, field: key };
  });
  const { values: alone, fields } = buildValues(perToken, shaped, {} as LetterContext);
  // A BLANK NAMED WITH THE WORDS OF ITS LINE KEEPS THOSE WORDS (the tester's #3782, 10-16: "The Landlord or its agent
  // will enter the Premises on (Entry Date) at (Entry Time)." was named by that line with the part "(Entry Date) at
  // (Entry Time)", and the value replaced the whole line, so "will enter the Premises on" was gone). The value goes in
  // place of the part alone; the line's other words are written back as the form has them. A part not once in its
  // words is not written at all, so its blank stands and is said, rather than the line's words taken out.
  const toWrite: Record<string, string> = { ...alone };
  const partAt = (p: MappedPlaceholder): number => {
    const at = p.part ? p.token.indexOf(p.part) : -1;
    return at >= 0 && p.token.indexOf(p.part!, at + 1) < 0 ? at : -1;
  };
  for (const p of mine) {
    if (!toWrite[p.token] || !p.part) continue;
    const at = partAt(p);
    if (at < 0) { delete toWrite[p.token]; continue; }
    toWrite[p.token] = `${p.token.slice(0, at)}${toWrite[p.token]}${p.token.slice(at + p.part.length)}`;
  }
  // The line as it reads with the value in brackets: for a blank named with its line, the line's own words around the part.
  const lineOf = (p: MappedPlaceholder, v: string): string => {
    const at = p.part ? partAt(p) : -1;
    return at < 0 ? lineAsFilled(p, v) : lineAsFilled(p, "\u0001").replace("[\u0001]", `${p.token.slice(0, at)}[${v}]${p.token.slice(at + p.part!.length)}`);
  };
  const filled = fillDocx(bytes, toWrite, findClauseBlocks(bytes), mine.map((p) => p.token));
  const check = checkFilled(fields);
  const byToken = new Map(placeholders.map((p) => [p.token, p]));
  // A blank is called by its own words; one whose token says nothing ("()") by the words to its left.
  // parse-only: a trailing colon on a label
  const named = (token: string, asFilled: string) => { const p = byToken.get(token); return ((p?.label && p.label !== "blank" ? p.label : "") || p?.rowLabel || asFilled).replace(/:$/, ""); };
  const fieldOf = (token: string) => { const f = byToken.get(token)?.field ?? null; return f; };
  // Standing: no value went in, OR the value was meant to go in and the token is still in the
  // file (counted from what was replaced, not from what was meant to be).
  const stillThere = new Set(filled.unfilled);
  const blanks: Standing[] = fields
    .filter((f) => f.value == null || f.value.trim() === "" || stillThere.has(f.token))
    .map((f) => ({ label: named(f.token, f.label), field: fieldOf(f.token), ...(byToken.get(f.token)?.why ? { why: byToken.get(f.token)!.why } : {}) }));
  const landed = new Set(fields.filter((f) => f.value && !stillThere.has(f.token)).map((f) => fieldOf(f.token)).filter((f): f is string => !!f));
  const after = textOf(filled.buffer);
  return {
    buffer: filled.buffer, blanks,
    left: placeholders.filter((p) => p.field === LEAVE_BLANK).map((p) => named(p.token, p.label)),
    filledCount: fields.length - blanks.length, total: fields.length, landed,
    // parse-only: underscore runs that are unfilled blanks (DOCX structure)
    underscores: (after.match(/_{4,}/g) ?? []).length,
    fields: check.rows.map((r) => ({ ...r, field: fieldAlone(r.field) })),
    // THE LINE AS IT NOW READS (the tester's #3708: "Suite (Suite)" took "Suite 110" and printed "Suite Suite 110"): the
    // value in brackets with the form's own words beside it, so Claude reads whether it fits its line. No word is matched.
    aroundBlanks: mine.filter((p) => p.field && toWrite[p.token] && (p.leadingWord || p.leadingMark || p.trailingWord || p.trailingWords)) // rule4-ok: the form's own words beside a blank, template structure
      .map((p) => `${named(p.token, p.label)}: "${lineOf(p, alone[p.token])}"`),
    // EVERY LINE WITH THE FORM'S OWN WORDS AROUND ITS BLANK, TYPED, FOR CLAUDE TO READ BEFORE IT IS FILED (the owner 10-25: "check
    // every blank, not just this one"; was the value's first word against the form's word before it, the tester's #3784 "Suite Suite 5").
    // Claude judges each line; no word is matched here.
    linesToRead: mine.filter((p) => p.field && toWrite[p.token] && (p.leadingWord || p.leadingMark || p.trailingWord || p.trailingWords)) // rule4-ok: the form's own words beside a blank, template structure
      .map((p) => ({ token: p.token, blank: named(p.token, p.label), field: String(fieldAlone(p.field)), line: lineOf(p, alone[p.token]) })),
    notPlaced,
  };
}

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type LetterOnForm =
  /** Nothing was made: no form of that kind, more than one to choose from, or the file could not be read. */
  | { ok: false; say: string }
  | {
      ok: true;
      documentId: number | null; title: string; templateName: string;
      /** Where the owner opens it. The PDF is what is attached; the Word file is his to finish by hand. */
      pdfUrl: string; wordUrl: string; attachment: { url: string; filename: string };
      blanks: Standing[]; left: string[]; filledCount: number; total: number; underscores: number;
      /** What he said that found no blank on the form to go in. */
      notOnForm: string[];
      /** The tenant's name landed in a blank: a letter with nobody named on it does not go. */
      tenantOnIt: boolean;
      /** Said once: the Word file he sent was filed as his form of this kind in this call. */
      keptAsForm?: string;
      /** What filing this letter did beside it: earlier unsent copies replaced, the lease's date kept on the tenancy. */
      filedNotes: string[];
      /** Who an earlier held email, withdrawn because the copy it carried was replaced, was to. */
      withdrawnTo: string[];
      /** What went on it, each filled blank by its name with its value, for Claude: a later question about the filled letter is answered from this, never from the blank form (the tester's #3697). */
      filledSaid: string;
      /** For Claude: what it passed in blanks that was not placed, and why; "" when all was placed. */
      notPlacedSaid: string;
      /** The owner behind this turn, whose approved email to it opens it (docWork.sharedBySend); absent when no owner is behind the turn. */
      shareOnSend?: { documentId: number; by: number };
    };

/** What to say for each blank his own words can fill. The rest are his to map or to write in the Word file. */
const HOW_TO_FILL: Partial<Record<string, string>> = {
  payBy: "say the day to pay by (\"pay by October 20\")",
  respondBy: "say the day to reply by (\"reply by October 15\")",
  newEnd: "say the new lease end as a date (\"through October 31 2030\")",
  newRent: "say the new rent (\"at 4,800\")",
  amountDue: "say what they owe first (\"Sam owes 2,400\")",
  balanceAsOf: "say what they owe first (\"Sam owes 2,400\")",
  currentRent: "say the rent on the lease",
  leaseEnd: "say the day the lease ends",
  unit: "say the unit",
  unitNumber: "say the unit",
  leaseDated: "say the day the lease is dated (\"the lease is dated February 12, 2024\")",
  ownerName: "say who owns the building (\"the owner of the building is ...\")",
  effectiveOn: "say the day it takes effect (\"from January 1\")",
  entryOn: "say the day and time of entry (\"Tuesday October 14 at 10am\")",
  entryReason: "say why (\"to inspect the HVAC\")",
  defaultWhat: "say what the default is (\"they have not delivered the insurance certificate\")",
  optionTerms: "read the signed lease first (\"read the <tenant> lease\"), so the option is the lease's own words",
  optionNoticeBy: "read the signed lease first, so the notice date comes from it",
  leaseStart: "say the day the lease started, or read the signed lease",
  deposit: "read the signed lease first, so the deposit is the lease's own words",
  moveOutOn: "say when they move out (\"November 30\", \"in March\")",
};

/** The reply's lines for blanks still standing. */
export function blankLines(blanks: Standing[]): string[] {
  return blanks.map((b) => {
    const how = b.field ? HOW_TO_FILL[b.field] : undefined;
    return `- ${b.label}${how ? `: ${how}` : ""}`;
  });
}

/**
 * His form of this kind, filled from the tenancy and kept as a document. Storage and the
 * database are the only things touched; nothing is sent and nothing is held here.
 */
export async function letterOnForm(
  biz: { id: number; name: string; timezone?: string | null },
  kind: TenancyLetterKind,
  input: {
    t: TenancyForLetter; balance?: { amount: number; asOf: string; since?: string } | null;
    building?: { address: string; city?: string | null } | null; ownerName?: string | null;
    said?: LetterSaid; lease?: LetterLease; templateId?: unknown; template?: string;
    /** A Word file he sent or uploaded that Claude says is his form of this kind, by its upload #id: filed as his form and used (as a letter of intent's is). */
    uploadId?: unknown;
    /** Claude's map of the form's blanks to fields, as the form writes each: kept on the form. */
    blanks?: unknown;
    /** The blanks Claude read and confirmed read right as they are, though the value begins with the form's word before them (repeatsStop). */
    readsRight?: unknown;
    /** His sentence, kept as the words behind a lease date he gave. */
    heard?: string;
    /**
     * The #id of this same letter filed by the call before, when this call only adds its covering note (the test lane's
     * retest, 10-15: asking for the note filed a second Library row for one letter). The letter is filed again onto that
     * row, its link kept, when the row is this tenancy's same letter and still his alone (letterHeldUntilSent).
     */
    letterId?: number | null;
  },
): Promise<LetterOnForm> {
  const word = TENANCY_TEMPLATE_KINDS[kind];
  const kindName = TENANCY_KIND_TITLES[kind];
  const said = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== "";
  const named = said(input.templateId) || said(input.uploadId) || !!input.template?.trim();
  // His forms before this call, to say so when the file he sent is filed as one now.
  const before = said(input.uploadId) ? new Set((await templatesOf(biz.id)).map((x) => x.id)) : null;
  // With no form named, the one form he filed as this kind is the form (pickTemplate's oneOfKindIsIt).
  const picked = await pickTemplate(biz.id, kind, input.template, undefined, input.templateId, input.uploadId, undefined, { oneOfKindIsIt: true });
  if (!picked) {
    return { ok: false, say: `You have no ${word} form on file, so there is nothing of yours to fill. Nothing was drafted.\n${resultLine({ noForm: { kind: kindName }, takes: ["uploadId", "onForm"] })}` };
  }
  if ("ask" in picked) return { ok: false, say: `${picked.ask} Nothing was drafted.` };
  const tpl = picked.tpl;
  // Only a form he filed as this kind: his lease or a letter of intent is not a notice.
  if (tpl.kind !== kind) {
    return { ok: false, say: `Your ${tpl.name} is not on file as a ${word} form, so I did not fill it as one. Nothing was drafted. Say it is your ${word} form and I file it as that, or name one that is.\n\n${resultLine({ templateId: tpl.id, formKind: tpl.kind ?? null, wanted: kind, onHisWord: true }, [{ job: "change_a_record", kind: "template", ids: { targetId: tpl.id }, args: { op: "refile", patch: { kind } } }])}` };
  }
  // Two forms of the kind (a courtesy notice and a pay-or-quit notice): which one is his to say.
  if (!named && picked.others.length) {
    return { ok: false, say: `You have ${picked.others.length + 1} ${word} forms: ${[tpl, ...picked.others].map((x) => `#${x.id} ${x.name}`).join(", ")}. Which one? Nothing was drafted.` };
  }

  let bytes: Buffer;
  try {
    bytes = (await import("../../templates/docx")).formBytes(await storageGetBytes(tpl.fileKey));
  } catch {
    return { ok: false, say: `I could not open your ${tpl.name} just now. Nothing was drafted; try again in a moment.` };
  }
  // THE LANDLORD: the building's owner on file, else our client on the building's listing deal (Flow 2
  // bridge, 10-06: [LANDLORD] stood blank with the landlord on the listing). Still none: the blank stands.
  // Unreadable is not "no landlord": nothing is drafted with the blank standing, and that is said.
  let ownerName: string | null | undefined;
  try { ownerName = input.ownerName?.trim() || await listingLandlordOf(biz.id, (input.t as { propertyId?: number | null }).propertyId); } catch (e) {
    console.error("[tenancy letter] the landlord not read:", failedWords(e));
    return { ok: false, say: `I could not read the building's landlord just now, so nothing was drafted. Try again in a moment.` };
  }
  // THE DAY THE LEASE IS DATED, KEPT ON THE TENANCY'S LEASE TERMS (the desk, 10-14): a later notice reads it there and
  // does not ask again. Unreadable is not "none kept": nothing is drafted, and that is said.
  let kept: KeptLease | null;
  try { kept = await keptLeaseOf(biz.id, input.t.id); } catch (e) {
    console.error("[tenancy letter] lease terms not read:", failedWords(e));
    return { ok: false, say: `The lease kept for ${input.t.tenantName} could not be read just now. Nothing was drafted; try again in a moment.` };
  }
  const lease: LetterLease = { ...input.lease, ...(kept?.terms?.dated?.value && !input.lease?.leaseDated ? { leaseDated: kept.terms.dated.value } : {}) };
  let filled: Filled;
  try {
    filled = fillTenancyForm(bytes, tpl.placeholders as MappedPlaceholder[] | null, tenancyValues({
      t: input.t, balance: input.balance, building: input.building, bizName: biz.name, ownerName, timezone: biz.timezone, said: input.said, lease,
    }), input.blanks);
    // The blanks Claude named are kept on the form, so the next letter from it fills the same way.
    if (input.blanks && typeof input.blanks === "object") {
      const kept = tenancyBlanks(textOf(bytes), tpl.placeholders as MappedPlaceholder[] | null, input.blanks).filter((p) => p.field).map(({ why: _why, ...p }) => p);
      await writeTemplate(biz.id, tpl.id, { placeholders: kept } as never)
        .catch((e) => console.error("[templates] form blanks not stored:", (e as Error)?.message));
    }
  } catch {
    return { ok: false, say: `Your ${tpl.name} could not be read as a Word document. Nothing was drafted. Upload it again as a .docx.` };
  }
  if (!filled.total && !filled.left.length) {
    return { ok: false, say: placeBlanksFirst(`your ${tpl.name} (#${tpl.id})`, Object.keys(TENANCY_FIELD_LABELS), await formText(tpl)) };
  }
  // A LINE NOT YET READ STOPS THE LETTER BEFORE IT IS FILED (the desk, 10-16, "Suite Suite 5"; the owner 10-25, every blank): nothing
  // is filed and no card is shown, so he never sees a wrong letter and a second one. The blanks Claude read and judged one clean
  // sentence (readsRight, the blank as the form writes it or its name) do not stop it again.
  const confirmed = new Set(listArg(input.readsRight));
  const twice = filled.linesToRead.filter((r) => !confirmed.has(r.token) && !confirmed.has(r.blank));
  if (twice.length) return { ok: false, say: repeatsStop(tpl.name, input.t.tenantName, twice, filled.aroundBlanks) };

  const title = `${kindName}: ${input.t.tenantName}`;
  // parse-only: safe file name
  const fileName = `${title.replace(/[^\w\s-]/g, "").trim().slice(0, 80)}.docx`;
  let key = "";
  try {
    ({ key } = await storagePut(`forms/${biz.id}/${Date.now()}-${randomUUID().slice(0, 8)}.docx`, filled.buffer, DOCX, { bucket: ENV.supabaseDocsBucket }));
  } catch {
    key = "";
  }
  if (!key) return { ok: false, say: `I filled your ${tpl.name} but could not keep the file just now. Nothing was drafted; try again in a moment.` };

  // The link does not carry the tenant's name: it is the only thing between a stranger and the page.
  const slug = documentSlug("form", "tenant letter");
  // A FAILED SAVE SAYS WHY (Flow 4 on the bridge, 10-06): the error was swallowed, and "could not file it
  // just now" came back twice with the reason nowhere. The database's own words are said.
  let row: { id?: number } | null;
  let slugOut = slug;
  try {
    // The tenancy and the form it was filled on, its file, and his hold, in its columns; its blanks, the day the lease is
    // dated as he said it (the tenancy keeps no such day, so the letter does) and its fields, typed (documentValues.ts).
    const columns = {
      tenancyId: input.t.id, templateId: tpl.id, fileKey: key, fileName,
      // His alone until his approved email to it goes or he shares its link (the desk, 10-15; docWork.letterHeldUntilSent).
      heldUntilShared: true,
      propertyId: input.t.propertyId ?? null,
    };
    const paper = { blanks: filled.blanks.map((b) => b.label), leaseDated: input.said?.leaseDated ?? null };
    const fields = filled.fields as FieldRow[];
    // THE COVERING NOTE BELONGS TO THE LETTER IT COVERS (the test lane's retest, 10-15): the letter the call before filed,
    // by its typed #id, takes this fill on its own row and link; the file it held is kept named on the row.
    const db = input.letterId ? await getDb() : null;
    const [same] = db && input.letterId
      ? await db.select({ id: deliverables.id, kind: deliverables.kind, status: deliverables.status, title: deliverables.title, slug: deliverables.slug,
        tenancyId: deliverables.tenancyId, fileKey: deliverables.fileKey, heldUntilShared: deliverables.heldUntilShared, sharedAt: deliverables.sharedAt })
        .from(deliverables).where(and(eq(deliverables.businessId, biz.id), eq(deliverables.id, input.letterId))).limit(1)
      : [];
    if (db && same && same.title === title && same.tenancyId === input.t.id && letterHeldUntilSent(same)) {
      const had = (await valuesOf(biz.id, same.id, ["paper"])).paper?.earlierFileKeys ?? [];
      const earlierFileKeys = [...had, ...(typeof same.fileKey === "string" ? [same.fileKey] : [])];
      await rewriteDocument(biz.id, same.id, columns, { paper: { ...paper, earlierFileKeys }, fields });
      row = { id: same.id };
      slugOut = same.slug;
    } else {
      row = await fileDocument({ businessId: biz.id, kind: "form", title, status: "ready", ...columns, slug }, { paper, fields }) as { id?: number } | null;
    }
  } catch (e) {
    const why = failedWords(e);
    console.error("[tenancy letter] not filed:", why);
    return { ok: false, say: `I filled your ${tpl.name} but could not file it: ${why}. Nothing was drafted.` };
  }
  if (!row) return { ok: false, say: `I filled your ${tpl.name} but the database kept no row for it. Nothing was drafted.` };
  const filedNotes: string[] = [];
  const newId = (row as { id?: number }).id;
  const replacedNow = newId ? await replaceUnsentCopies(biz.id, newId, input.t.id, title, kindName, input.heard) : { lines: [], withdrawnTo: [] };
  filedNotes.push(...replacedNow.lines);
  if (input.said?.leaseDated && input.said.leaseDated !== kept?.terms?.dated?.value) {
    filedNotes.push(await keepLeaseDated(biz, input.t, kept, input.said.leaseDated, input.heard));
  }
  // Its card with Open, Download PDF and Word rides the message, from the chat or the background (filedPaper.ts).
  addFiledPaperCard({ kind: "form", title, slug: slugOut, word: true, documentId: newId ?? null, blanks: filled.blanks.map((b) => b.label), about: input.t.tenantName ?? null });

  // Opened by his approved email to it, as the mailer sends it (heldSend releaseOnSend); the attachment is made from the record.
  const share = newId ? await sharedBySend(biz.id, newId).catch((e: unknown) => {
    console.error("[tenancy letter] whether it opens on send could not be set:", failedWords(e));
    filedNotes.push("Whether this letter opens for the tenant when your email goes could not be set just now: it stays private until you share it.");
    return null;
  }) : null;
  const notOnForm = SAID_FIELDS.filter(([k]) => input.said?.[k] && !filled.landed.has(k)).map(([, what]) => what);
  return {
    ok: true,
    documentId: (row as { id?: number }).id ?? null, title, templateName: tpl.name,
    pdfUrl: absoluteUrl(`/d/${slugOut}.pdf`), wordUrl: absoluteUrl(`/d/${slugOut}.docx`),
    // parse-only: safe file name
    attachment: { url: absoluteUrl(`/d/${slugOut}.pdf?download=1`), filename: `${title.replace(/[^\w.-]+/g, "-")}.pdf` },
    blanks: filled.blanks, left: filled.left, filledCount: filled.filledCount, total: filled.total, underscores: filled.underscores, notOnForm,
    tenantOnIt: filled.landed.has("tenantName"), filedNotes, withdrawnTo: replacedNow.withdrawnTo,
    filledSaid: filledSaidOf(filled.fields, filled.aroundBlanks),
    notPlacedSaid: filled.notPlaced.length ? resultLine({ notPlaced: filled.notPlaced, fromLease: ["option", "optionNoticeBy", "leaseStart", "deposit"], ownInputs: ["leaseDated", "payBy", "effectiveOn", "moveOutOn"] }, [{ job: "lease_terms" }]) : "",
    ...(share && share !== "not his" && newId ? { shareOnSend: { documentId: newId, by: share.by } } : {}),
    ...(before && !before.has(tpl.id) ? { keptAsForm: `Saved ${tpl.fileName} as your ${word} form and filled it ("${tpl.name}", ${FORMS_PLACE}): the next ${word} fills from it.` } : {}),
  };
}

type Ready = Extract<LetterOnForm, { ok: true }>;

type KeptLease = import("./leaseRecordStore").LeaseRecord;
/** The lease terms kept on this tenancy (lease_terms, its own typed rows), or null when none are. Throws when they cannot be read. */
async function keptLeaseOf(bizId: number, tenancyId: number): Promise<KeptLease | null> {
  return (await import("./leaseRecordStore")).leaseRecordOf(bizId, "tenancy", tenancyId);
}

/** The day he said the lease is dated, kept as a term of the tenancy's lease (his words its quote), and the line that says so. */
async function keepLeaseDated(biz: { id: number; timezone?: string | null }, t: TenancyForLetter, kept: KeptLease | null, day: string, heard?: string): Promise<string> {
  const words = heard?.trim() || sayDay(day) || day;
  const next: KeptLease = {
    ...(kept ?? { readOn: new Date().toLocaleDateString("en-CA", { timeZone: safeZone(biz.timezone) }) }),
    terms: { ...(kept?.terms ?? {}), dated: { value: day, quote: words, origin: "chat" } },
  } as KeptLease;
  try {
    // The lease as read, its own typed rows (step 6), with a line through the tenancy's store carrying what it was, so it
    // can be undone; one transaction.
    const { TENANCY_STORE } = await import("./entities");
    const { writeLeaseRecord } = await import("./leaseRecordStore");
    const { inOneTransaction } = await import("../../tenant");
    await inOneTransaction(biz.id, async () => {
      const w = await TENANCY_STORE.update(biz.id, t.id, {}, { domain: true, op: "lease_dated", said: heard, columns: { updatedAt: new Date() }, undoState: { lease: kept } });
      if (!w.ok) throw new Error(w.refused);
      await writeLeaseRecord(biz.id, "tenancy", t.id, next);
    });
  } catch (e) {
    return `The lease's date, ${sayDay(day)}, is on this one but could not be kept on ${namePossessive(t.tenantName)} lease: ${failedWords(e)}. A later notice will ask for it again.`;
  }
  return kept?.terms?.dated?.value
    ? `${namePossessive(t.tenantName)} lease is now kept as dated ${sayDay(day)} (it was ${sayDay(kept.terms.dated.value)}).`
    : `${namePossessive(t.tenantName)} lease is kept as dated ${sayDay(day)}, so later notices fill it.`;
}

/**
 * EARLIER COPIES OF THE SAME NOTICE THAT NEVER WENT ARE REPLACED BY THIS ONE (the desk, 10-14, after the test lane's
 * Flow 2 run: one ask left three cards and four Library copies). The same notice is the same title for the same
 * tenancy. A copy is kept exactly as it is when any held email carrying it was sent; every other one is marked
 * replaced through change_record's own path (records/change.ts), so it is in the change history and "undo that" puts
 * it back, and its card in the conversation says "Replaced". A held email still waiting with a replaced copy attached
 * is withdrawn: its task closed and its drafts marked superseded, never deleted. A replaced file never goes out.
 */
type Replaced = { lines: string[]; withdrawnTo: string[] };
async function replaceUnsentCopies(bizId: number, newId: number, tenancyId: number, title: string, kindName: string, heard?: string): Promise<Replaced> {
  const what = kindName.toLowerCase();
  try {
    const db = await getDb();
    if (!db) throw new Error("the records could not be opened");
    const rows = await db.select({ id: deliverables.id, status: deliverables.status, slug: deliverables.slug, tenancyId: deliverables.tenancyId }).from(deliverables)
      .where(and(eq(deliverables.businessId, bizId), eq(deliverables.kind, "form"), eq(deliverables.title, title)));
    const earlier = rows.filter((r) => r.id !== newId && r.status !== "superseded" && r.status !== "withdrawn" && r.tenancyId === tenancyId);
    if (!earlier.length) return { lines: [], withdrawnTo: [] };
    // The held emails that carry any of them, by the documents' ids (taskDocuments, g10c); what each holds and
    // whether it went, from its held rows (heldSendStore.ts, g10b).
    const fileUrl = (slug: string) => absoluteUrl(`/d/${slug}.pdf?download=1`);
    const holdIds = await tasksCarrying(bizId, earlier.map((r) => r.id));
    const urls = new Set(earlier.map((r) => fileUrl(r.slug)));
    const carrying = (await heldRowsOf(bizId, { taskIds: holdIds, status: ["held", "sent"] })).filter((r) => r.draft.attachment?.url && urls.has(r.draft.attachment.url));
    const wentOut = new Set(carrying.filter((r) => r.status === "sent").map((r) => r.draft.attachment!.url));
    const taskIds = Array.from(new Set(carrying.filter((r) => r.status === "held").map((r) => r.taskId)));
    const holds = taskIds.length
      ? await db.select({ id: tasks.id, status: tasks.status }).from(tasks).where(and(eq(tasks.businessId, bizId), inList(tasks.id, taskIds), onList()))
      : [];
    const heldOn = byTask(carrying.filter((r) => r.status === "held"));
    const { execChangeRecord } = await import("../../records/change");
    const REAL_ESTATE_KINDS = (await import("../../records/registry")).kindsFor((await import("./index")).REAL_ESTATE_MODULE);
    const changeIds: number[] = [];
    const failed: string[] = [];
    const withdrawnTo: string[] = [];
    let replaced = 0;
    for (const r of earlier) {
      const url = fileUrl(r.slug);
      if (wentOut.has(url)) continue;
      const out = await execChangeRecord(bizId, { kind: "document", targetId: r.id, op: "supersede", patch: { by: newId }, reason: `the same ${what} was filed again as #${newId}; this copy never went` }, heard?.trim() || `the same ${what} filed again`, REAL_ESTATE_KINDS)
        .catch((e: unknown) => ({ text: failedWords(e) }));
      // Read back: replaced only when the record says so.
      const [now] = await db.select({ status: deliverables.status }).from(deliverables).where(and(eq(deliverables.businessId, bizId), eq(deliverables.id, r.id))).limit(1);
      if (now?.status !== "superseded") { failed.push(`#${r.id} (${"text" in out ? out.text.split("\n")[0] : "not changed"})`); continue; }
      replaced++;
      const [change] = await db.select({ id: recordChanges.id }).from(recordChanges)
        .where(and(eq(recordChanges.businessId, bizId), eq(recordChanges.kind, "document"), eq(recordChanges.recordId, r.id), eq(recordChanges.op, "supersede")))
        .orderBy(desc(recordChanges.id)).limit(1);
      if (change) changeIds.push(change.id);
      // A held email still waiting whose next send would carry this copy is withdrawn.
      for (const h of holds) {
        if (h.status === "done") continue;
        const { fire } = latestRoundOf(heldOn.get(h.id));
        const withIt = fire.filter((d) => d.attachment?.url === url);
        if (!withIt.length) continue;
        const ok = await markResolved(bizId, fire.map((d) => d.id), "withdrawn")
          .then(() => appendToRepair(bizId, h.id, `Withdrawn: the ${what} was filed again as #${newId}, so this email was not sent.`))
          .then(() => completeTask(bizId, h.id, "crew", { trade: true })).then(() => true, () => false);
        if (ok) withdrawnTo.push(...withIt.map((d) => d.recipients[0]?.name ?? d.to));
        else failed.push(`the earlier held email #${h.id} could not be withdrawn just now; it still carries the replaced copy, so do not send it`);
      }
    }
    return {
      withdrawnTo: Array.from(new Set(withdrawnTo)),
      lines: [
        ...(replaced ? [`${replaced === 1 ? "One earlier draft" : `${replaced} earlier drafts`} of this ${what} that never went ${replaced === 1 ? "is" : "are"} marked replaced by this one in Library.`] : []),
        ...(failed.length ? [`Earlier drafts of this ${what} could not all be marked replaced: ${failed.join("; ")}.`] : []),
        ...(changeIds.length ? [resultLine({ changeIds }, [{ job: "answer_changes", args: { answer: "undo" } }])] : []),
      ],
    };
  } catch (e) {
    return { lines: [`Earlier drafts of this ${what} could not be checked just now (${failedWords(e)}), so none was marked replaced.`], withdrawnTo: [] };
  }
}

/** Where his forms are on the web, in the words on his screen (the owner, 10-07: he looked for "Templates" and found none). */
export const FORMS_PLACE = "in Library, under Your forms";

/**
 * What is said when the form is filled but cannot go. It cannot go while a blank stands, while
 * the tenant's name is not on it, while something he said found no blank, or with no email to
 * send a file to. Null when it can go.
 */
/** The stop lines as he reads them, each note for Claude its own paragraph at the end (after `tail`). */
export function joinStop(stop: string[], tail = ""): string {
  // parse-only: our own result line's start (sendResult.ts resultLine)
  const isNote = (l: string) => l.startsWith('{"data"');
  return `${stop.filter((l) => !isNote(l)).join("\n")}${tail}${stop.filter(isNote).map((n) => `\n\n${n}`).join("")}`;
}

export function notReadyLines(letter: Ready, tenantName: string, hasEmail: boolean, tenantLanded = true, /** No contact was found for the tenant at all: why, and what to do (repairTenant.ts, noContactWhy). */ noContact?: { why: string; fix: string } | null): string[] | null {
  const stop = stopLines(letter, tenantName, hasEmail, tenantLanded, noContact);
  // The form filed from the file he sent is said even when the letter cannot go yet.
  const notes = [...(letter.keptAsForm ? [letter.keptAsForm] : []), ...letter.filedNotes, ...(letter.notPlacedSaid ? [letter.notPlacedSaid] : []),
    ...letter.withdrawnTo.map((n) => `The earlier held email to ${n} was withdrawn; nothing new is held until this one can go.`)];
  return stop && notes.length ? [stop[0], ...notes, ...stop.slice(1)] : stop;
}

/**
 * The stop for a value that begins with the word the form prints just before its blank: nothing was filed. Every filled
 * line as it would read, and the exact next call: blanks placing each again, or readsRight for a line that reads right.
 */
export function repeatsStop(formName: string, tenantName: string, toRead: Filled["linesToRead"], lines: string[]): string {
  const one = toRead.length === 1;
  return `Nothing was filed yet: ${one ? "one line" : `${toRead.length} lines`} of your ${formName} for ${tenantName} ${one ? "is" : "are"} read before it is filed.\n${resultLine({ toRead: toRead.map((r) => ({ blank: r.blank, field: r.field, line: r.line, token: r.token })), ...(lines.length ? { filledLines: lines } : {}), check: "reads_as_one_sentence", fields: Object.keys(TENANCY_FIELD_LABELS), takes: { readsRight: ["<token of each line that reads as one sentence>"], blanks: { "<blank>": "<field>" } } })}`;
}

/** Each filled blank as "name: value", from the form's own fill. "" when none landed. */
export function filledSaidOf(fields: unknown[], aroundBlanks: string[] = []): string {
  const rows = (fields as Array<{ label?: unknown; value?: unknown; state?: unknown }>)
    .filter((r) => r && r.state === "ok" && String(r.value ?? "").trim() && String(r.label ?? "").trim())
    .map((r) => `${String(r.label).trim()}: ${String(r.value).trim()}`);
  // The tester's #3708: each line as it reads with its value in it, so a value that repeats the form's own words is seen
  // and the blank placed again on the field that fits its line, rather than a warning to him to check it.
  const lines = aroundBlanks.length
    ? ` As these lines now read, the value in brackets and the form's own words around it: ${aroundBlanks.join("; ")}. Where the value repeats a word the form already prints beside it, call again with the same arguments and blanks placing that blank on the field whose value fits its line (the fields: ${Object.keys(TENANCY_FIELD_LABELS).join(", ")}).`
    : "";
  return rows.length ? resultLine({ filledLetter: rows, ...(aroundBlanks.length ? { aroundBlanks } : {}) }) : "";
}

function stopLines(letter: Ready, tenantName: string, hasEmail: boolean, tenantLanded: boolean, noContact?: { why: string; fix: string } | null): string[] | null {
  const open = [`Open it: ${letter.pdfUrl}`, `The Word file, to finish by hand: ${letter.wordUrl}`];
  if (letter.blanks.length) {
    return [
      `I filled ${letter.filledCount} of ${letter.total} blanks on your ${letter.templateName} for ${tenantName}. ${letter.blanks.length === 1 ? "One is" : `${letter.blanks.length} are`} still blank, so nothing is held and nothing was sent:`,
      ...blankLines(letter.blanks),
      "", ...open,
      // A blank with no value, or one not placed yet: Claude asks him for each by its name, or places it (the owner, 10-05).
      askForBlanks(letter.blanks.filter((b) => b.field).map((b) => b.label)).trim(),
      // The input that takes the blank is named, so his answer can fill it (Flow 2 row 11, 10-14).
      ...(letter.blanks.some((b) => b.field === "leaseDated") ? [resultLine({ field: "leaseDated", takes: "YYYY-MM-DD" })] : []),
      ...(letter.blanks.some((b) => !b.field) ? [placeBlanksFirst(`the blanks ${letter.blanks.filter((b) => !b.field).map((b) => b.label).join(", ")} of your ${letter.templateName}`, Object.keys(TENANCY_FIELD_LABELS))] : []),
      // THE FILLED LINES AS THEY READ, WHILE BLANKS STAND (the tester's #3785: "Suite [Suite 5]" was shown only once the
      // letter was whole, so the fix took a second whole letter). Read now, a doubled word is placed again in the call
      // that fills the last blanks.
      ...(letter.filledSaid ? [letter.filledSaid] : []),
    ].filter((l, i, all) => l !== "" || (all[i + 1] ?? "") !== "");
  }
  if (!tenantLanded) {
    return [
      `Your ${letter.templateName} would go to ${tenantName} with nobody named on it, so nothing is held and nothing was sent.`,
      "", ...open,
      placeBlanksFirst(`the tenant's name on your ${letter.templateName}`, Object.keys(TENANCY_FIELD_LABELS)),
    ];
  }
  if (letter.notOnForm.length) {
    return [
      `Your ${letter.templateName} would go without ${letter.notOnForm.join(" or ")}, so nothing is held and nothing was sent.`,
      "", ...open,
      placeBlanksFirst(`${letter.notOnForm.join(" or ")} on your ${letter.templateName}`, Object.keys(TENANCY_FIELD_LABELS)),
    ];
  }
  if (!hasEmail && noContact) {
    return [
      `Your ${letter.templateName} is filled for ${tenantName}: ${letter.pdfUrl}`,
      `${noContact.why}, and a file goes by email. Nothing is held and nothing was sent.`,
      resultLine({ notHeld: { why: "no_contact", fix: noContact.fix }, canPrint: true }),
      ...(letter.filledSaid ? [letter.filledSaid] : []),
    ];
  }
  if (!hasEmail) {
    return [
      `Your ${letter.templateName} is filled for ${tenantName}: ${letter.pdfUrl}`,
      `${tenantName} has no email on file, and a file cannot go by text. Nothing is held and nothing was sent.`,
      resultLine({ notHeld: { why: "no_email" }, canPrint: true }, [{ job: "change_a_record", kind: "contact", args: { op: "update", field: "email" } }]),
      ...(letter.filledSaid ? [letter.filledSaid] : []),
    ];
  }
  return null;
}

/** Said beside a letter that can go, when there is something on it he should look at first. */
export function cautionLines(letter: Ready): string[] {
  return [
    ...(letter.keptAsForm ? [letter.keptAsForm] : []),
    ...letter.filedNotes,
    ...(letter.notPlacedSaid ? [letter.notPlacedSaid] : []),
    ...letter.withdrawnTo.map((n) => `The earlier held email to ${n} was withdrawn; the new one waits for your yes.`),
    ...(letter.left.length ? [`Left blank for you to write by hand, as you set ${FORMS_PLACE}: ${letter.left.join(", ")}.`] : []),
    ...(letter.filledSaid ? [letter.filledSaid] : []),
    ...(letter.underscores ? [`YOUR FORM ALSO HAS ${letter.underscores} LINE${letter.underscores === 1 ? "" : "S"} OF UNDERSCORES I CANNOT FILL. Open it and check ${letter.underscores === 1 ? "it" : "them"} before you send.`] : []),
  ];
}

// ── The two entry points the tenancy tools call ───────────────────────────────

type Biz = { id: number; name: string; timezone?: string | null };
type TenancyRow = TenancyForLetter & { propertyId: number; customerId: number | null };
type BuildingRow = { id: number; address: string; city?: string | null; ownerContactId?: number | null };
type Contact = { id: number; name: string; phone?: string | null; email?: string | null };

const whereIs = (t: TenancyRow, b: BuildingRow | undefined) => `${b?.address ?? "a building"}${t.unit ? `, ${sayUnit(t.unit)}` : ""}`; // rule4-ok: names a building whose address is not on file in our line
const ownerOf = (b: BuildingRow | undefined, contacts: Contact[]): string | null =>
  (b?.ownerContactId ? contacts.find((c) => c.id === b.ownerContactId)?.name ?? null : null);

export type FormReady = Ready & { caution: string[] };

/**
 * THE LATE-RENT NOTICE ON HIS OWN FORM (New feature 53). Called by `remind_late_rent` when
 * `onForm` is set. `payBy` is the day he said, already read from his words by the caller (an
 * ISO day). Returns the filled form to attach, or what to say when it cannot go. Holds nothing
 * itself: the caller holds the email, as it holds every notice.
 */
export async function noticeForm(
  biz: Biz, t: TenancyRow, balance: { amount: number; asOf: string; since?: string } | null | undefined, buildings: BuildingRow[],
  args: { payBy?: string; leaseDated?: string; heard?: string; templateId?: unknown; uploadId?: unknown; template?: unknown; blanks?: unknown; readsRight?: unknown }, contact: Contact | undefined,
  /** With no contact: why there is none (two of one name, or nobody of that name). */
  noContact?: { why: string; fix: string } | null,
): Promise<{ say: string } | FormReady> {
  // A notice of late rent with nothing on file as owed is not one.
  if (!balance || !(balance.amount > 0)) {
    return { say: `Nothing is on file as owed by ${t.tenantName}, so I did not fill a late rent notice. Nothing was drafted.\n\n${resultLine({ made: false, tenancyId: t.id, balanceOnFile: false }, [{ job: "change_a_record", kind: "tenancy", ids: { targetId: t.id }, args: { op: "rent", field: "balance" } }])}` };
  }
  const building = buildings.find((b) => b.id === t.propertyId);
  // Unreadable: the owner's name is not left off the form unsaid (the build lane's sweep, 10-10); nothing is drafted.
  let contacts: Contact[] = [];
  if (building?.ownerContactId) {
    try { contacts = await contactsRead<Contact>(biz.id); } catch (e) {
      logContactsNotRead("late_notice_form", biz.id, e);
      return { say: `${contactsNotRead("the building owner's name for the notice could not be found")} Nothing was drafted.` };
    }
  }
  const letter = await letterOnForm(biz, "late_notice", {
    t, balance, building, ownerName: ownerOf(building, contacts), said: { payBy: args.payBy, leaseDated: args.leaseDated }, heard: args.heard,
    templateId: args.templateId, uploadId: args.uploadId, template: typeof args.template === "string" ? args.template : undefined, blanks: args.blanks, readsRight: args.readsRight,
  });
  if (!letter.ok) return { say: letter.say };
  const stop = notReadyLines(letter, t.tenantName, !!contact?.email, letter.tenantOnIt, contact ? null : noContact);
  if (stop) return { say: joinStop(stop) };
  return { ...letter, caution: cautionLines(letter) };
}

export const OFFER_WEIGHT = "THIS IS AN OFFER IN YOUR NAME. Read the filled form before it goes: once it is sent, the end date and the rent in it are what you offered. I do not check it against the lease or your state's rules.";

/**
 * THE RENEWAL OFFER ON HIS OWN FORM (New feature 52). Called for a renewal offered on his form (`onForm`
 * set) while the renewal is being offered. Fills his renewal form from the tenancy and the
 * terms he said (already checked against his words by the caller), and HOLDS an email to the
 * tenant with the PDF attached. An offer to the same tenant still held and not sent is
 * REPLACED, not joined by a second one. Nothing is recorded on the tenancy here or by the
 * caller: an offer that has not gone has not been offered.
 */
export async function renewalOfferOnForm(
  biz: Biz, t: TenancyRow, buildings: BuildingRow[],
  args: { newEnd?: string; newRent?: string; respondBy?: string; leaseDated?: string; heard?: string; message?: unknown; templateId?: unknown; uploadId?: unknown; template?: unknown; blanks?: unknown; readsRight?: unknown },
): Promise<{ say: string } | { taskId: number; lines: string[] }> {
  // Whole: what he approves is exactly what goes (the owner's rule 1, 10-13).
  const message = String(args.message ?? "").trim();
  if (!message) return { say: `What should the covering note to ${t.tenantName} say? Write it (plain and courteous) and call again; the offer itself is your form. Nothing was drafted.` };
  if (!args.newEnd && !args.newRent) return { say: `An offer needs its terms: the new lease end, the new rent, or both, as you say them ("4,800 through October 31 2030"). Nothing was drafted.` };
  // Unreadable: not "no contact" for the tenant (the build lane's sweep, 10-10); nothing is drafted, and that is said.
  let contacts: Contact[];
  try { contacts = await contactsRead<Contact>(biz.id); } catch (e) {
    logContactsNotRead("renewal_offer_form", biz.id, e);
    return { say: `${contactsNotRead(`where to send the offer for ${t.tenantName} could not be found`)} Nothing was drafted.` };
  }
  // The linked contact, else the one contact with the tenant's exact name (Bug 174): the offer
  // on his form was blocked for every tenant that came from a rent roll import.
  const contact = contactOf(t, contacts as never) ?? undefined;
  const building = buildings.find((b) => b.id === t.propertyId);
  const where = whereIs(t, building);

  const letter = await letterOnForm(biz, "renewal_offer", {
    t, building, ownerName: ownerOf(building, contacts), said: { newEnd: args.newEnd, newRent: args.newRent, respondBy: args.respondBy, leaseDated: args.leaseDated }, heard: args.heard,
    templateId: args.templateId, uploadId: args.uploadId, template: typeof args.template === "string" ? args.template : undefined, blanks: args.blanks, readsRight: args.readsRight,
  });
  if (!letter.ok) return { say: letter.say };
  const stop = notReadyLines(letter, t.tenantName, !!contact?.email, letter.tenantOnIt, noContactWhy(t, contacts as never));
  if (stop) return { say: joinStop(stop) };

  const to = contact!.email as string;
  const draft: HeldDraft = {
    id: randomUUID(), kind: "tenant_text",
    title: `CARRIES LEGAL WEIGHT, read before sending: Lease renewal offer to ${t.tenantName} at ${where}`,
    description: `A renewal offer to ${t.tenantName} on your ${letter.templateName}${args.newRent ? ` at ${args.newRent}` : ""}${args.newEnd ? `, to ${args.newEnd}` : ""}.`,
    channel: "email", to, subject: `Your lease at ${where}`, body: message,
    recipients: [{ id: contact!.id, name: contact!.name, email: to, ...(contact!.phone ? { phone: contact!.phone } : {}) }],
    held: true,
    attachment: letter.attachment,
    ...(letter.shareOnSend ? { shareOnSend: letter.shareOnSend } : {}),
  };
  // An offer to this tenant already held and not sent is replaced: the new one goes onto the
  // same held record, which sends its latest round only. Two held offers meant two yeses and
  // two different rents in the tenant's inbox.
  // Unreadable is not "none waiting" (the desk, 10-10; heldLookup.ts): nothing new is held, and it is said.
  let prior: Awaited<ReturnType<typeof earlierHeld>>;
  try { prior = await earlierHeld(biz.id, { title: draft.title.slice(0, 512) }); }
  catch (e) { logHeldNotRead("renewal_offer", biz.id, e); return { say: `Your ${letter.templateName} is filled (${letter.pdfUrl}). ${heldNotRead(contact!.name)}` }; }
  let taskId: number | null = null;
  if (prior) {
    // The new round is its own row, held after the first (heldSendStore.ts): a yes fires the newest round only.
    await holdOnTask(biz.id, prior.id, [draft], `Document: ${letter.title}${letter.documentId ? ` (#${letter.documentId})` : ""}\n\n${heldDraftsBlock([draft], "Renewal offer drafted again; it replaces the one above", await zoneOf(biz.id))}`);
    taskId = prior.id;
  } else {
    let held: string | null = null;
    taskId = await insertHeldTask(biz.id, {
      title: draft.title,
      description: [`To: ${contact!.name} (${to})`, `Document: ${letter.title}${letter.documentId ? ` (#${letter.documentId})` : ""}`, "", heldDraftsBlock([draft], "Renewal offer drafted", await zoneOf(biz.id))].join("\n"),
    }, [draft]).catch((e: unknown) => { held = failedWords(e); return null; });
    if (!taskId) return { say: `Your ${letter.templateName} is filled (${letter.pdfUrl}), but I could not hold the email: ${(held ?? "the database kept no row for it").slice(0, 300)}. Nothing was sent.` };
  }
  if (!taskId) return { say: `Your ${letter.templateName} is filled (${letter.pdfUrl}), but I could not hold the email. Nothing was sent.` };
  if (letter.documentId) { const tid = taskId, did = letter.documentId; await keepHeldDocument(biz.id, tid, did).catch((e) => logHeldDocumentNotKept(biz.id, tid, did, e)); }

  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: agentTypeFor("task_captured"),
    content: `Drafted a lease renewal offer to ${t.tenantName} on your own form: held for your approval, nothing sent.`,
    metadata: { link: "/task-queue", cta: "Open your list", taskId },
  } as never).catch((e) => backgroundWriteFailed("renewal offer drafted feed line", e));

  return {
    taskId,
    lines: [
      OFFER_WEIGHT,
      ...cautionLines(letter),
      "",
      `**To ${contact!.name}** (${to}), held, with your ${letter.templateName} attached (${letter.filledCount} of ${letter.total} blanks filled): ${letter.pdfUrl}`,
      `"${message}"`,
      "",
      `Nothing has been sent. It is held as #${taskId}${prior ? " and replaces the offer held there before, which will not go" : ""}. It waits for your yes, here in chat or under Waiting for you on Today.`,
      `It is NOT on file as offered: it has not gone.`,
      "",
      resultLine({ tenancyId: t.id, offeredOnFile: false }, [{ job: "change_a_record", kind: "tenancy", ids: { targetId: t.id }, args: { op: "renewal", patch: { status: "offered", ...(args.newRent ? { newRent: args.newRent } : {}) } } }]),
    ],
  };
}
