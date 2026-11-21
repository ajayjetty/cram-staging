/**
 * "Make a client page for Jordan" (Bugs 104, 105, 106). The page itself is clientPage.ts.
 *
 * Which properties: the listings Claude passed by id, exactly those in its order (step 5, the owner's
 * order 10-21): never the client's newest survey by default. Code never picks them.
 *
 * Held when made (Bug 106): the owner sees it first, signed in, with a banner; anyone else
 * gets "not available" until he says publish, which is the existing release path
 * (change_record kind document op release), recorded with who and when.
 *
 * No model call. The map's pins come from the US Census Bureau geocoder, free and keyless;
 * an address it cannot place is named on the page, never guessed, and a geocoder that is
 * down costs the page its map, not the page.
 */
import zipcodes from "zipcodes";
import { getDeliverablesByBusinessId } from "../../db";
import { clientPageValuesOf, fileDocument, readDocumentValues, rewriteDocument, valuesOf, type DocumentValues } from "./documentValues";
import { withConfirmed } from "./brokerAnswers";
import { zoneOf } from "./zone";
import { ENV } from "../../_core/env";
import type { ComparableOption } from "../../../shared/capabilities";
import type { DiffCard } from "../../../shared/cards";
import { agentTypeFor } from "../../../shared/workOwners";
import { replyWithCard } from "./cardText";
import { nameOfSearch } from "./clientSearch";
import { documentSlug } from "./docSlug";
import { HELD_REASON, propertyFrom, valueFor, verdictFor, type ClientPageProperty, type ClientPageSections } from "./clientPage";
import { requirementRows, type ReadCriterion } from "./requirement";
import { readingOfFacts, sameRequirementFacts, type RequirementFacts } from "./entities/search";
import { templateFor, type PageTemplate } from "../../pageDesign";
import { lookNamed, templateLine } from "../../pageLook";
import { publicTextOf } from "./marketStore";
import { exportAsOf, typedOf, oneOfEachListing, oneRowPerListing, parsedOf, pickRequirement, resolveOptions, marketExportsStrict, couldNotReadExports } from "./scoreWork";
import { listingIdsOf } from "./listingForms";
import { listingsOfIds } from "./listingSearch";
import { optionOfListing, type ListingFields } from "./listingsTable";
import { countArg } from "./typedArgs";
import { resultLine, resultText, type NextStep } from "../../sendResult";
import { namePossessive } from "../../../shared/possessive";
import { optionalRead, backgroundWriteFailed } from "../../notRead";

type Biz = { id: number; name: string };

/** The count Claude typed ("the top 5" is 5), as many as he asked, else null. No word is read (the audit, 10-05). */
export function countSaid(arg: unknown, _said?: string): number | null {
  const n = countArg(arg);
  return n;
}

// ── The map ──────────────────────────────────────────────────────────────────────

export type Geocoder = (oneLine: string) => Promise<{ lat: number; lon: number } | null>;

/** The US Census Bureau's one-line geocoder: free, no key, US addresses. */
export const censusGeocoder: Geocoder = async (oneLine) => {
  const url = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress"
    + `?address=${encodeURIComponent(oneLine)}&benchmark=Public_AR_Current&format=json`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 5000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) return null;
    const j = await r.json() as { result?: { addressMatches?: Array<{ coordinates?: { x?: number; y?: number } }> } };
    const c = j?.result?.addressMatches?.[0]?.coordinates;
    return c && Number.isFinite(c.x) && Number.isFinite(c.y) ? { lat: c.y as number, lon: c.x as number } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
};

/** The address as a geocoder reads it: a street range starts at its first number. */
export function oneLineAddress(p: Pick<ClientPageProperty, "address" | "town" | "state" | "zip">): string | null {
  if (!p.town && !p.zip) return null;
  // An address known by its town ("1000 El Paseo Real, Menlo Park") does not say the town twice.
  const own = p.town && p.address.toLowerCase().endsWith(`, ${p.town.toLowerCase()}`) ? p.address.slice(0, -(p.town.length + 2)) : p.address;
  const street = own.replace(/^(\d+)\s*-\s*\d+\b/, "$1"); // parse-only: a street number range's form
  return [street, p.town, [p.state, p.zip].filter(Boolean).join(" ")].filter((x) => x && String(x).trim()).join(", ");
}

/** Where a ZIP is: its state, and its town when the export gave none. */
function zipPlace(zip: string | null): { state: string | null; town: string | null } {
  if (!zip) return { state: null, town: null };
  const z = (zipcodes as unknown as { lookup: (z: string) => { state?: string; city?: string } | undefined }).lookup(zip.slice(0, 5));
  return { state: z?.state ?? null, town: z?.city ?? null };
}

// ── The page a client already has ────────────────────────────────────────────────

type PageRow = { id: number; kind: string; status: string; title: string; slug: string; searchId: number | null; sections: unknown };

/**
 * THE CLIENT'S OWN PAGE, WHEN ONE IS ALREADY MADE (Bug 197). Each "make a client page" wrote a
 * new document with a new link: two private pages for one client, nothing saying the first was
 * replaced, and either could be published. The page is the client SEARCH's, by the search's id
 * the page keeps (its searchId column), and by nothing looser: a title is not a client (two clients of one
 * name, or one client's two requirements, share it), so a page made before the id was kept is
 * not matched and a new one is made beside it once. `held` is the one still private, newest
 * first: that one is updated in place. `live` is one he has already published: it is never
 * changed here, because a client page is shown to him before it goes live. Pure.
 */
export function pagesOfClient(docs: PageRow[], searchId: number): { held: PageRow | null; live: PageRow | null } {
  const mine = docs.filter((d) => d.kind === "client_page" && d.searchId != null && d.searchId === searchId).sort((x, y) => y.id - x.id);
  return { held: mine.find((d) => d.status === "needs_owner") ?? null, live: mine.find((d) => d.status === "ready") ?? null };
}

/** What a page made again changed, by address: said in the reply so he is not left to compare two pages. Pure. */
export function pageChanges(before: string[], after: string[]): string {
  const key = (a: string) => a.trim().toLowerCase();
  const was = new Set(before.map(key)), now = new Set(after.map(key));
  const added = after.filter((a) => !was.has(key(a))), gone = before.filter((a) => !now.has(key(a)));
  if (!added.length && !gone.length) return `The same ${after.length === 1 ? "property" : `${after.length} properties`} as before.`;
  return [added.length ? `Added: ${added.join("; ")}.` : "", gone.length ? `No longer on it: ${gone.join("; ")}.` : ""].filter(Boolean).join(" ");
}

// ── Which properties ─────────────────────────────────────────────────────────────

type Unit = "month" | "year" | null;
type Point = { lat: number; lon: number };

/** A survey as it is stored: the search it was made for and its needs then, the export it was made from, and its properties. */
export type StoredSurvey = {
  searchId?: number | null; requirement?: RequirementFacts | null; source?: string | null; createdAt?: Date | string | null;
  properties: Array<{
    address?: string; listingId?: unknown;
    /** The export this row was read from, by its name (a survey from rows on screen, or from several files). */
    sourceFile?: string | null;
    spaces?: Array<{ sfMin?: number | null; sfMax?: number | null; rateMin?: number | null; rateMax?: number | null; rateUnit?: Unit; serviceType?: string | null; leaseType?: string | null; dateAvailable?: string | null }>;
  }>;
};

/** The properties a page or a tour is made of, as Claude chose them or as a survey stored them. */
export type ChosenListings = {
  options: ComparableOption[];
  unit: Unit;
  /** The files they were read from, by name. */
  files: string[];
  /** The newest day any of them was read. */
  asOf: Date | null;
  /** Ids passed that are not his listings. */
  unknown: string[];
  /** Points a listing already carries on file, by its address. */
  points: Map<string, Point>;
  /** The export the survey was made from, as text: public, so a figure in it is never a leak. */
  publicText: string;
};

/**
 * The client's newest survey still on the shelf: made for this search (by its id), and, when
 * `needs` is given, for these very needs (the typed needs it kept, value for value). From his
 * documents as read. Pure.
 */
export function surveyIn(docs: SurveyDoc[], searchId: number, needs?: RequirementFacts): StoredSurvey | null {
  for (const d of docs) {
    if (d.kind !== "availability_survey" || d.status === "withdrawn" || d.status === "failed") continue;
    if (d.searchId !== searchId) continue;
    // The needs it kept (its typed copy), value for value against the search's typed columns (G3.11).
    if (needs && !sameRequirementFacts(d.values?.requirement ?? null, needs)) continue;
    const properties = (d.values?.survey?.properties ?? []).filter((p) => !!String(p.address ?? ""));
    if (properties.length) return { searchId: d.searchId, requirement: d.values?.requirement ?? null, source: d.values?.survey?.sourceName ?? null, properties, createdAt: (d.createdAt as Date | string | null | undefined) ?? null };
  }
  return null;
}

/** A survey on file as surveyIn reads it: its row's columns and its own values (documentValues.ts). */
export type SurveyDoc = { id: number; kind: string; status: string; searchId: number | null; createdAt?: unknown; values?: DocumentValues };

/** The surveys among these documents with their own values (places as shown, the needs they were made for), read typed. */
export async function withSurveyValues<D extends { id: number; kind: string; status: string; searchId: number | null; createdAt?: unknown }>(businessId: number, docs: D[]): Promise<Array<D & SurveyDoc>> {
  const surveys = docs.filter((d) => d.kind === "availability_survey");
  const values = await readDocumentValues(businessId, surveys.map((d) => d.id), ["survey", "requirement"]);
  return docs.map((d) => ({ ...d, values: values.get(d.id) }));
}

/** An option's rents in another unit, per SF per month to per year and back. Pure. */
function rentsIn(o: ComparableOption, from: Unit, to: Unit): ComparableOption {
  if (!from || !to || from === to) return o;
  const k = to === "year" ? 12 : 1 / 12;
  const a = { ...o.attributes };
  for (const f of ["rentPerSf", "rentPerSfMin", "rentPerSfMax"]) {
    const v = a[f];
    if (typeof v === "number") a[f] = Math.round(v * k * 10000) / 10000;
  }
  return { ...o, attributes: a };
}

/** One stored survey property as an option: the figures the survey kept, nothing added. Pure. */
function optionOfSurveyRow(p: StoredSurvey["properties"][number]): { o: ComparableOption; unit: Unit } {
  const s = p.spaces?.[0] ?? {};
  const attrs: Record<string, number | string | null | undefined> = {
    // EMPTY MEANS UNKNOWN (build-1031 Rule 4): each end as the survey kept it; an end not kept is never the other.
    sizeSfMin: s.sfMin, sizeSfMax: s.sfMax, sizeSf: s.sfMax,
    rentPerSfMin: s.rateMin, rentPerSfMax: s.rateMax, rentPerSf: s.rateMin,
    leaseStructure: s.serviceType, leaseType: s.leaseType, availability: s.dateAvailable,
  };
  const attributes = Object.fromEntries(Object.entries(attrs).filter(([, v]) => v != null && v !== "")) as Record<string, number | string | null>;
  const address = String(p.address ?? "");
  return { o: { id: address, label: address, attributes }, unit: s.rateUnit === "month" || s.rateUnit === "year" ? s.rateUnit : null };
}

/** The newest of these days, or null. Pure. */
const newestOf = (days: Array<Date | string | null | undefined>): Date | null => {
  const t = days.map((d) => (d ? new Date(d).getTime() : NaN)).filter(Number.isFinite);
  return t.length ? new Date(Math.max(...t)) : null;
};

/**
 * THE LISTINGS CLAUDE CHOSE, BY THEIR IDS, IN HIS ORDER (the realtor's run, 10-05: the page took
 * the newest export, a retail report, in place of the spaces Claude had narrowed to). Null when
 * none was passed. Rents per SF per month, as the listings table keeps them. A failed read throws.
 */
export async function listingsChosen(businessId: number, v: unknown): Promise<ChosenListings | null> {
  const ids = listingIdsOf(v);
  if (!ids.length) return null;
  const { rows, unknown } = await listingsOfIds(businessId, ids);
  const points = new Map<string, Point>();
  for (const r of rows) if (typeof r.fields.lat === "number" && typeof r.fields.lon === "number") points.set(r.fields.address, { lat: r.fields.lat, lon: r.fields.lon });
  return {
    // The same space in two of his reports is one property, saying where else it is listed (Flow 1, 10-06).
    options: oneRowPerListing(rows.map((r) => optionOfListing(r))).kept, unit: "month",
    files: Array.from(new Set(rows.map((r) => r.fileName))), asOf: newestOf(rows.map((r) => r.observedAt)), unknown, points, publicText: "",
  };
}

/**
 * THE SURVEY'S PROPERTIES AS IT STORED THEM, IN ITS ORDER (the audit, 10-05: these were read again
 * from the newest export, not the one the survey was made from). Each is the listing it names by id,
 * else its row in the export it was read from (the row's own sourceFile, else the survey's source,
 * that file by its whole name), else the figures the survey itself kept. Never another file. A
 * survey made from rows on screen, or from several files, names each row's own file, so its broker
 * and figures are read back from there. A failed read throws.
 */
export async function surveyChosen(businessId: number, survey: StoredSurvey): Promise<ChosenListings> {
  const ids = survey.properties.map((p) => listingIdsOf(p.listingId)[0] ?? "");
  const byId = new Map<string, { id: string; fileName: string; observedAt: Date | string; fields: ListingFields }>();
  if (ids.some(Boolean)) for (const r of (await listingsOfIds(businessId, ids.filter(Boolean))).rows) byId.set(r.id, r);
  // The file each row not found by id is read from, by its whole name.
  const fileOf = (p: StoredSurvey["properties"][number]): string => String(p.sourceFile ?? "").trim() || String(survey.source ?? "").trim();
  const wanted = new Set(survey.properties.filter((p, i) => !byId.has(ids[i])).map(fileOf).filter(Boolean));
  // The exports of these names only, each reading's typed facts: their options are read, never a cell (fix 4).
  const exps = wanted.size ? await marketExportsStrict(businessId, { names: Array.from(wanted), cells: false }) : [];
  const parsedByFile = new Map(exps.map((e) => {
    const parsed = parsedOf(e);
    return [e.fileName, { e, unit: (parsed.rentUnit ?? null) as Unit, byLabel: new Map(parsed.options.map((o) => [o.label, o] as const)) }] as const;
  }));
  const points = new Map<string, Point>();
  const files = new Set<string>();
  const used = new Set<string>();
  // A survey stored before the same space in two reports was one property shows it once (Flow 1, 10-06).
  const props = oneOfEachListing(survey.properties.map((p, i) => ({ p, i })), ({ i }) => { const l = byId.get(ids[i]); return l ? optionOfListing(l) : null; });
  const read = props.map(({ p, i }) => {
    const l = byId.get(ids[i]);
    if (l) {
      files.add(l.fileName);
      if (typeof l.fields.lat === "number" && typeof l.fields.lon === "number") points.set(l.fields.address, { lat: l.fields.lat, lon: l.fields.lon });
      return { o: optionOfListing(l) as ComparableOption, unit: "month" as Unit };
    }
    const home = parsedByFile.get(fileOf(p));
    const row = home?.byLabel.get(String(p.address ?? ""));
    // The file it was read from goes with it, so the page stores it (its sourceFile).
    if (row && home) { files.add(home.e.fileName); used.add(home.e.fileName); return { o: Object.assign({}, row, { file: home.e.fileName }) as ComparableOption, unit: home.unit }; }
    return optionOfSurveyRow(p);
  });
  // One unit for the whole list: the first one stated, each other rent turned into it.
  const unit = read.find((r) => r.unit)?.unit ?? null;
  const usedExps = exps.filter((e) => used.has(e.fileName));
  return {
    options: read.map((r) => rentsIn(r.o, r.unit, unit)), unit, files: Array.from(files),
    asOf: newestOf([...usedExps.map((e) => exportAsOf(e)), ...Array.from(byId.values()).map((r) => r.observedAt)]) ?? newestOf([survey.createdAt]),
    unknown: [], points, publicText: publicTextOf(usedExps.flatMap((e) => e.readings)),
  };
}

/**
 * What Claude is told when no listings were passed and nothing stored names them: its own paragraph, with the steps that get them. The first
 * step makes the listing #ids (match, on the client's search); pointing straight back at the same call with nothing new looped (COST-1104 T7:
 * fill_document called twice with no inputs, then hand_to_operator).
 */
export const passListingsNote = (next: NextStep[], client: string, what: string, unknown: string[] = []): string =>
  `\n${resultLine({ missing: ["listings"], takes: what, client, notHisListings: unknown }, next)}`;
/** The steps to a client page once its listings are missing: match on the search for their #ids, then the page with them. */
export const pageListingsSteps = (searchId: number): NextStep[] => [{ job: "match", ids: { searchId } }, { job: "fill_document", ids: { searchId }, args: { document: "client_page" } }];

export async function execMakeClientPage(
  biz: Biz,
  args: Record<string, unknown>,
  said: string,
  geocode: Geocoder = censusGeocoder,
): Promise<string> {
  // The client's search by its id, or the client named shown with theirs; never the newest
  // search for being newest, and never a client Claude named swapped for the one in hand
  // (Improvement 33: this read the sentence and ignored `client`).
  // The client's search by its id only (G3.13: no write takes a name); without it, his clients are listed with theirs.
  const picked = await pickRequirement(biz.id, "", { searchId: args?.searchId, use: "write" });
  if (picked.found === "several") return picked.question;
  if (picked.found === "none") {
    return "I have no client requirement on file, so no page was made. A page is made from what the client needs (size, rent, where).";
  }
  // The client's needs from their search's typed columns (G3.11); the page keeps that copy as it was made.
  const needs = typedOf(picked.search);
  const client = nameOfSearch(picked.search);

  // HIS DOCUMENTS, READ ONCE AND STRICTLY (Bug 197's reader). The survey the page is built from
  // and the page it may write over both come from this read. Read leniently, a failed read
  // was "no survey", and the survey's page was written over with the shortlist instead.
  let docs: Array<PageRow & SurveyDoc>;
  try { docs = await withSurveyValues(biz.id, (await getDeliverablesByBusinessId(biz.id)) as unknown as PageRow[]); }
  catch { return "I could not read your documents just now, so no page was made and nothing was changed. That is a fault on our side. Try again in a moment."; }
  const title = `Space options for ${client}`;
  const pages = pagesOfClient(docs, picked.search.id);
  // TWO THINGS ONLY ON HIS WORD (the desk, 10-01), each a typed argument Claude sends when he
  // says it: `page: "separate"` makes another private page beside the one there is, and
  // `page: "published"` updates the page his client already has, in place, at the link they hold.
  const which = typeof args?.page === "string" ? args.page.trim().toLowerCase() : "";
  // The page this call writes over, if any: the published one on his word, else the private one.
  const target = which === "separate" ? null : which === "published" && pages.live ? pages.live : pages.held;
  // WHICH PROPERTIES ARE CLAUDE'S TO SAY (the audit, 10-05; step 5, the owner's order 10-21): the listings it passed by id,
  // exactly those in its order. Never the client's survey by default, never the newest export, never a shortlist code ranks.
  let got: ChosenListings | null;
  try { got = await listingsChosen(biz.id, args?.listings); }
  catch { return couldNotReadExports("no page was made"); }
  if (!got) return `No page was made: no listings were chosen for it.${passListingsNote(pageListingsSteps(picked.search.id), client, "the page shows")}`;
  if (!got.options.length) {
    return `No page was made: none of the listings chosen is on file now.${passListingsNote(pageListingsSteps(picked.search.id), client, "the page shows", got.unknown)}`;
  }
  const chosen = got.options;
  const rentUnit = got.unit ?? undefined;
  const read = readingOfFacts(needs);
  const criteria = read.criteria as ReadCriterion[];
  const sourceName = got.files.join(", ") || "the survey";
  const asOf = got.asOf ?? new Date();
  // The exports they came from, as text: public, so a figure in them is never held as a leak.
  let publicText = got.publicText;
  if (!publicText && got.files.length) {
    let exportsRead: Awaited<ReturnType<typeof marketExportsStrict>>;
    // The exports of these names only, with their cells: the text checked is each reading's row as the file wrote it (fix 4).
    try { exportsRead = await marketExportsStrict(biz.id, { names: got.files }); } catch { return couldNotReadExports("no page was made"); }
    publicText = publicTextOf(exportsRead.flatMap((e) => e.readings));
  }

  const resolved = resolveOptions(chosen, criteria, rentUnit, false, undefined, await (await import("./basisMeaning")).basisMeaningsOf(biz.id), (await import("./moveIn")).daysFromNow(0, "day", new Date(), await (await import("./zone")).zoneOf(biz.id)));
  const unit = rentUnit ?? null;
  const base = chosen.map((o) => {
    const zip = typeof o.attributes.postcode === "string" ? o.attributes.postcode.trim() : null;
    const z = zipPlace(zip);
    return { o, p: propertyFrom(o, { town: resolved.town.get(o.label) ?? z.town, state: z.state, zip }) };
  });
  // A listing already placed on file keeps its point; the others are placed now.
  const points = await Promise.all(base.map(({ o, p }) => {
    const known = got!.points.get(o.label);
    if (known) return Promise.resolve(known);
    const line = oneLineAddress(p);
    // Third-party placing on the map, optional by design: a miss leaves that property off the map, logged.
    return line ? geocode(line).catch((e) => optionalRead(`the map point for ${line}`, e)) : Promise.resolve(null);
  }));
  const properties: ClientPageProperty[] = base.map(({ o, p }, i) => ({
    ...p,
    lat: points[i]?.lat ?? null,
    lon: points[i]?.lon ?? null,
    checks: criteria.map((c) => ({ label: c.label, value: valueFor(c, p, o.attributes, unit), verdict: verdictFor(c, p, o.attributes) })),
  }));

  // What a listing broker has already confirmed about any of these goes on the page being made
  // (New feature 64). With no answer on file for the business, the properties are untouched.
  // Never in the way of the page: a failed read of the zone or the answers leaves it as it was.
  const withAnswers = await (async () => withConfirmed(biz.id, properties, await zoneOf(biz.id)))().catch(() => properties);
  // A financial statement, a title report or a disclosure of his repeated on the page: named in why it
  // is held, so publishing it is his yes for that send (the owner's rule, 10-04).
  const outbound = await (await import("../../deliverables/publish")).checkOutboundFiles(biz.id, JSON.stringify(withAnswers), publicText).catch((e) => {
    // The page is held for him either way; that his files could not be checked against it is said in the hold.
    console.error(`[client page] biz=${biz.id}: his files could not be read for the outbound check: ${(e as Error)?.message}`);
    return { leaks: [], needsOwner: true, said: "Your files could not be read just now to check this page against them before it goes out; look it over before you share it." };
  });
  // THE NEW DESIGN (pageDesign.ts): the look he named, else the look the page it writes over
  // has, else the default. A published page made before keeps the look its client has seen unless he names one.
  const named = lookNamed(args?.look);
  const had = target ? (await valuesOf(biz.id, target.id, ["clientPage"])).clientPage?.look ?? undefined : undefined;
  const keepsOld = !named && !had && !!target && target === pages.live;
  const template: PageTemplate | null = !keepsOld ? (named ?? templateFor(had)) : null;
  const lookLine = template ? templateLine(template) : "";
  const sections: ClientPageSections & { template?: PageTemplate } = {
    ...(template ? { template } : {}),
    client,
    presentedBy: biz.name,
    requirement: requirementRows(read, "client"),
    properties: withAnswers,
    rentUnit: unit,
    asOf: asOf.toISOString().slice(0, 10),
    sourceAt: asOf.toISOString(),
    placed: properties.filter((p) => p.lat != null).length,
    confidentiality: { needsOwner: true, said: outbound?.needsOwner ? `${HELD_REASON}\n\n${outbound.said}` : HELD_REASON },
  };
  // MADE AGAIN, IT IS THE SAME PAGE AT THE SAME LINK (Bug 197, the desk's decision). The page
  // still private is written over, and the reply says what changed. A page he has PUBLISHED is
  // left as his client sees it: the new one is a private page beside it, and the reply says so.
  // What the page was made from, typed (step 6): the search by its id, the needs as they stood, the exports by name, whether
  // from the survey, the listings chosen by id (none: the survey's), the client it names, its look; its hold in its columns.
  const listingIds = chosen.map((o) => Number(o.attributes.listingId ?? o.id));
  // With the page's read-back values as it shows them (the client, its rents' unit, its figures' day, its places and checks).
  const shown = clientPageValuesOf(sections);
  const made = {
    requirement: needs,
    ...shown,
    clientPage: { ...shown.clientPage, sourceName, fromSurvey: false, look: template ?? null },
    links: { listing: listingIds },
  };
  // The places each page it writes over showed, from its own typed rows, for what changed.
  const placesOn = async (id: number) => ((await valuesOf(biz.id, id, ["pageRows"])).pageRows ?? []).map((p) => p.address);
  const held = { searchId: picked.search.id, heldForOwner: true, heldSaid: sections.confidentiality.said };
  // Ids passed that are not his listings: left off, and said to Claude in its own paragraph.
  const leftOffNote = got.unknown.length ? `\n${resultLine({ leftOff: got.unknown, why: "not_his_listings" })}` : "";
  const home = ENV.appUrl.replace(/\/+$/, ""); // parse-only: a URL's trailing slash
  const madeOf = `the ${properties.length} listing${properties.length === 1 ? "" : "s"} chosen for ${client}`;
  const unstatedOn = criteria.map((c) => ({ label: c.label, n: properties.filter((p) => !p.checks.find((k) => k.label === c.label)?.value).length }))
    .filter((u) => u.n > 0)
    .map((u) => `${u.label} (${u.n === properties.length ? `all ${u.n}` : `${u.n} of ${properties.length}`})`);
  if (which === "published" && pages.live) {
    const was = (pages.live.sections ?? {}) as Partial<ClientPageSections>;
    const wasPlaces = await placesOn(pages.live.id);
    // Published is published: what released it stays on the page, and only its content changes (its hold's columns too).
    const live: ClientPageSections & { template?: PageTemplate } = { ...sections, ...(was.confidentiality ? { confidentiality: was.confidentiality } : {}) };
    if (await rewriteDocument(biz.id, pages.live.id, { searchId: picked.search.id, sections: live }, made, { ifStatus: "ready" })) {
      const liveUrl = `${home}/d/${pages.live.slug}`;
      console.log(`[clientPage] biz=${biz.id} published page ${pages.live.id} updated in place on his word, ${properties.length} properties`);
      const changedLive = pageChanges(wasPlaces, withAnswers.map((p) => p.address));
      const linesLive = [
        `**${namePossessive(client)} published page is updated, at the link they already have.** ${changedLive} It has ${madeOf}, with the requirement, a side-by-side table, a card for each property and a map (${sections.placed} of ${properties.length} placed).`,
        "Everything on it is from the export and the requirement on file; nothing was written in.",
        unstatedOn.length ? `Marked "not stated, to verify": ${unstatedOn.join(", ")}.` : "",
        lookLine,
        `It is live now: anyone with the link sees this version. Nothing has been sent to ${client}.`,
        pages.held ? `The private page beside it (${home}/d/${pages.held.slug}) is unchanged.` : "",
      ];
      const cardLive: DiffCard = {
        kind: "diff",
        title: `Space options for ${client}`,
        subtitle: `${properties.length} propert${properties.length === 1 ? "y" : "ies"}`,
        status: { label: "Published, updated", tone: "good" },
        changes: [{ field: "On the map", after: `${sections.placed} of ${properties.length}` }],
        links: [{ label: "Open", url: liveUrl, primary: true, icon: "open" }],
        actions: [],
        note: "Anyone with the link sees this version. Nothing has been sent.",
        agent: agentTypeFor("availability_report"),
      };
      return (replyWithCard(cardLive, linesLive) ?? [...linesLive.filter((l) => l !== ""), `Link: ${liveUrl}`].join("\n")) + leftOffNote;
    }
  }
  const separate = which === "separate";
  // The link carries the client's name. Renamed since the page was made, the page takes a new
  // link with the name it has now: nobody but him holds a private page's link.
  const renamed = !!pages.held && pages.held.title !== title;
  const fresh = documentSlug("client_page", client);
  // Written over only while it is STILL private: published a moment ago, it is his client's
  // page now, and a new private one is made beside it.
  const heldPlaces = !separate && pages.held ? await placesOn(pages.held.id) : [];
  const again = !separate && pages.held && await rewriteDocument(biz.id, pages.held.id, { title, ...held, sections, ...(renamed ? { slug: fresh } : {}) }, made, { ifStatus: "needs_owner" })
    ? pages.held : null;
  const slug = again ? (renamed ? fresh : again.slug) : fresh;
  const changed = again ? pageChanges(heldPlaces, withAnswers.map((p) => p.address)) : "";
  if (!again) {
    const filed = await fileDocument({ businessId: biz.id, kind: "client_page", title, status: "needs_owner", ...held, sections, slug }, made);
    // HIS PHOTOS OF ITS PLACES, KEPT ON IT (tracker 21-25 T1, TRACE item 9): by each place's typed space or building.
    const { photosForPlaces, keepPhotos } = await import("./spacePhotos");
    await keepPhotos(biz.id, filed.id, await photosForPlaces(biz.id, listingIds));
  }
  console.log(`[clientPage] biz=${biz.id} ${properties.length} properties (chosen by id), ${sections.placed} on the map, held${again ? `, page ${again.id} made again` : ""}`);

  // What the page marks as not stated, per requirement: said in the reply too, not only on the page.
  const unstated = unstatedOn;
  const link = `${home}/d/${slug}`;
  const what = madeOf;
  const liveLink = pages.live ? `${home}/d/${pages.live.slug}` : "";
  const lines = [
    `${again
      ? `**${namePossessive(client)} page is made again: the same page, ${renamed ? "at a new link because the client's name on it changed" : "at the same link"}, and still private until you publish it.** ${changed}`
      : separate && (pages.held || pages.live)
        ? `**A separate page for ${client} is made, and private until you publish it.**`
        : `**${namePossessive(client)} page is made, and private until you publish it.**`} It has ${what}, with the requirement, a side-by-side table, a card for each property and a map (${sections.placed} of ${properties.length} placed).`,
    "Everything on it is from the export and the requirement on file; nothing was written in.",
    unstated.length ? `Marked "not stated, to verify": ${unstated.join(", ")}.` : "",
    // A page already published is not changed by this one: he sees a page before it goes live.
    pages.live ? `The page you already published for ${client} (${liveLink}) is unchanged: this one is ${again ? "the" : "a new"} private page beside it, with its own link.${which === "published" ? "" : `\n\n${resultLine({ publishedUnchanged: true }, [{ job: "fill_document", kind: "client_page", args: { page: "published" } }])}`}` : "",
    // He asked for the published page to be updated and there is none: said, so the private one is not taken for it.
    which === "published" && !pages.live ? `${client} has no published page, so there was none to update: this is the private one.` : "",
    separate && pages.held ? `The private page you already had for ${client} (${home}/d/${pages.held.slug}) is unchanged.` : "",
    lookLine,
    `Only you can open it until you publish it. Nothing has been sent to ${client}.`,
  ];
  const card: DiffCard = {
    kind: "diff",
    title: `Space options for ${client}`,
    subtitle: `${properties.length} propert${properties.length === 1 ? "y" : "ies"}`,
    status: { label: "Private until you publish", tone: "gap" },
    changes: [{ field: "On the map", after: `${sections.placed} of ${properties.length}` }],
    links: [{ label: "Preview", url: link, primary: true, icon: "open" }],
    actions: [{ label: "Publish it", prompt: "publish the client page" }],
    note: "Only you can open it until you publish it. Nothing has been sent.",
    agent: agentTypeFor("availability_report"),
  };
  // The link rides in the text either way: replyWithCard writes it from the card, and with no
  // turn to hold a card (a background run) it is written here.
  return (replyWithCard(card, lines) ?? [...lines.filter((l) => l !== ""), `Preview: ${link}`].join("\n")) + leftOffNote;
}
