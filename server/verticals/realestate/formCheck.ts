/**
 * A FORM CHECK AT UPLOAD (Improvement 162; the realtor's session, 10-09: he learned what a form's blanks are
 * only from the first letter drafted on it, and a form whose blanks could not be named came back the same
 * every time).
 *
 * When a Word file becomes one of his forms, Claude reads it then: the tool that files it answers with the
 * form's own text, Claude names every blank and calls again, the names are looked at ON THE FORM ALONE (no deal
 * is needed: how a blank is named is right or wrong whatever is on file for it), and a name that cannot be
 * written comes back to Claude with the form's lines, in the same turn. When every name can be written the
 * blanks are kept on the form, with the time, and he is told three lists: what fills from a deal, what nothing
 * of a deal fits, and what is left as the form writes it.
 *
 * Which field a blank is, and whether a line is a blank at all, is Claude's reading. Nothing here reads a
 * form's words for meaning: the code finds the names Claude gave in the text, judges whether each can be
 * written where it stands, sorts what Claude placed, and says it.
 *
 * Tenancy notice forms are not in it: they are filled by their own path (tenancyLetter.ts).
 */
import { resultLine } from "../../sendResult";
import { safeZone } from "../../timezone";
import { AS_WRITTEN_SAID, FORM_LIST_TITLES, NOTHING_FITS_SAID, blankShown, formLists, lineOfBlank } from "../../../shared/formBlanks";
import { templateRow, writeTemplate } from "./entities/template";
import { storageGetBytes } from "../../storage";
import { fillDocx, findClauseBlocks, formBytes, formTextOf, isBareWord, letterheadText, placesToName, standingMarks, textOf, type NotTaken } from "../../templates/docx";
import { withLetterhead } from "./docWork";
import { blankEntry, fromRecords, OPTIONAL_BLANK, type MappedPlaceholder } from "../../templates/mapping";
import { heldMapLines, holdMapLines } from "../../_core/turnPayload";
import { BLANK_NAMING, NoBlanksPlaced, withLookAlikeRule } from "./blankAsk";
import { blankNameFor } from "./blankNames";
import { LEASE_FIELD_LABELS, PURCHASE_FIELD_LABELS } from "./dealTerms";
import { getDeal } from "./deals";
import { LETTER_FIELDS_SAID, letterBlankFieldsFor, OWN_NAME_SAID, blanksOfForm, generateLetter, namingSays, wholeNames, withPlacesToName, type Standing } from "./generate";
import { TENANCY_FIELD_LABELS, isTenancyTemplateKind, tenancyBlanks } from "./tenancyLetter";

/** How Claude says a line is a blank that none of the fields is: it stays as the form writes it until he says what it is. */
export const NOTHING_FITS = "nothing";


type FormRow = { id: number; name: string; kind: string; fileKey: string; fileName?: string; placeholders?: unknown };

/** The forms the check reads: every form filled from a deal. A tenancy notice form is filled by its own path. */
export const checkedAtUpload = (kind: string | null | undefined): boolean => !isTenancyTemplateKind(kind);

/** A form's text as Claude is given it: one line a paragraph, no empty line, whole (the desk's order 3, 10-13). `cut` is never set now. */
export function textForReading(text: string): { read: string; cut: boolean } {
  const whole = (text ?? "").split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim()).join("\n");
  return { read: whole, cut: false };
}

/**
 * The fields a blank can be placed on at upload: a deal's and the account's, left as written, or nothing of a
 * deal. Read when asked, never as this file loads: the module's files import each other in a ring.
 */
const fieldsOf = (): string[] => [...LETTER_FIELDS_SAID.filter((f) => f !== OWN_NAME_SAID), NOTHING_FITS];

/**
 * WHAT CLAUDE IS TOLD WHEN A FORM IS FILED AND NOT READ YET: the form's own text, and to name every blank now and
 * call again. One paragraph, so all of it stays Claude's (the loop keeps it from his reply). Pure.
 */
export function readFormNote(tpl: { id: number; name: string; kind?: string | null }, text: string): string {
  const { read } = textForReading(text);
  // AS DATA (2.10; desk 1dw): the form's text whole, its fields, and the typed shape each blank's entry takes (blankAsk.ts BLANK_NAMING);
  // naming every blank of it in one check is the next step. Whether to say anything to him meanwhile is no line here.
  if (!read) return resultLine({ form: { templateId: tpl.id, name: tpl.name, read: false } });
  return withLookAlikeRule(resultLine({ form: { templateId: tpl.id, name: tpl.name, text: read }, fields: (isTenancyTemplateKind(tpl.kind) ? Object.keys(TENANCY_FIELD_LABELS) : fieldsOf()), takes: { blanks: BLANK_NAMING } },
    [{ job: "change_a_record", kind: "template", ids: { targetId: tpl.id }, args: { op: "check" } }]));
}

/**
 * THE LOOK AT THE NAMES, ON THE FORM ALONE. The writer judges every named blank with a value or not
 * (docx.ts fillDocx), so the form is run through it with no value at all: what cannot be written where it stands
 * (notTaken), a name a value would replace whole, and every line that still shows one of the form's marks
 * outside a blank named with its line. The same three things a letter built on a deal shows (generateLetter),
 * with no deal. A blank nothing of a deal fits is judged too: it is placed later by the same name.
 */
export function namesOnForm(bytes: Buffer, placeholders: MappedPlaceholder[]): { notTaken: NotTaken[]; replacedWhole: string[]; standing: Standing[] } {
  const judged = placeholders.filter((p) => p.field !== OPTIONAL_BLANK);
  const filled = fillDocx(bytes, {}, findClauseBlocks(bytes), placeholders.map((p) => p.token), undefined,
    Object.fromEntries(judged.map((p) => [p.token, { part: p.part, everyPlace: p.everyPlace, ofRecord: fromRecords(p.field) }])));
  const notTaken = filled.notTaken ?? [];
  const marks = Array.from(new Set([
    ...placeholders.filter((p) => p.part && !isBareWord(p.part)).map((p) => p.part!),
    ...notTaken.filter((n) => n.why === "places" && !isBareWord(n.token)).map((n) => n.token),
  ]));
  // Every place the form leaves for a value is named before the blanks are kept (docx.ts placesToName, L109).
  // A place typed by hand or for signing is named, left empty on purpose: its mark is its own, never a place no line names (L174).
  const standing = withPlacesToName(marks.length ? standingMarks(formTextOf(filled.buffer), marks, placeholders.filter((p) => p.part || (p.fillKind && p.fillKind !== "deal")).map((p) => p.token)) : [], placesToName(filled.buffer, placeholders, OPTIONAL_BLANK));
  return { notTaken, replacedWhole: wholeNames(placeholders), standing };
}

/** What the account's own records fill, in his words; a term says itself by its plain name (blankNames.ts). */
const FROM_THE_RECORD: Record<string, string> = {
  $clientName: "your client on the deal",
  $otherPartyName: "the party across the table from your client",
  $recipientName: "who the letter is addressed to",
  $propertyAddress: "the property's address",
  $suite: "the deal's suite",
  $agentName: "your name, as it signs",
  $agentOfBusiness: "your name and firm, as it signs",
  $brokerName: "your firm",
  $agentAddress: "your firm's address, from your profile",
  $agentPhone: "your firm's phone, from your profile",
  $agentEmail: "your firm's email, from your profile",
  $today: "the date it is written",
  $otherAgency: "the other side's firm, when the listing states it",
  $asking: "the listing's asking, as on the deal",
  $listingType: "lease or sale, as the listing is",
};

/**
 * The terms that have no plain words of their own yet (blankNames.ts names the common ones), said the same way
 * as the rest of the list (the test lane, 10-09: "Exclusivity period" was the one line with a capital and no
 * plain words). Only for these lists; what a drafted letter calls a blank is not changed.
 */
const TERM_SAID: Record<string, string> = {
  optionRate: "the rent in the option period",
  lessorWork: "the work the landlord does",
  conditionOfPremises: "the condition the space is handed over in",
  annualIncrease: "the yearly increase in rent",
  assignment: "the assignment and subletting terms",
  equipment: "the equipment that comes with the space",
  titleAndSurvey: "the title and survey terms",
  closingCost: "who pays the closing costs",
  earnestMoneyIncreased: "the increased deposit",
  titleCompany: "the title company",
  exclusivityDays: "the exclusivity period, in days",
  commissionPaidBy: "who pays the commission",
  listingStarts: "the day the listing starts",
  listingEnds: "the day the listing ends",
  commission: "the commission and who pays it",
  offerExpires: "the day the offer expires",
};

/** What goes in a blank placed on this field, in his words. Pure. */
export function takesSaid(field: string, sale: boolean): string {
  if (field === "$landlordName") return sale ? "the seller" : "the landlord";
  return FROM_THE_RECORD[field]
    ?? blankNameFor(field, sale)?.say
    ?? TERM_SAID[field]
    ?? (PURCHASE_FIELD_LABELS as Record<string, string>)[field]
    ?? (LEASE_FIELD_LABELS as Record<string, string>)[field]
    ?? `the deal's "${field}"`;
}

/**
 * WHAT HE IS TOLD: how many blanks, then the three lists, each blank by the words of its own line, then how to
 * see it filled. A list with nothing in it is not shown. Pure.
 */
export function formCheckSaid(tpl: { name: string; kind: string }, placeholders: MappedPlaceholder[], opts?: { cut?: boolean }): string {
  const { fills, nothing, asWritten } = formLists(placeholders);
  const sale = tpl.kind === "loi_purchase";
  const n = fills.length + nothing.length;
  const lines: string[] = [`**I read your ${tpl.name}. It has ${n} blank${n === 1 ? "" : "s"}.**`];
  if (opts?.cut) lines.push("", "It is a long form: I read its first pages only, so blanks further in are not in these lists yet.");
  if (fills.length) lines.push("", `**${FORM_LIST_TITLES.fills}**`, ...fills.map((p) => `- ${blankShown(p)}: ${takesSaid(p.field!, sale)}`));
  if (nothing.length) lines.push("", `**${FORM_LIST_TITLES.nothing}**`, ...nothing.map((p) => `- ${blankShown(p)}`), NOTHING_FITS_SAID);
  if (asWritten.length) lines.push("", `**${FORM_LIST_TITLES.asWritten}**`, ...asWritten.map((p) => `- ${(p.label || p.token).trim()}`), AS_WRITTEN_SAID);
  // What he can see next is said as a fact, never as words for him to say (the owner's rule, audit D, 10-06:
  // noOwnerScriptInResults.test.ts; this line read 'Say "show me a sample on <a deal>"'). How a sample is made
  // is in the form's op check for Claude (entities/templateOps.ts).
  lines.push("", "A sample of it, filled from any of your deals, can be shown before anything is filed. Nothing is filed until you ask for a letter.");
  return lines.join("\n");
}

/**
 * THE MAP OF THIS CALL: the lines held from a refused check of this turn, with the lines Claude passes now laid over them (the owner 10-26,
 * setup speed: Claude resends only the lines put right, never the whole map). Pure but for the turn's held lines.
 */
function withHeldLines(templateId: number, blanks: unknown): unknown {
  const held = heldMapLines(templateId);
  return held && blanks && typeof blanks === "object" && !Array.isArray(blanks) ? { ...held, ...(blanks as Record<string, unknown>) } : blanks;
}

/**
 * THE LINES OF A REFUSED MAP THAT PASSED, held for the turn: every line given but those refused by their own text (a blank the form does not
 * hold, a field that is none, a name that cannot be written or replaces words of the form). Lines compared as text, spacing aside. Pure.
 */
export function linesThatPassed(given: Record<string, unknown>, refused: { blanks: string[]; fields: string[]; tokens: string[] }): Record<string, unknown> {
  // parse-only: map keys and form tokens compared as text, runs of spacing aside
  const flat = (x: string) => x.split(/\s+/).filter(Boolean).join(" ");
  const off = new Set([...refused.blanks, ...refused.tokens].map(flat));
  return Object.fromEntries(Object.entries(given).filter(([k, v]) => !off.has(flat(k)) && !refused.fields.includes(String(blankEntry(v)?.field ?? "")))); // parse-only: typed field keys the map named
}

/** The page's lines that still show a mark no refused name already lists, each line once, the letterhead aside (as namingSays lists them). Pure. */
function oneLineEach(naming: { notTaken: NotTaken[]; standing: Standing[] }): string[] {
  const told = new Set(naming.notTaken.map((n) => n.token));
  // Quoted as words of the form Claude can name it by: a long line's "…" where words were left off is not on the form.
  return Array.from(new Set(naming.standing.filter((st) => !told.has(st.mark) && st.where !== "letterhead").map((st) => st.line.split("…").join("").trim())));
}

/**
 * THE CHECK ITSELF, with the blanks Claude named: found on the form, looked at, and kept only when every name
 * can be written. `ask` is a paragraph for Claude alone (nothing is kept, and it names them again in the same
 * turn); `said` is what he is told. With no blanks passed, the form's text is given to be read.
 * A REFUSED CHECK NAMES EACH LINE THAT FAILED AND WHY, ONE TO A LINE, AND HOLDS THE REST FOR THE TURN (the owner 10-26, setup speed): Claude
 * passes only those lines put right (withHeldLines), never the whole map again.
 */
export async function checkForm(businessId: number, tpl: FormRow, blanksNow: unknown): Promise<{ ask: string } | { said: string; placeholders: MappedPlaceholder[] }> {
  const blanks = withHeldLines(tpl.id, blanksNow);
  // Read as its blanks are (docx.ts formBytes): an empty value cell is a blank too.
  const bytes = formBytes(await storageGetBytes(tpl.fileKey));
  // The form's whole text: a blank that stands only in its header or footer is found here and counted (docx.ts formTextOf).
  const text = formTextOf(bytes);
  // A blank goes only on a field a deal of the kind this form is filed as can save (generate.ts letterBlankFieldsFor, bug 11-02 b).
  const onForm = blanksOfForm(text, (Array.isArray(tpl.placeholders) ? tpl.placeholders : []) as MappedPlaceholder[], blanks, [...letterBlankFieldsFor(tpl.kind), NOTHING_FITS]);
  // Read by Claude with the header and footer said first and marked as what they are (docWork.ts withLetterhead).
  if (!onForm.blankMap) return { ask: readFormNote(tpl, withLetterhead(textOf(bytes), letterheadText(bytes))) };
  // Nothing of a deal fits it: a blank with no field, kept under the name Claude gave it.
  const placeholders = onForm.placeholders.map((p) => (p.field === NOTHING_FITS ? { ...p, field: null } : p));
  const q = (s: string) => `"${s}"`;
  const given = blanks && typeof blanks === "object" && !Array.isArray(blanks) ? blanks as Record<string, unknown> : {};
  const naming = namesOnForm(bytes, placeholders);
  const says = [
    ...onForm.blankMap.unknownBlanks.map((b) => `${q(b)}: the form does not hold it as written`),
    // parse-only: the fields the map named that are none of ours, back to the lines that named them
    ...Object.entries(given).filter(([, v]) => onForm.blankMap!.unknownFields.includes(String(blankEntry(v)?.field ?? ""))).map(([k, v]) => `${q(k)}: ${q(String(blankEntry(v)?.field))} is none of the fields; a blank none of them is, is placed on ${NOTHING_FITS}`),
    ...naming.notTaken.flatMap((n) => namingSays({ notTaken: [n] })),
    ...oneLineEach(naming).map((line) => `${q(line)}: still shows a mark of the form that no line of the map names`),
    ...namingSays({ standing: naming.standing.filter((st) => st.where === "letterhead"), replacedWhole: naming.replacedWhole }),
  ];
  if (says.length) {
    const kept = linesThatPassed(given, { blanks: onForm.blankMap.unknownBlanks, fields: onForm.blankMap.unknownFields, tokens: [...naming.notTaken.map((n) => n.token), ...naming.replacedWhole] });
    holdMapLines(tpl.id, kept);
    const n = Object.keys(kept).length;
    const unnamed = oneLineEach(naming).length ? ` A line that still shows a mark is named with words of its own line and the part the value replaces (a label alone on its line, as written, with its field); one that is to stay as the form writes it, the same way on ${OPTIONAL_BLANK}.` : "";
    return { ask: withLookAlikeRule(resultLine({ notKept: { templateId: tpl.id }, failed: says, ...(unnamed ? { stillMarked: true } : {}), held: n, takes: { blanks: BLANK_NAMING } }, [{ job: "change_a_record", kind: "template", ids: { targetId: tpl.id }, args: { op: "check", only: "failed" } }])) };
  }
  holdMapLines(tpl.id, null);
  await writeTemplate(businessId, tpl.id, { placeholders, checkedAt: new Date() } as never);
  console.log(`[form-check] biz=${businessId} template #${tpl.id}: ${placeholders.length} named, kept`);
  return { said: formCheckSaid(tpl, placeholders, { cut: textForReading(text).cut }), placeholders };
}

/**
 * A TENANCY FORM'S BLANKS, AS CLAUDE NAMED THEM, KEPT AND MARKED READ (the test lane's retest, 10-15: "Read it now" on a
 * default notice answered "No new name came with it" and the form stayed "not read yet"). Each blank to a tenancy field
 * (tenancyLetter.ts tenancyBlanks); a named blank on no field is asked again of Claude and nothing is kept.
 */
export async function placeTenancyBlanks(businessId: number, tpl: FormRow, blanks: unknown): Promise<{ ask: string } | { said: string; placeholders: MappedPlaceholder[] }> {
  const bytes = formBytes(await storageGetBytes(tpl.fileKey));
  const all = tenancyBlanks(textOf(bytes), (Array.isArray(tpl.placeholders) ? tpl.placeholders : []) as MappedPlaceholder[], blanks);
  const off = all.filter((p) => !p.field);
  if (off.length) {
    return { ask: withLookAlikeRule(resultLine({ notKept: { templateId: tpl.id }, onNoField: off.map((p) => p.token), fields: Object.keys(TENANCY_FIELD_LABELS), takes: { blanks: BLANK_NAMING } }, [{ job: "change_a_record", kind: "template", ids: { targetId: tpl.id }, args: { op: "check" } }])) };
  }
  const placeholders = all.map(({ why: _why, ...p }) => p);
  await writeTemplate(businessId, tpl.id, { placeholders, checkedAt: new Date() } as never);
  console.log(`[form-check] biz=${businessId} template #${tpl.id}: ${placeholders.length} tenancy blanks named, kept`);
  const own = placeholders.filter((p) => p.field !== "leaveBlank").length;
  return { said: `Read your ${tpl.name}: ${placeholders.length} blank${placeholders.length === 1 ? "" : "s"}, ${own} that fill${own === 1 ? "s" : ""} from the tenancy.`, placeholders };
}

/**
 * THE BLANKS STILL BLANK, ONE LINE OF THE FORM ONCE (the realtor's #3749, 10-15: "two versions of the Commissions line
 * show up"; the form has it once, with two blanks in it, and each blank was listed by its own line). Blanks standing in
 * one line of the form are said together under that line, with how many; a blank alone in its line as before. Where a
 * blank stands is found as text (its token and the words before it on the form), nothing is read for meaning. Pure.
 */
export function stillBlankSaid(missing: Array<{ token: string; rowLabel?: string; label?: string; part?: string }>, formText: string): string[] {
  const lines = formText.split("\n").map((l) => l.trim()).filter(Boolean);
  const lineOf = (p: { token: string; rowLabel?: string }) => lineOfBlank(p, lines);
  const byLine = new Map<string, typeof missing>();
  const alone: typeof missing = [];
  for (const p of missing) {
    const at = lineOf(p);
    if (at) byLine.set(at, [...(byLine.get(at) ?? []), p]); else alone.push(p);
  }
  return [
    // parse-only: whitespace
    ...Array.from(byLine.entries()).map(([line, ps]) => (ps.length > 1 ? `${line.replace(/\s+/g, " ")} (${ps.length} blanks in this line)` : blankShown(ps[0] as never))),
    ...alone.map((p) => blankShown(p as never)),
  ];
}

/**
 * "SHOW ME A SAMPLE ON <A DEAL>": the letter built once in memory from that deal, nothing stored and nothing
 * filed (generateLetter's dryRun), and each line of the form that changes shown as it would read, whole (rule 1: a
 * line was cut at 220 characters, and the Other line lost the terms put under it). The page's own text before and
 * after, compared line by line; the blanks the deal has nothing for are named under it, each line once; the agreed
 * terms the form has no line for are said, with where they go; and for Claude, each filled blank in its own line.
 */
export async function formSample(businessId: number, tpl: FormRow, dealId: number): Promise<string> {
  const deal = await getDeal(businessId, dealId);
  if (!deal) return `There is no deal #${dealId}. Nothing was made.\n${resultLine({ noDeal: { dealId }, missing: ["sampleDealId"] })}`;
  let out: Awaited<ReturnType<typeof generateLetter>>;
  try {
    out = await generateLetter(businessId, { dealId, templateId: tpl.id, dryRun: true },
      { fileKey: tpl.fileKey, fileName: tpl.fileName ?? "", placeholders: (Array.isArray(tpl.placeholders) ? tpl.placeholders : []) as MappedPlaceholder[] });
  } catch (e) {
    if (e instanceof NoBlanksPlaced) return readFormNote(tpl, await storageGetBytes(tpl.fileKey).then((b) => withLetterhead(textOf(formBytes(b)), letterheadText(b))));
    throw e;
  }
  const formWords = formTextOf(formBytes(await storageGetBytes(tpl.fileKey)));
  const before = new Set(formWords.split("\n").map((l) => l.trim()));
  const changed = formTextOf(out.buffer).split("\n").map((l) => l.trim()).filter((l) => l && !before.has(l));
  const blank = stillBlankSaid(out.missing, formWords);
  const terms = (l: string[]) => l.map((x) => x.split(":")[0].toLowerCase()).join(", ");
  const lines = [`**A sample of your ${tpl.name} on ${deal.title}. Nothing is filed.**`];
  if (changed.length) lines.push("", "Each line that changes, as it would read:", ...changed.map((l) => `- ${l}`));
  else lines.push("", "No line of the form changes from this deal: nothing on it fills a blank yet.");
  if (blank.length) lines.push("", `**Still blank on this deal:** ${blank.join("; ")}.`);
  // AGREED TERMS WITH NO LINE ON THE FORM ARE SAID, WITH WHERE THEY GO (the realtor's #3749: free rent and the yearly
  // increases "don't show up anywhere in the preview").
  if (out.placedInOther?.length) lines.push("", `No blank of your form is placed on ${terms(out.placedInOther)}, so ${out.placedInOther.length === 1 ? "it goes" : "they go"} under Other: ${out.placedInOther.join("; ")}.`);
  if (out.addedTerms?.length) lines.push("", `No blank of your form is placed on ${terms(out.addedTerms)} or on an Other line, so ${out.addedTerms.length === 1 ? "it goes" : "they go"} on an added "Additional terms" line after the last term: ${out.addedTerms.join("; ")}.`);
  if (out.notOnLetter?.length) lines.push("", `**Not on the letter:** ${out.notOnLetter.join("; ")}. No blank of your form is placed on ${out.notOnLetter.length === 1 ? "it" : "them"}.`);
  lines.push("", "Ask for the letter when you want it drafted and filed.");
  // FOR CLAUDE: each filled blank in its own line (the tenant letters' rule, stable-2026-10-15-8), so a word the form
  // already prints beside a blank ("Term: [5 years] Years") is seen and placed again; and who the deal addresses.
  // AS DATA (2.10): each filled blank's line as it reads, and who the deal addresses, with the check of the form as the next step.
  const forYou = out.aroundBlanks?.length || out.recipientOnDeal ? [resultLine({ ...(out.aroundBlanks?.length ? { aroundBlanks: out.aroundBlanks } : {}), ...(out.recipientOnDeal ? { recipientOnDeal: out.recipientOnDeal } : {}), takes: { blanks: BLANK_NAMING } }, [{ job: "change_a_record", kind: "template", ids: { targetId: tpl.id }, args: { op: "check" } }])] : [];
  return lines.join("\n") + (forYou.length ? `\n${forYou[0]}` : "");
}

/**
 * A FORM ADDED ON THE FORMS PAGE HAS NO CONVERSATION TO BE READ IN, so it is read in one unattended Claude turn
 * through the same loop and the same door as in chat: the turn is given the form's text, names the blanks with the form's
 * op check (change_record kind template op check), and a name that cannot be written comes back to it there, as it does in
 * chat. That one op is all the turn may run. Nothing is written in his chat. Under the test runner no turn starts unless a
 * test gives its own, so no upload in a test reaches a model.
 */
type FormTurn = (biz: { id: number; name: string; timezone?: string | null }, instruction: string) => Promise<unknown>;
const unattendedFormTurn: FormTurn = async (biz, instruction) => {
  const [{ runToolLoop }, { moduleById }, { withUsage }, { CHANGE_RECORD, execChangeRecord, opRun }, { kindsFor }] = await Promise.all([
    import("../../chatRouter"), import("../registry"), import("../../_core/usageScope"), import("../../records/change"), import("../../records/registry"),
  ]);
  const mod = moduleById("realestate");
  return withUsage({ businessId: biz.id, feature: "forms", purpose: "form_check" }, () => runToolLoop({
    biz: { id: biz.id, name: biz.name }, module: mod as never, message: instruction, freshThread: true, heldFor: null,
    tz: safeZone(biz.timezone), onlyTools: [CHANGE_RECORD],
    run: async ({ tool, args }) => {
      // Only the run this turn names (opRun, as every unattended turn names its own): kind template, op check.
      if (tool !== CHANGE_RECORD || opRun(String(args.kind ?? ""), String(args.op ?? "")) !== opRun("template", "check")) return { text: "Not run: this step only names the form's blanks." };
      const out = await execChangeRecord(biz.id, args as never, instruction, kindsFor(mod as never));
      return { text: "via" in out ? "Not run: this step only names the form's blanks." : out.text };
    },
  }));
};
let formTurn: FormTurn | null = process.env.VITEST ? null : unattendedFormTurn;

/** What the unattended turn is asked: this form, its blanks, nothing else. Pure. */
export function formInstruction(tpl: { id: number; name: string; kind?: string | null }, text: string): string {
  return `The owner just added his Word form on the Forms page. Nobody is in this conversation: name its blanks and stop. ${readFormNote(tpl, text)}`;
}

/**
 * The read itself, awaited by the upload: the form's blanks as they stand after the turn, and whether the check
 * kept them. Not checked when no turn ran, or the turn ended with a name still not put right: the form is on
 * file either way, and its blanks are then placed when it is first filled, as before.
 */
export async function readFormAtUpload(biz: { id: number; name: string; timezone?: string | null }, templateId: number): Promise<{ placeholders: MappedPlaceholder[]; checked: boolean; kind?: string }> {
  const one = () => templateRow(biz.id, templateId);
  const tpl = await one();
  const turn = formTurn;
  if (!tpl || !turn) return { placeholders: [], checked: false };
  await turn(biz, formInstruction(tpl, await storageGetBytes(tpl.fileKey).then((b) => withLetterhead(textOf(b), letterheadText(b)))));
  const after = await one();
  return { placeholders: after?.placeholders ?? [], checked: !!after?.checkedAt, kind: tpl.kind };
}
