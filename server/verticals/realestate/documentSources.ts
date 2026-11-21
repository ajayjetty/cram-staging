/**
 * DOCUMENTS KNOW THEIR SOURCES (Improvement 6, the owner; Next Phase - Planning Phase/
 * PLAN-improvement-6-document-sources.md).
 *
 * A document is made from records, and the records move on. A letter already knew when the
 * deal had changed after it (loiWork.ts behindBy). Now every document made from a record says
 * so, in one line, with the one sentence that makes it again:
 *
 *   a letter, a form or a packet   from the deal's terms and people   the letter's rule
 *   an availability survey         a client's requirement, an export  the requirement reads
 *                                                                     differently, or a newer
 *                                                                     export of its kind came in
 *   a client page                  a client's requirement             the requirement (its
 *                                                                     listings refresh on
 *                                                                     their own, NF 38)
 *   a market snapshot              the exports                        a newer export of its kind
 *
 * A flyer, an OM, an opinion of value, an owner statement, an addendum and a memorandum review
 * are made from what the owner typed in, an uploaded OM, or one agreed change: no record
 * behind them moves, so they are not judged.
 *
 * A requirement is compared by its READING (sizes, rents, places; musts when both recorded
 * Claude's classes), never its raw text: a needs line written later is not a change. No model call.
 */
import { inList } from "../../inList";
import { deliverables } from "../../../drizzle/schema";
import { DOCUMENT, DOCUMENT_MADE_ON } from "../../entities/horizontal/document";
import { entityView } from "../../entities/view";
import { sql } from "drizzle-orm";
import { getBusinessDocumentKeys, getDb } from "../../db";
import { resultLine, resultText, type NextStep } from "../../sendResult";
import { listDeals, partiesByDeal } from "./deals";
import { timelineFrom, versionsByDeal } from "./dealTerms";
import { behindBy, printedOf } from "./loiWork";
import { listArchivedSearches, listSearches, typedOf } from "./scoreWork";
import { readingOfFacts, type RequirementFacts } from "./entities/search";
import { readDocumentValues, type DocumentValues } from "./documentValues";
import { nameOfSearch } from "./clientSearch";
import { requirementRows, type ReadRequirement } from "./requirement";
import type { StoredSearch } from "./clientSearch";
import { namePossessive } from "../../../shared/possessive";
import { shownZoneOfId, type ShownZone } from "../../zone";

/** Why a document is out of date, and the job that makes it again, as a typed next step (plan 11-03, item 2.5; DECISIONS 1ar). */
export type OutOfDate = { why: string; update: NextStep };
/** A judged document: its row's own columns (the deal and search it was made from) and its own typed values. */
export type SourcedDoc = { id: number; kind: string; title: string; createdAt: Date; dealId: number | null; searchId: number | null; values: DocumentValues };
type Search = StoredSearch;
type Upload = { fileName: string; createdAt: Date };

const day = (d: Date, zone: ShownZone) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...zone });

/**
 * What reads differently in a requirement now, against the one a document was built on, in
 * words: "size 10,000 to 14,000 sq ft; dock doors now a must; showroom dropped". Null when it
 * reads the same. Pure.
 */
export function requirementChange(built: { reading: ReadRequirement; classed: boolean }, now: ReadRequirement): string | null {
  const rowsOf = (r: ReadRequirement) => new Map(requirementRows(r).map((row) => [row.label, row]));
  const was = rowsOf(built.reading);
  const is = rowsOf(now);
  // Must or preference is compared only when the document recorded Claude's classes: one built
  // before Improvement 29 has none, and no word rule decides them for it (Improvement 34).
  const classed = built.classed;
  const out: string[] = [];
  for (const [label, r] of Array.from(is)) {
    const before = was.get(label);
    const show = `${label}${r.value ? ` ${r.value}` : ""}`;
    if (!before) out.push(`${show} added`);
    else if (before.value !== r.value) out.push(show);
    // Flexible is a class of its own to say (Bug 117), though it scores as a preference.
    else if (classed && (before.mustHave !== r.mustHave || before.flexible !== r.flexible)) out.push(`${label} now ${r.mustHave ? "a must" : r.flexible ? "flexible" : "a preference"}`);
  }
  for (const label of Array.from(was.keys())) if (!is.has(label)) out.push(`${label} dropped`);
  // Every change, named (rule 1: it named the first 4).
  return out.length ? out.join("; ") : null;
}

/**
 * The search's needs now, as a document's copy could hold them (rule 18): a copy kept before its named needs kept their tie to a
 * listing field (0190) has a need with no tie, and that need is compared with the search's by the need itself, its tie left aside;
 * a copy that kept the tie is compared with it whole. Pure.
 */
export function nowAsCopyHeld(copy: RequirementFacts, now: RequirementFacts): RequirementFacts {
  const untied = new Set((copy.features ?? []).filter((f) => !f.field).map((f) => f.key));
  if (!untied.size || !now.features?.length) return now;
  return { ...now, features: now.features.map((f) => {
    if (!untied.has(f.key)) return f;
    const { field: _f, test: _t, valueNumber: _n, valueText: _x, valueBool: _b, valueDate: _d, valueDatePrecision: _p, ...need } = f;
    return need;
  }) };
}

/**
 * The client a document was built for: the search it recorded, by its id. One built before it
 * recorded one has no client here: no document is matched to a search by its words (10-16). Pure.
 */
export function searchFor(d: { searchId?: number | null }, searches: Search[]): Search | null {
  const id = Number(d.searchId);
  return Number.isFinite(id) && id > 0 ? searches.find((s) => s.id === id) ?? null : null;
}

// parse-only: file name / extension / MIME
const isExport = (name: string) => /\.(xlsx|xls|csv)$/i.test(name);
/**
 * A newer export, uploaded after a document was made. No file's name is read for what kind of
 * space it lists (the audit, 10-05): any newer export is named, with when it came, and whether it
 * covers the same space is said as a question. Pure.
 */
export function newerExport(at: Date, uploads: Upload[]): Upload | null {
  return uploads
    .filter((u) => isExport(u.fileName) && u.createdAt.getTime() > at.getTime())
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null;
}

/** The export a survey built before it recorded one was made from: the newest before it. Pure. */
export function exportBefore(at: Date, uploads: Upload[]): Upload | null {
  return uploads.filter((u) => isExport(u.fileName) && u.createdAt.getTime() <= at.getTime())
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null;
}

/**
 * THE NEWEST REPORT UPLOADED AFTER EACH SURVEY THAT COVERS ANY OF ITS SPACES (the owner's order 10-29, item 3), by id: the report's typed
 * coverage on its upload (businessDocuments reportDate, coverageTowns, coverageTypes, coverageSfMin and coverageSfMax, 0184; the same
 * test freshness.ts applies to a listing), against each of the survey's spaces (deliverableSurveyRows.listingId: its town, its use and
 * its size range). Any report counts, a PDF as much as a spreadsheet: no file's name is read. One query; throws when it cannot be read.
 */
export async function newerCoveringReports(businessId: number, surveyIds: number[]): Promise<Map<number, { fileName: string; reportDate: string; covered: number; spaces: number }>> {
  const out = new Map<number, { fileName: string; reportDate: string; covered: number; spaces: number }>();
  if (!surveyIds.length) return out;
  // Through the document's contract (its view SURVEY_NEWER_REPORT), this business's surveys alone.
  for (const r of await SURVEY_NEWER_REPORT.rows(businessId, [inList(deliverables.id, surveyIds)])) {
    const n = r.newer as { fileName: string; reportDate: string; covered: number; spaces: number } | null;
    if (n) out.set(Number(r.id), { fileName: String(n.fileName), reportDate: String(n.reportDate).slice(0, 10), covered: Number(n.covered), spaces: Number(n.spaces) });
  }
  return out;
}

/** Each survey with the newest report uploaded after it that covers any of its spaces (newerCoveringReports): the coverage test in SQL. */
/** The outer document's own columns by their table, so the subquery reads them (a view selects them unqualified). */
const OF_DOC = { id: sql`${deliverables}.${sql.identifier(deliverables.id.name)}`, businessId: sql`${deliverables}.${sql.identifier(deliverables.businessId.name)}`,
  createdAt: sql`${deliverables}.${sql.identifier(deliverables.createdAt.name)}` };
const SURVEY_NEWER_REPORT = entityView(DOCUMENT, {
  name: "surveys with the newest report covering their spaces",
  select: {
    id: deliverables.id,
    newer: sql<unknown>`(SELECT json_build_object('fileName', b."fileName", 'reportDate', b."reportDate"::text, 'covered', count(*)::int,
        'spaces', (SELECT count(*)::int FROM "deliverableSurveyRows" r2 WHERE r2."deliverableId" = ${OF_DOC.id} AND r2."removedAt" IS NULL))
      FROM "deliverableSurveyRows" r JOIN listings l ON l.id = r."listingId" AND l."businessId" = ${OF_DOC.businessId}
      LEFT JOIN properties p ON p.id = l."propertyId" AND p."businessId" = l."businessId"
      JOIN "businessDocuments" b ON b."businessId" = ${OF_DOC.businessId} AND b."createdAt" > ${OF_DOC.createdAt} AND b."reportDate" IS NOT NULL
        AND coalesce(array_length(b."coverageTowns", 1), 0) > 0 AND l.town = ANY(b."coverageTowns")
        AND (coalesce(array_length(b."coverageTypes", 1), 0) = 0 OR coalesce(l."spaceUse", p."propertyType") = ANY(b."coverageTypes"))
        AND (b."coverageSfMin" IS NULL OR coalesce(l."sfMax", l."sfMin") >= b."coverageSfMin")
        AND (b."coverageSfMax" IS NULL OR coalesce(l."sfMin", l."sfMax") <= b."coverageSfMax")
      WHERE r."deliverableId" = ${OF_DOC.id} AND r."removedAt" IS NULL
      GROUP BY b.id, b."fileName", b."reportDate", b."createdAt" ORDER BY b."createdAt" DESC LIMIT 1)`,
  },
  shape: (r) => r,
});

const DEAL_KINDS = new Set(["loi", "form", "packet"]);
const JUDGED = new Set([...Array.from(DEAL_KINDS), "availability_survey", "client_page", "market_snapshot"]);

/**
 * Every judged document on file that is out of date, by id: why, and the sentence that makes
 * it again. `ids` limits it to those documents.
 *
 * A CHECK THAT COULD NOT BE MADE IS THROWN (the desk, 10-10). Every read in here is softened, so with
 * the rounds or the people unreadable a document came back as not out of date, and the caller's own catch never
 * heard of it: an out-of-date letter was held to be emailed with no word of it. A caller that would otherwise
 * state, or let stand, that a document is current asks strictly and says the check could not be made.
 */
export async function outOfDateDocuments(businessId: number, ids?: number[], /** Kept for old calls: every check is strict now (G8, 10-17). */ _strict?: boolean): Promise<Map<number, OutOfDate>> {
  const out = new Map<number, OutOfDate>();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const zone = await shownZoneOfId(businessId);
  /** Every read as it is: a check that could not be made is thrown, never "current" (G8). */
  const soft = <T>(read: PromiseLike<T>, _empty: T): Promise<T> => Promise.resolve(read);
  // Through the document's contract (its named view DOCUMENT_MADE_ON).
  const rows = await soft(DOCUMENT_MADE_ON.rows(businessId, ids?.length ? [inList(deliverables.id, ids)] : []), []);
  const judged = rows.filter((r) => JUDGED.has(String(r.kind)) && (r.status === "ready" || r.status === "needs_owner"));
  if (!judged.length) return out;
  // What each was made from that is its own (a letter's printed fields, the needs a survey or page was made for, the export
  // a survey was made from), read typed (documentValues.ts).
  const values = await readDocumentValues(businessId, judged.map((r) => r.id), ["fields", "requirement", "survey"]);
  const docs: SourcedDoc[] = judged.map((r) => ({ id: r.id, kind: String(r.kind), title: r.title ?? "", createdAt: new Date(r.createdAt as unknown as string), dealId: r.dealId, searchId: r.searchId, values: values.get(r.id) ?? {} }));

  // Every record they were made from, one query each, all at once: the deals, their rounds and
  // people; the client searches; the uploads.
  const dealIds = Array.from(new Set(docs.filter((d) => DEAL_KINDS.has(d.kind)).map((d) => Number(d.dealId)).filter((n) => Number.isFinite(n) && n > 0)));
  const clientDocs = docs.filter((d) => d.kind === "availability_survey" || d.kind === "client_page" || d.kind === "market_snapshot");
  const [dealRows, rounds, people, open, archived, keys] = await Promise.all([
    dealIds.length ? soft(listDeals(businessId), []) : Promise.resolve([]),
    dealIds.length ? soft(versionsByDeal(businessId), new Map()) : Promise.resolve(new Map()),
    soft(partiesByDeal(businessId, dealIds), new Map()),
    clientDocs.length ? soft(listSearches(businessId), []) : Promise.resolve([]),
    clientDocs.length ? soft(listArchivedSearches(businessId), []) : Promise.resolve([]),
    clientDocs.length ? soft(getBusinessDocumentKeys(businessId), []) : Promise.resolve([]),
  ]);

  // THE DEAL'S DOCUMENTS: the letter's rule.
  const deals = new Map<number, { title: string; timeline: ReturnType<typeof timelineFrom>; people: unknown[] }>();
  // A listing's asking changed after a document was made is behind it too, from the record of changes (the listing slice, 10-17).
  const { askingChangesByDeal, withAskingChanges } = await import("./listingDeals");
  const asked = await askingChangesByDeal(businessId, (dealRows as Array<{ id: number; kind: string | null }>).filter((x) => dealIds.indexOf(x.id) >= 0));
  for (const id of dealIds) {
    const deal = (dealRows as Array<{ id: number; title: string; kind: string | null }>).find((x) => x.id === id);
    if (deal) deals.set(id, { title: deal.title, timeline: withAskingChanges(timelineFrom((rounds.get(id) ?? []) as never, deal.kind), asked.get(id) as never), people: (people.get(id) ?? []) as unknown[] });
  }
  for (const d of docs.filter((x) => DEAL_KINDS.has(x.kind))) {
    const deal = deals.get(Number(d.dealId));
    if (!deal) continue;
    const behind = behindBy(deal.timeline as never, d.createdAt, deal.people as never, printedOf(d.values.fields));
    if (!behind) continue;
    out.set(d.id, {
      why: `${deal.title} changed after it was made: ${behind.what}.`,
      update: d.kind === "loi" ? { job: "fill_letter", ids: { dealId: Number(d.dealId) } } : { job: "fill_document", kind: "packet", ids: { dealId: Number(d.dealId) } },
    });
  }

  // THE CLIENT'S DOCUMENTS AND THE MARKET'S: the requirement, and the exports.
  if (!clientDocs.length) return out;
  const searches: Search[] = [...open, ...archived];
  const uploads: Upload[] = keys.map((k) => ({ fileName: k.fileName, createdAt: new Date(k.createdAt as unknown as string) }));
  for (const d of clientDocs) {
    if (d.kind === "market_snapshot") {
      const newer = newerExport(d.createdAt, uploads);
      if (newer) out.set(d.id, { why: `A newer export came in after it was made: ${newer.fileName}, on ${day(newer.createdAt, zone)}. If it covers the same space, make it again.`, update: { job: "make_market_snapshot" } });
      continue;
    }
    // The needs it was built on, as it kept them (typed, 10-16; its own rows since step 6), with Claude's classes.
    const copy = d.values.requirement;
    const built = copy ? { reading: readingOfFacts(copy), classed: true } : null;
    const search = searchFor(d, searches);
    // A survey typed into the New document form has no client behind it: not judged.
    if (!search) continue;
    const who = nameOfSearch(search);
    const again: NextStep = d.kind === "client_page" ? { job: "fill_document", kind: "client_page", ids: { searchId: search.id } } : { job: "survey_for_search", ids: { searchId: search.id } };
    // Against the search's typed columns, through its projection (G3.11).
    const changed = built && copy ? requirementChange(built, readingOfFacts(nowAsCopyHeld(copy, typedOf(search)))) : null;
    if (changed) { out.set(d.id, { why: `${namePossessive(who)} requirement changed after it was made: ${changed}.`, update: again }); continue; }
    if (d.kind === "availability_survey") {
      // A NEWER REPORT THAT COVERS ITS SPACES (the owner's order 10-29, item 3): by the report's typed coverage (0184), never its file's
      // name or kind of file, so a PDF report counts as an export does.
      const newer = (await newerCoveringReports(businessId, [d.id])).get(d.id);
      if (newer) out.set(d.id, { why: `A newer report covers ${newer.covered === newer.spaces ? `its ${newer.spaces === 1 ? "space" : `${newer.spaces} spaces`}` : `${newer.covered} of its ${newer.spaces} spaces`}: ${newer.fileName}, as of ${day(new Date(`${newer.reportDate}T12:00:00Z`), zone)}, came in after it was made. Make it again from what is on file now.`, update: again });
    }
  }
  // OUT OF DATE, AS A LABEL (the owner's general rule, 10-31): every document this check finds out of date, by its #id.
  if (out.size) (await import("../../_core/judgmentLabels")).labelJudgment("out_of_date", "document", Array.from(out.keys()));
  return out;
}

/**
 * THE CHECK, WITH WHETHER IT COULD BE MADE (the desk, 10-10), for a place that would otherwise call a document
 * ready or current: asked strictly, and a check that could not be made comes back as `checked: false` with
 * nothing marked, so the place says so and never that the document is current.
 */
export async function outOfDateChecked(businessId: number, ids?: number[]): Promise<{ stale: Map<number, OutOfDate>; checked: boolean }> {
  try { return { stale: await outOfDateDocuments(businessId, ids, true), checked: true }; }
  catch (e) {
    console.error(`[out of date] biz=${businessId}: the check could not be made: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { stale: new Map<number, OutOfDate>(), checked: false };
  }
}

/** Wherever the check could not be made, as data: whether these documents are out of date is not known (never "current"). */
export const OUT_OF_DATE_NOT_CHECKED_NOTE = resultLine({ outOfDateChecked: false });

/** One document's line for a chat reply: why it is out of date, then as data the job that makes it again, on his word. */
export function outOfDateLine(o: OutOfDate): string {
  return resultText(`**Out of date:** ${o.why}`, { outOfDate: true, onHisWord: true }, [o.update]);
}
