/**
 * The buy side, from chat: read their OM, compare two, re-run the numbers, draft the
 * offer, mark a deal off-market.
 *
 * Everything follows the sell side's shape. The document is FOUND, not asked for (the
 * way scoreWork finds the latest export). Every figure in a reply is the memorandum's
 * own, as Claude read it off the file, or arithmetic on it (omRead.ts). Every owner assumption is
 * Claude's typed kind and number (rerun.ts). The offer reuses the deal + terms + template machinery exactly as
 * execDraftLoi does. And every reply says plainly what could not be known.
 */
import { addFiledPaperCard } from "./filedPaper";
import { DOCUMENTS_WHERE, FORMS_WHERE } from "../../../shared/newDocument";
import { formText, pickTemplate, placedOn, templatesOf } from "./docWork";
import { formKindAsk, formSaid } from "./kindFits";
import { getBusinessDocumentOf, getBusinessDocumentStarts, getDeliverablesByBusinessId } from "../../db";
import { fileDocument, readDocumentValues } from "./documentValues";
import { humanTerm } from "./dealTerms";
import { storagePut } from "../../storage";
import { ENV } from "../../_core/env";
import type { MappedPlaceholder } from "../../templates/mapping";
import { namesOnList } from "./blankNames";
import { wroteOnDeal } from "./lastList";
import { getDeal } from "./deals";
import { draftedLine, fillLetter, moreWordsLine, generateLetter, letterheadSaid, unmatchedSays, writerSays } from "./generate";
import { addTurnStated } from "../../_core/turnPayload";
import { MapNotConfirmed, NoBlanksPlaced, BLANK_NAMING } from "./blankAsk";
import { resultText } from "../../sendResult";
import { formDocumentTitle, dealOfCallLoosely } from "./loiWork";
import { claimsArg, compareOms, critiqueOm, OM_FIGURES, type OmClaims } from "./omRead";
import { assumptionsArg, rerunOm } from "./rerun";
import { dealIsOffMarket } from "./offMarket";
import type { OmComparisonSections, OmCritiqueSections } from "./buyRender";
import { documentSlug } from "./docSlug";


type Biz = { id: number; name: string };

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// ─── Finding the memorandum ─────────────────────────────────────────────────────

export type OmDocument = { id?: number; fileName: string; text: string; claims: OmClaims; /** Figures Claude passed that were refused, named. */ refused: string[] };
/** An uploaded document by its id and name only: nothing in its text is read to list it. */
export type OmEntry = { id: number; fileName: string };

/**
 * Every uploaded document, newest first, by id and name (the owner, 10-05). Which one is the
 * memorandum is Claude's: it reads the file in the turn and passes its id (memorandumId). No
 * word in a file's text ("offering memorandum") decides it any more; only the document Claude
 * names by id is opened, and its figures read from its whole text.
 */
export async function omDocuments(businessId: number): Promise<OmEntry[]> {
  // A failed read throws: never "no offering memorandum on file".
  const docs = await getBusinessDocumentStarts(businessId, 1);
  return docs.map((d) => ({ id: d.id, fileName: d.fileName ?? `document #${d.id}` }));
}

/**
 * The one document Claude named, opened whole, with the figures Claude read off it (claimsArg:
 * as passed, shape checked; the owner, 10-05).
 */
export async function openOm(businessId: number, entry: OmEntry, claims: unknown): Promise<OmDocument | null> {
  const text = (await getBusinessDocumentOf(businessId, entry.id))?.extractedText ?? "";
  if (!text.trim()) return null;
  return { id: entry.id, fileName: entry.fileName, text, ...claimsArg(claims, text) };
}

/** No figure Claude passed: nothing is made, and what to pass is said. */
const hasFigures = (d: OmDocument) => OM_FIGURES.some((k) => d.claims[k]);
const noFigures = (d: OmDocument) =>
  `Nothing was made from #${d.id} ${d.fileName}: read it and pass the figures it prints as claims, each with its words as printed.`
  + (d.refused.length ? ` Not kept: ${d.refused.join("; ")}.` : "");

/** A name or a file name as plain lowercase words: "845-cutting-om.txt" is "845 cutting om txt". */
const wordsOf = (s: string): string[] =>
  // parse-only: search over stored names; returns candidates with ids, never picks
  (s ?? "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);

/**
 * The documents whose file names carry the name Claude passed (Improvement 34). Only the
 * argument's words are searched for, in file names, never in a file's text.
 *
 * A word counts when it is four letters or more, or a number of three digits or more (an
 * address: "845"). The file whose name carries the most of them wins; a tie is a question.
 */
export function pickNamedOm(docs: OmEntry[], name: string): { found: OmEntry } | { ask: string } | { none: true } {
  // parse-only: search over stored names; returns candidates with ids, never picks
  const wanted = Array.from(new Set(wordsOf(name).filter((w) => w.length > 3 || /^\d{3,}$/.test(w))));
  if (!wanted.length) return { none: true };
  const scored = docs.map((d) => {
    const handle = new Set(wordsOf(d.fileName));
    return { d, score: wanted.filter((w) => handle.has(w)).length };
  });
  const best = Math.max(0, ...scored.map((x) => x.score));
  if (!best) return { none: true };
  const winners = scored.filter((x) => x.score === best);
  if (winners.length === 1) return { found: winners[0].d };
  return { ask: `Which memorandum do you mean: ${winners.map((w) => `#${w.d.id} ${w.d.fileName}`).join(" or ")}?` };
}

/**
 * The memorandum for a tool: the document Claude named by its #id (Improvement 33, group 5).
 * A name only narrows the documents SHOWN, with their ids; nothing is made until one is named
 * by id.
 */
export function omFor(docs: OmEntry[], name: unknown, id?: unknown, lead?: string): { entry: OmEntry } | { reply: string } {
  const list = (lead: string, shown: OmEntry[]) =>
    [lead, ...shown.map((d) => `- #${d.id} ${d.fileName}`)].join("\n");
  if (id != null && String(id).trim()) {
    // parse-only: our own "#n" id form
    const want = Number(String(id).trim().replace(/^#/, ""));
    const entry = docs.find((d) => d.id === want);
    // parse-only: our own "#n" id form, echoed back
    return entry ? { entry } : { reply: list(`There is no memorandum #${String(id).replace(/^#/, "").trim()}. Nothing was made. On file:`, docs) };
  }
  const named = typeof name === "string" ? name.trim() : "";
  const hit = named ? pickNamedOm(docs, named) : null;
  const shown = hit && "found" in hit ? [hit.found] : docs;
  return { reply: list(lead ?? (shown.length === 1 ? "Is it this memorandum? Nothing is made yet; pass its id." : "Which memorandum? Nothing is made yet; pass its id."), shown) };
}

/** omFor, then the named document opened; a document with no readable text is said. */
async function omOpened(businessId: number, docs: OmEntry[], name: unknown, id: unknown, claims: unknown, /** Fill figures the call left out from the review filed of this file (#3561). */ fromKept = false): Promise<{ doc: OmDocument } | { reply: string }> {
  const picked = omFor(docs, name, id);
  if ("reply" in picked) return picked;
  const doc = await openOm(businessId, picked.entry, claims);
  if (!doc) return { reply: `#${picked.entry.id} ${picked.entry.fileName} has no text I can read. Nothing was made.` };
  if (fromKept) {
    const kept = await keptClaims(businessId, doc.fileName);
    if (kept) for (const [k, v] of Object.entries(kept)) if (v != null && (doc.claims as Record<string, unknown>)[k] == null) (doc.claims as Record<string, unknown>)[k] = v;
  }
  return hasFigures(doc) ? { doc } : { reply: noFigures(doc) };
}

/**
 * THE FIGURES A REVIEW READ, KEPT WITH IT (the tester's account, 10-13, #3561: "re-run it at 7 percent vacancy" ran four
 * times and could not, because the memorandum's gross income was in no call: each call works from what Claude passes,
 * and read_om kept nothing). The newest review filed of this file, its figures as read then. Null when none was kept.
 */
async function keptClaims(businessId: number, fileName: string): Promise<Record<string, unknown> | null> {
  const reviews = await reviewsOf(businessId, fileName);
  return (reviews.find((r) => r.claims)?.claims as Record<string, unknown> | undefined) ?? null;
}

/** Whether this file has a review filed only before figures were kept with reviews (#3561). */
async function reviewedBeforeKept(businessId: number, fileName: string): Promise<boolean> {
  const reviews = await reviewsOf(businessId, fileName);
  return reviews.length > 0 && !reviews.some((r) => r.claims);
}

/** The memorandum reviews filed of this file, newest first, each with the figures it read (its typed claim rows). */
async function reviewsOf(businessId: number, fileName: string): Promise<Array<{ id: number; claims: OmClaims | null }>> {
  const rows = (await getDeliverablesByBusinessId(businessId)).filter((r) => r.kind === "om_critique");
  const values = await readDocumentValues(businessId, rows.map((r) => r.id), ["omReview"]);
  return rows.filter((r) => values.get(r.id)?.omReview?.sourceFileName === fileName)
    .sort((a, b) => b.id - a.id)
    .map((r) => ({ id: r.id, claims: values.get(r.id)?.omReview?.claims ?? null }));
}

const NO_OM =
  "I do not have an offering memorandum on file. Drop the seller's OM in the chat and ask me again.";

// ─── read_om ────────────────────────────────────────────────────────────────────

export async function execReadOm(biz: Biz, args: Record<string, unknown>, _said = ""): Promise<string> {
  const docs = await omDocuments(biz.id);
  if (!docs.length) return NO_OM;
  const picked = await omOpened(biz.id, docs, args.memorandum, args.memorandumId, args.claims);
  if ("reply" in picked) return picked.reply;
  const doc = picked.doc;

  const critique = critiqueOm(doc.claims);
  // His own day (entities/hisDay.ts daySaidOf; the desk's ruling 11-02); none with no time zone on file, and the review says no day.
  const preparedOn = await (await import("../../entities/hisDay")).daySaidOf(biz.id);
  const sections: OmCritiqueSections = {
    title: critique.title, sourceFile: doc.fileName,
    rows: critique.rows, disagreements: critique.disagreements, questions: critique.questions,
    preparedOn,
  };

  let filed = false;
  /** What the filed review holds, read back from its stored rows (rule 5): each figure kept, and each read that is not. */
  let keptSaid = "";
  const title = `Memorandum review: ${critique.title}`;
  try {
    // Filed once (Bug 304): a run started again after a restart cut the first one just after it
    // filed, and the same review, worked out from the same file, was filed a second time.
    if (await filedJustNow(biz.id, "om_critique", title, { sourceFileName: doc.fileName })) filed = true;
    else {
      const row = await fileDocument({
        businessId: biz.id, kind: "om_critique", title, status: "ready", sections,
        slug: documentSlug("om_critique", title),
      }, { omReview: { sourceFileName: doc.fileName, claims: doc.claims } });
      keptSaid = await omKeptSaid(biz.id, row.id, doc.claims).catch((e) => {
        console.error(`[read_om] biz=${biz.id} review #${row.id}: its figures could not be read back: ${(e as Error)?.message ?? e}`);
        return "What it keeps could not be read back just now.";
      });
    }
    filed = true;
  } catch { /* the reply below still carries the findings */ }

  const agrees = critique.rows.filter(r => r.verdict === "agrees");
  const lines = [
    `**Read ${doc.fileName}: ${critique.title}.** Their figures, checked against each other. No market data was used; everything below is the memorandum's own numbers or arithmetic on them.`,
    "",
  ];
  if (agrees.length) {
    lines.push(`Checks out: ${agrees.map(r => r.note).join(" ")}`);
  }
  if (critique.disagreements.length) {
    lines.push("", "**Does not reconcile:**");
    lines.push(...critique.disagreements.map(d => `- ${d}`));
  } else {
    lines.push("", "Everything the document makes checkable reconciles with itself.");
  }
  const computedRows = critique.rows.filter(r => r.verdict === "computed");
  if (computedRows.length) {
    lines.push("", `For reference: ${computedRows.map(r => r.note).join(" ")}`);
  }
  if (critique.questions.length) {
    lines.push("", "**What to ask before an offer**: claims the document cannot support from inside itself:");
    lines.push(...critique.questions.map(q => `- ${q}`));
  }
  lines.push(
    "",
    filed
      ? `The full review is in ${DOCUMENTS_WHERE} as "${title}".${keptSaid ? ` ${keptSaid}` : ""} Nothing has been sent.`
      : "I could not file the review document just now, but the findings above stand.",
  );
  return lines.join("\n");
}

/**
 * THE FIGURES THE FILED REVIEW HOLDS, READ BACK FROM ITS STORED ROWS (the owner's lifecycle rule 5, 10-20): each figure of the
 * claim's contract (OM_CLAIM_FIGURES) the read passed, as the review keeps it; one passed and not kept is named. "" when it
 * holds none and none was passed. Throws when it cannot be read (the reply then says nothing of what is kept).
 */
async function omKeptSaid(businessId: number, deliverableId: number, given: OmClaims): Promise<string> {
  const { valuesOf } = await import("./documentValues");
  const { OM_CLAIM_FIGURES, OM_FIGURE_NAMES } = await import("./entities/documentParts");
  const back = (await valuesOf(businessId, deliverableId, ["omReview"])).omReview?.claims as OmClaims | undefined;
  const kept = OM_FIGURE_NAMES.filter((k) => back?.[k] != null);
  const lost = OM_FIGURE_NAMES.filter((k) => given[k] != null && (back?.[k] == null || back[k]!.value !== given[k]!.value));
  const said = (k: (typeof OM_FIGURE_NAMES)[number]) => `${OM_CLAIM_FIGURES[k].what} ${back?.[k]?.raw ?? ""}`.trim();
  return [kept.length ? `Kept in it, as read back: ${kept.map(said).join("; ")}.` : "",
    lost.length ? `Not kept in it as read: ${lost.map((k) => OM_CLAIM_FIGURES[k].what).join(", ")}.` : ""].filter(Boolean).join(" ");
}

// ─── compare_buildings ──────────────────────────────────────────────────────────

export async function execCompareBuildings(biz: Biz, args: Record<string, unknown>, _said = ""): Promise<string> {
  const docs = await omDocuments(biz.id);
  if (!docs.length) return NO_OM;
  if (docs.length < 2) {
    return `I only have one memorandum on file (${docs[0].fileName}). Drop the second one in the chat and I will put them side by side.`;
  }

  // The memoranda Claude named (Improvement 34). Two named are the two sides; one named
  // anchors one side and the other is the newest of the rest; none named compares the two
  // newest, which are the two the owner is looking at.
  // The two Claude names by id (Improvement 33, group 5); names only narrow the ones shown.
  const ids = (Array.isArray(args.memorandumIds) ? args.memorandumIds : []).slice(0, 2);
  const names = (Array.isArray(args.memoranda) ? args.memoranda : [])
    .filter((n): n is string => typeof n === "string" && !!n.trim()).slice(0, 2);
  if (ids.length < 2) {
    const shown = omFor(docs, "", undefined, "Which two go side by side? Nothing is made yet; pass both ids.");
    return "reply" in shown ? shown.reply : "";
  }
  const entries: OmEntry[] = [];
  for (const id of ids) {
    const picked = omFor(docs, "", id);
    if ("reply" in picked) return picked.reply;
    entries.push(picked.entry);
  }
  if (entries[0].id === entries[1].id) {
    return `Both of those are #${entries[0].id} ${entries[0].fileName}. Which other memorandum should it go against? On file: ${docs.map((d) => `#${d.id} ${d.fileName}`).join("; ")}.`;
  }
  // The figures Claude read off each, in the order of the ids.
  const given = Array.isArray(args.claims) ? args.claims : [];
  const named: OmDocument[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const doc = await openOm(biz.id, entry, given[i]);
    if (!doc) return `#${entry.id} ${entry.fileName} has no text I can read. Nothing was made.`;
    // THE FIGURES ITS REVIEW READ FILL WHAT THE CALL LEFT OUT (the tester's account, 10-13, #3562: the side by side said
    // it could not pull figures from a memorandum the first reply had just tabled). As the re-run does (#3561).
    const kept = await keptClaims(biz.id, doc.fileName);
    if (kept) for (const [k, v] of Object.entries(kept)) if (v != null && (doc.claims as Record<string, unknown>)[k] == null) (doc.claims as Record<string, unknown>)[k] = v;
    if (!hasFigures(doc)) {
      return (await reviewedBeforeKept(biz.id, doc.fileName))
        ? `${doc.claims.title ?? doc.fileName} was read before its figures were kept; read it again and I will put the two side by side.`
        : noFigures(doc);
    }
    named.push(doc);
  }
  const [a, b] = named;

  const nameOf = (d: OmDocument) => d.claims.title ?? d.fileName;
  const rows = compareOms(
    { name: nameOf(a), claims: a.claims },
    { name: nameOf(b), claims: b.claims },
  );

  // His own day (entities/hisDay.ts daySaidOf; the desk's ruling 11-02); none with no time zone on file, and the review says no day.
  const preparedOn = await (await import("../../entities/hisDay")).daySaidOf(biz.id);
  const title = `Side by side: ${nameOf(a)} against ${nameOf(b)}`;
  const sections: OmComparisonSections = {
    title, aName: nameOf(a), bName: nameOf(b), aSource: a.fileName, bSource: b.fileName,
    rows, preparedOn,
  };
  let filed = false;
  try {
    // Filed once (Bug 304), as the memorandum review is.
    if (await filedJustNow(biz.id, "om_comparison", title, { sourceFileName: a.fileName, comparedFileName: b.fileName })) filed = true;
    else await fileDocument({
      businessId: biz.id, kind: "om_comparison", title, status: "ready", sections,
      slug: documentSlug("om_comparison", title),
    }, { omReview: { sourceFileName: a.fileName, comparedFileName: b.fileName } });
    filed = true;
  } catch { /* reply still carries the table */ }

  // Only where one states it and the other does not (the test lane on e6c1d91d, 10-13: a row stated by neither was
  // counted as one side being quiet). A row neither states is said apart.
  const unknownCount = rows.filter(r => (r.a === "not stated") !== (r.b === "not stated")).length;
  // resolver-ok: a comparison row's label for display
  const neither = rows.filter(r => r.a === "not stated" && r.b === "not stated").map((r) => r.label.toLowerCase());
  const lines = [
    `**Compared ${nameOf(a)} against ${nameOf(b)}**, per square foot where both state a size, so the different building sizes compare honestly.`,
    "",
    ...rows.map(r => `- ${r.label}: ${r.a} vs ${r.b}${r.computed ? " (computed from their own figures)" : ""}`),
  ];
  if (unknownCount) {
    lines.push(
      "",
      `${unknownCount} row${unknownCount === 1 ? "" : "s"} show${unknownCount === 1 ? "s" : ""} "not stated" where one memorandum gives a figure the other does not. I do not estimate the gap. Ask the quiet one for the missing figure.`,
    );
  }
  if (neither.length) lines.push("", `Neither memorandum states ${neither.join(", ")}.`);
  lines.push(
    "",
    filed
      ? `The side-by-side is in ${DOCUMENTS_WHERE} as "${title}". Nothing has been sent.`
      : "I could not file the comparison document just now, but the table above stands.",
  );
  return lines.join("\n");
}

// ─── the re-run (calculate om_rerun) ──────────────────────────────────────────────────────────────

export async function execRerunNumbers(biz: Biz, args: Record<string, unknown>, said: string): Promise<string> {
  const docs = await omDocuments(biz.id);
  if (!docs.length) return NO_OM;
  const picked = await omOpened(biz.id, docs, args.memorandum, args.memorandumId, args.claims, true);
  if ("reply" in picked) return picked.reply;
  const doc = picked.doc;

  const { assumptions, dropped } = assumptionsArg(args.assumptions);
  void said;
  if (!assumptions.length) {
    return [
      "No assumption was passed, so nothing was recomputed.",
      ...(dropped.length ? [`I dropped ${dropped.join(", ")}.`] : []),
    ].join("\n");
  }

  const result = rerunOm(doc.claims, assumptions);
  const name = doc.claims.title ?? doc.fileName;

  // A FIGURE MISSING BECAUSE ITS REVIEW CAME BEFORE FIGURES WERE KEPT IS SAID AS THAT (the desk, 10-13, #3561).
  const older = result.refusals.length ? await reviewedBeforeKept(biz.id, doc.fileName) : false;
  const readAgain = older ? ["", "That memorandum was read before its figures were kept; read it again and I will re-run it."] : [];
  if (!result.lines.length) {
    // Every assumption was refused. Say why, per assumption, and stop.
    return [
      `I could not re-run ${name} under those assumptions:`,
      ...result.refusals.map(r => `- ${r}`),
      ...readAgain,
    ].join("\n");
  }

  const lines = [
    `**${name}, re-run under your assumptions.** Original figures are the memorandum's own; re-run figures are arithmetic under what you said, nothing else.`,
    "",
    ...result.lines.map(l => `- ${l.label}: ${l.original} → **${l.rerun}** (driven by ${l.drivenBy})`),
  ];
  if (result.readings.length) {
    lines.push("", ...result.readings.map(r => `Note: ${r}`));
  }
  if (result.refusals.length) {
    lines.push("", "**What I could not apply:**", ...result.refusals.map(r => `- ${r}`), ...readAgain);
  }
  if (dropped.length) {
    // Left out for its kind or its range only (assumptionsArg); nothing is checked against his words (the owner, 10-05).
    lines.push("", `I left out ${dropped.join(", ")}: not a vacancy, rent, cap rate or price in its range, so it does not go into the numbers.`);
  }
  return lines.join("\n");
}

// ─── fill_letter, a purchase offer ───────────────────────────────────────────────────────

/**
 * THE OFFER PRICE IS CLAUDE'S TYPED ARGUMENT, as the owner said it ("11.2 million" stays "11.2
 * million": the read-back shows the owner exactly what will print). A regex used to read it out of the sentence as the number after "offer", "offering"
 * or "at", so "draft the purchase offer on the deal at 845 Carding Blvd" recorded an offer of
 * 845 (found by review, 10-01). No pattern picks a price now; a figure Claude passes still has
 * to be in the owner's own words or nothing is recorded.
 */
/** A question for the start to return: typed, so `"ask" in` tells it from the work. */
const askBack = (ask: string): { ask: string } => ({ ask });

/**
 * WHICH DEAL AND WHICH FORM, BY THE TWO #IDS fill_letter TAKES (S7, plan 11-02): read before anything is written. Nothing else is taken
 * from the call: every value printed comes from the records (generate.ts fillLetter); a form of the other kind of deal is drafted as
 * well, its other kind's lines printed as lines and named (the desk's ruling 11-02 (4)).
 */
async function offerStart(biz: Biz, args: Record<string, unknown>) {
  // The same order as a letter's (loiWork.ts letterOrderOf, S7): one deal or one person with no deal, his form, his typed lines.
  const read = await (await import("./loiWork")).letterOrderOf(biz, args);
  if ("ask" in read) return askBack(read.ask);
  return { found: { dealId: read.order.dealId }, deal: read.deal, order: read.order, chosen: { tpl: read.tpl } };
}

/** What fill_letter would answer for a purchase offer before drafting (S7): the deal and form found, its blanks linked, its map his. Reads only. */
export async function offerAskFirst(biz: Biz, args: Record<string, unknown>): Promise<string | null> {
  const start = await offerStart(biz, args);
  if ("ask" in start) return start.ask;
  return (await import("./loiWork")).formReadyAsk(biz, start.deal, start.chosen.tpl, start.order);
}

export async function execDraftPurchaseOffer(
  biz: Biz,
  args: Record<string, unknown>,
  _said: string,
): Promise<string> {
  const start = await offerStart(biz, args);
  if ("ask" in start) return start.ask;
  const { found, deal, chosen } = start;
  // THE OFFER'S DEAL IS THE ONE WORKED ON IN THIS CONVERSATION (Bug 474).
  wroteOnDeal(biz.id, found.dealId);
  const tpl = chosen.tpl;
  const ready = await (await import("./loiWork")).formReadyAsk(biz, deal, tpl, start.order);
  if (ready) return ready;

  let out: Awaited<ReturnType<typeof generateLetter>>;
  try {
    // THE CODE FILL (S7, generate.ts fillLetter): the deal's round on file and its records, by his confirmed map; nothing of the call.
    out = await fillLetter(biz.id, start.order);
  } catch (e: unknown) {
    if (e instanceof MapNotConfirmed || e instanceof NoBlanksPlaced) return (await (await import("./loiWork")).formReadyAsk(biz, deal, tpl, start.order)) ?? `I could not draft it: ${(e as Error).message}.`;
    return `I could not draft it: ${e instanceof Error ? e.message : String(e)}.`;
  }
  // A blank on a known field is called by its plain name, as a letter's is ("Earnest money"); the words of its line
  // only for one with no field (the test lane, 10-09: a blank on the earnest money read "1) PURCHASE PRICE: $: Still
  // blank" beside a filled price). Two blanks of this form on one field are each called by their own line
  // (blankNames.ts namesOnList: "Dear line" stood twice for an "Addressed to" blank and a "Dear" blank).
  const names = new Map(namesOnList(out.check.rows, deal.kind ?? true).map((n, i) => [out.check.rows[i], n] as const));
  const called = (r: (typeof out.check.rows)[number]): string => names.get(r) ?? r.label;

  // The template Claude named is the one filled, whatever its blanks are for: a lease-looking
  // form is no longer refused here (the owner's rule, 10-05). Its blanks are read back below.
  const offMarket = dealIsOffMarket(deal);
  // Titled from its form (FIX4 D, loiWork.ts formDocumentTitle): what the form calls itself, a purchase offer form by its kind, else its name.
  const title = `${formDocumentTitle(tpl as never, deal.kind)}: ${deal.title}`;
  let filed = false;
  /** The filed paper's addresses as plain lines, for the phone (filedPaper.ts). */
  let paperLinks = "";
  // What is still blank on the page, each by the name it is called everywhere in this answer.
  const stillBlank = out.check.rows.filter((r) => r.state === "missing").map(called);
  try {
    const { key } = await storagePut(
      `loi/${biz.id}/${Date.now()}-${out.fileName}`,
      out.buffer,
      DOCX,
      { bucket: ENV.supabaseDocsBucket },
    );
    if (key) {
      const slug = documentSlug("purchase_offer", title);
      await fileDocument({
        businessId: biz.id, kind: "loi", title, status: "ready",
        ...(found.dealId ? { dealId: found.dealId } : { contactId: start.order.forContact!.contactId }), templateId: tpl.id, fileKey: key, fileName: out.fileName,
        ...(offMarket ? { offMarket: true } : {}),
        // His alone until his approved email to it goes (the desk, 10-15; docWork.letterHeldUntilSent).
        heldUntilShared: true,
        slug,
      }, {
        // What is still blank on the page is kept with the document, as a letter's is (loiWork.ts): the deal's own
        // line read "nothing blank" on the next turn while four blanks stood (the test lane, 10-09).
        // The round the offer states, by its #id (migration 0076): what it was filled from, on file.
        paper: { blanks: stillBlank, ...(out.roundId != null ? { termsRoundId: out.roundId } : {}) },
      });
      filed = true;
      // ITS CARD, with Open, Download PDF, Word and View deal (T1, the owner's account 10-12 #3505: drafted behind the
      // conversation, its finished message came with no card and said to open it in Library). A turn's cards ride the
      // background message (routers.ts capabilityJob), so the links no longer depend on the words written.
      paperLinks = addFiledPaperCard({ kind: "loi", title, slug, word: true, dealId: found.dealId, blanks: stillBlank, about: deal.title, found: out.check.rows.length });
    }
  } catch { /* drafted; only the filing failed, and the reply says which */ }
  // A NAME CLAUDE PASSED THAT MATCHED NOTHING LEAVES ITS LINE OF THE FORM AS IT WAS (the realtor's purchase offer,
  // 10-09: a "# days" the form does not hold). The check counts only the blanks it knows, so with every one of
  // those filled its headline read "Filled all N fields" over a line nobody filled. The count is still said; "all"
  // is not, and Claude is told which name matched nothing (unmatchedSays, below).
  // Only of a name meant to be filled: one put on "optional" was to stay as the form writes it, and it did.
  const unmatched = unmatchedSays(out, undefined);
  const headline = unmatched.length && out.check.readyToSend ? `Filled ${out.check.rows.length} field${out.check.rows.length === 1 ? "" : "s"}.` : out.check.headline;
  // How many fields were filled and which are still blank, by the names kept with the offer: stated as counted in
  // the message of the finished work when it is drafted behind the conversation (generate.ts draftedLine), and only
  // of a document that was filed: the line is the document's own row said back (the desk, 10-10), given to Claude as data
  // with the tool's own answer (routers.ts capabilityJob, #61). With it, the terms the deal records in more words than the
  // page carries.
  if (filed) {
    addTurnStated(draftedLine(out.check.rows.length, stillBlank));
    const more = moreWordsLine(out, called as never);
    if (more) addTurnStated(more);
  }
  const lines = [
    `**Drafted the purchase offer** for ${deal.title}, on your ${tpl.name}.`,
    "",
    headline,
  ];
  // A name he asked to be placed that still stands in the form's letterhead: said to him (generate.ts letterheadSaid).
  const letterhead = letterheadSaid(out.inLetterhead);
  const toFix = out.check.rows.filter(r => r.state !== "ok");
  if (toFix.length) {
    lines.push(...toFix.map(r => `- ${called(r)}: ${r.said}`));
  }
  if (letterhead) lines.push("", letterhead);
  if (offMarket) {
    lines.push(
      "",
      "This deal is marked off-market, so the share link will ask each reader to acknowledge confidentiality by typing their name before the document opens. Who acknowledged, and when, is recorded on the document.",
    );
  }
  lines.push(
    "",
    filed
      // Its card carries Open, Download PDF and the Word file (filedPaper.ts; the desk, 10-12: the words still sent him to Library).
      ? `Its card under this message opens it, downloads the PDF and gives the Word file to edit; it is also in ${DOCUMENTS_WHERE} as "${title}". Read it, and send it yourself. Nothing has been sent.`
      : "I could not file the Word document just now, so draft it again in a moment or from the deal screen.",
  );
  // Its addresses in the words too: a phone reads the text and shows no card (cardText.ts replyWithCard).
  if (paperLinks) lines.push("", paperLinks);
  // WHAT THE FILL FOUND, AS DATA (plan 11-03, item 2.5; DECISIONS 1ar), as a letter's answer gives it (loiWork.ts): a name that matched
  // nothing on the form and how a blank's naming kept a value out (writerSays), then the blanks with no value to ask him for, by name.
  const naming = [...unmatched, ...writerSays(out)];
  const toAsk = Array.from(new Set(out.check.rows.filter((r) => r.state === "missing" && !r.naming).map(called)));
  const fillFound = { ...(naming.length ? { naming, takes: { blanks: BLANK_NAMING } } : {}), ...(toAsk.length ? { ask: "blanks", blanks: toAsk.map((name) => ({ name })) } : {}) };
  return Object.keys(fillFound).length ? resultText(lines.join("\n"), fillFound) : lines.join("\n");
}

/**
 * The same document, worked out from the same files, filed in the last half hour (Bug 304). The
 * review and the side-by-side are arithmetic on their files' own figures, so a second filing
 * of the same title from the same sources would hold the same thing twice. Half an hour is
 * how long a run cut by a restart is started again for (JOB_TOO_OLD_S). A read that fails throws: nothing is filed.
 */
async function filedJustNow(businessId: number, kind: string, title: string, files: { sourceFileName: string; comparedFileName?: string }): Promise<boolean> {
  const since = Date.now() - 30 * 60_000;
  const rows = (await getDeliverablesByBusinessId(businessId)).filter((d) =>
    d.kind === kind && d.title === title && d.createdAt != null && new Date(d.createdAt).getTime() >= since);
  if (!rows.length) return false;
  const values = await readDocumentValues(businessId, rows.map((d) => d.id), ["omReview"]);
  // The same file or files, by the review's own typed columns.
  return rows.some((d) => {
    const r = values.get(d.id)?.omReview;
    return r?.sourceFileName === files.sourceFileName && (files.comparedFileName === undefined || r?.comparedFileName === files.comparedFileName);
  });
}
