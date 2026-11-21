/**
 * WHAT A DOCUMENT WAS MADE FROM, WRITTEN AND READ TYPED (step 6, 10-19; the owner's rule 14; migrations 0061-0068).
 *
 * Until step 6 every value a document was made from sat in one JSON column of its row ("inputs"). Now:
 *  - the records it was built from are its row's own typed columns (dealId, searchId, tenancyId, templateId, propertyId,
 *    fromUploadId), and a list of them is deliverableLinks rows with real foreign keys (`links`);
 *  - where it stands is its row's own typed columns (fileKey, withdrawnFrom, supersededById, heldUntilShared, ...),
 *    written by the writer as columns, never here;
 *  - what is its own is a typed table of its kind (documentParts.ts): a filled paper's blanks and fields, a form-made
 *    document's figures and rows, a survey's places as shown, the needs it was made for, a review's claims.
 *
 * `fileDocument` files a document and its own values in one transaction; `rewriteDocument` writes one over (only while it
 * stands as read, when asked). `readDocumentValues` reads them back typed. `inputsView` puts them in the shape the old JSON
 * had, for the two readers that go over every value of a document generically (draftChanges.ts, what changed since the
 * draft before; deliverablesRouter.ts inputsOf, "make another like this"); nothing reads the JSON column.
 *
 * Code never reads words here: every value is passed typed by its writer and read back by its column.
 */
import { and, eq, gte, isNull } from "drizzle-orm";
import { inList } from "../../inList";
import {
  deliverableCapitalWorks, deliverableCarryItems, deliverableClientPageChecks, deliverableClientPageRows, deliverableClientPages, deliverableDetails, deliverableFields, deliverableFlyerHighlights,
  deliverableFlyers, deliverableLinks, deliverableMemoranda, deliverableMemorandumTenants, deliverableOmClaims,
  deliverableOmReviews, deliverablePapers, deliverablePhotos, deliverableRequirementFeatures, deliverableRequirementPlaceRules,
  deliverableRequirements, deliverableStatementLines, deliverableStatementMaintenance, deliverableStatementRepairs,
  deliverableStatements, deliverableStatementUnits, deliverableSurveyRows, deliverableSurveys, deliverableSurveySpaces,
  deliverableValuationComps, deliverableValuations, type Deliverable, type InsertDeliverable,
} from "../../../drizzle/schema";
import { getDb, insertDeliverable, updateDeliverable, updateDeliverableIfStatus } from "../../db";
import { inOneTransaction } from "../../tenant";
import { byParent, readChildren, writeChildList, type ChildTable } from "../../entities/childRows";
import type { EntityContract } from "../../entities/defineEntity";
import {
  DOCUMENT_CLIENT_PAGE, DOCUMENT_DETAIL, DOCUMENT_FLYER, DOCUMENT_LINKS, DOCUMENT_MEMORANDUM, DOCUMENT_OM_REVIEW, DOCUMENT_PAPER,
  DOCUMENT_REQUIREMENT, DOCUMENT_STATEMENT, DOCUMENT_SURVEY, DOCUMENT_VALUATION, partRows,
} from "./entities/documentParts";
import type { PgTable } from "drizzle-orm/pg-core";
import type { OMInputs, TenantRow, CapitalImprovement } from "./offeringMemorandum";
import type { BOVInputs } from "./bov";
import type { Comp } from "./valuation";
import type { FlyerInputs, FlyerHighlight } from "./flyer";
import type { LandlordReportInputs, ReportFinancials, UnitRow, LineItem, RepairRow, MaintenanceRow } from "./landlordReport";
import type { SurveyProperty, SurveySpace } from "./availabilitySurvey";
import type { RequirementFacts } from "./entities/search";
import type { OmClaims, Claim } from "./omRead";
import { OM_FIGURE_NAMES } from "./entities/documentParts";
import type { CarryItem } from "./negotiationHistory";
import type { ClientPageProperty, ClientPageSections } from "./clientPage";

// ── The shapes ───────────────────────────────────────────────────────────────────

/** A field as a filled paper prints it: a letter's (name, value, state, say) or a tenant letter's blank (label, field, said, naming, token). */
export type FieldRow = {
  name?: string | null; label?: string | null; field?: string | null; value?: string | null;
  state: "ok" | "missing" | "untraced"; say?: string | null; token?: string | null; said?: string | null; naming?: boolean | null;
};
export type LinkRole = "put_on" | "company" | "template" | "listing" | "replaced_by";
export const LINK_ROLES: readonly LinkRole[] = ["put_on", "company", "template", "listing", "replaced_by"];
/** A filled paper's own values. */
export type PaperValues = {
  blanks?: string[] | null; onForm?: string[] | null; leaseDated?: string | null;
  packetKey?: string | null; packetKind?: string | null; contents?: string[] | null; earlierFileKeys?: string[] | null;
  /** The round of terms a letter states, by #id (dealTerms.id). */
  termsRoundId?: number | null;
};
/** A flyer's own values: what it printed, and the look, headline and blurb composed for it. */
export type FlyerValues = FlyerInputs & { look?: string | null; headline?: string | null; blurb?: string | null };
/** An owner statement's own values, with its figures as computed. */
export type StatementValues = LandlordReportInputs & { financials?: Partial<ReportFinancials> | null };
/** A survey's own values and its places as shown. */
export type SurveyValues = { presentedBy?: string | null; criteria?: string | null; sourceName?: string | null; coverBasis?: string | null; basedOn?: string | null;
  /** The client search's open tasks as shown, and each one's task id (0199). */
  followUps?: string[] | null; followUpTaskIds?: number[] | null; properties?: SurveyProperty[] };
export type ClientPageValues = { sourceName?: string | null; fromSurvey?: boolean | null; client?: string | null; look?: string | null; rentUnit?: "month" | "year" | null; sourceAt?: string | null };
export type OmReviewValues = { sourceFileName?: string | null; comparedFileName?: string | null; claims?: OmClaims | null };
export type DetailValues = {
  listingKey?: string | null; periodFrom?: string | null; periodTo?: string | null; note?: string | null;
  propertyLabel?: string | null; periodLabel?: string | null; audience?: "owner" | "tenant" | null; audienceName?: string | null;
  scope?: string | null; draftLabel?: string | null;
};

/**
 * A DOCUMENT'S OWN VALUES, BY PART. A part given is written whole: its own row takes exactly the columns given (one not
 * given is left as it is), and a list given replaces the list on file (places past its end are marked removed, never
 * deleted). A part not given is not touched.
 */
export type DocumentValues = {
  paper?: PaperValues;
  fields?: FieldRow[];
  /** A list of records it is linked to, by role; each role given replaces that role's list. */
  links?: Partial<Record<LinkRole, number[]>>;
  memorandum?: OMInputs;
  valuation?: BOVInputs;
  flyer?: Partial<FlyerValues>;
  statement?: Partial<StatementValues>;
  survey?: SurveyValues;
  clientPage?: ClientPageValues;
  /** The client's needs as they stood (the search's typed facts); null: none kept. */
  requirement?: RequirementFacts | null;
  omReview?: OmReviewValues;
  detail?: DetailValues;
  /** A negotiation history's lists to carry into the lease, each for its deal (the page's own, or a company's), in order. */
  carry?: Array<CarryItem & { dealId: number }>;
  /** A client page's places as it shows them, each with its checks (written with the page every time it is written). */
  pageRows?: ClientPageProperty[];
};

/**
 * A CLIENT PAGE'S READ-BACK VALUES, FROM THE PAGE AS IT IS WRITTEN (pure): the client it names, its rents' unit, when its
 * figures are from, and its places with their checks. Every writer of a page's sections hands its typed values over with
 * them (clientPageWork, clientPageRefresh, answerOps, clientRename), so what is read back is what the page shows.
 */
export function clientPageValuesOf(s: Pick<ClientPageSections, "client" | "rentUnit" | "properties"> & { sourceAt?: string | null }): DocumentValues {
  return { clientPage: { client: s.client, rentUnit: s.rentUnit ?? null, sourceAt: s.sourceAt ?? null }, pageRows: s.properties };
}

// ── Writing ──────────────────────────────────────────────────────────────────────

async function db() {
  const d = await getDb();
  if (!d) throw new Error("Database not available");
  return d;
}

type OneToOne = PgTable & { deliverableId: never; id: never };
/**
 * A part's own row (one per document): the columns given written on it, made when it is not there yet. Every column of
 * the part not given is left as it is. A value of undefined is not given.
 */
async function writeOwn(table: PgTable, businessId: number, deliverableId: number, cols: Record<string, unknown>): Promise<void> {
  const given = Object.fromEntries(Object.entries(cols).filter(([, v]) => v !== undefined));
  const d = await db();
  const t = table as unknown as OneToOne & Record<string, never>;
  const [had] = await d.select({ id: t.id }).from(table).where(and(eq(t.deliverableId, deliverableId), eq(t.businessId as never, businessId))).limit(1) as Array<{ id: number }>;
  if (had) {
    if (Object.keys(given).length) await d.update(table).set(given as never).where(eq(t.id, had.id));
    return;
  }
  await d.insert(table).values({ ...given, businessId, deliverableId } as never);
}

const child = (table: PgTable & { deliverableId: unknown; businessId: unknown; position: unknown; removedAt: unknown }): ChildTable =>
  ({ table, parent: table.deliverableId as never, business: table.businessId as never, position: table.position as never, removedAt: table.removedAt as never });
const T = {
  fields: child(deliverableFields),
  tenants: child(deliverableMemorandumTenants),
  capital: child(deliverableCapitalWorks),
  photos: child(deliverablePhotos),
  comps: child(deliverableValuationComps),
  highlights: child(deliverableFlyerHighlights),
  units: child(deliverableStatementUnits),
  lines: child(deliverableStatementLines),
  repairs: child(deliverableStatementRepairs),
  maintenance: child(deliverableStatementMaintenance),
  surveyRows: child(deliverableSurveyRows),
  rules: child(deliverableRequirementPlaceRules),
  features: child(deliverableRequirementFeatures),
  claims: child(deliverableOmClaims),
  carry: child(deliverableCarryItems),
  pageRows: child(deliverableClientPageRows),
};
const CHECKS: ChildTable = { table: deliverableClientPageChecks, parent: deliverableClientPageChecks.pageRowId, business: deliverableClientPageChecks.businessId, position: deliverableClientPageChecks.position, removedAt: deliverableClientPageChecks.removedAt };
const SPACES: ChildTable = { table: deliverableSurveySpaces, parent: deliverableSurveySpaces.surveyRowId, business: deliverableSurveySpaces.businessId, position: deliverableSurveySpaces.position, removedAt: deliverableSurveySpaces.removedAt };

/** A list given as it is, or nothing (null stays null: none on file). */
const listOf = <X,>(v: X[] | null | undefined): X[] | null | undefined => (v === undefined ? undefined : v === null ? null : [...v]);
/** A figure as its column keeps it: a number, or nothing. */
const fig = (v: unknown): number | null | undefined => (v === undefined ? undefined : typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * A LIST OF LINKED RECORDS OF ONE ROLE, AS IT NOW IS: id i at place i (a row already at a place takes the new record and
 * is no longer marked removed); the places past the new end are marked removed, never deleted.
 */
export async function writeLinks(businessId: number, deliverableId: number, role: LinkRole, ids: number[]): Promise<void> {
  // Through the link's own store (R3, 2.10 B): each place put on its key, the places past the end marked taken off, each logged.
  const { storeOf, rowsOf } = await import("../../entities/store");
  const { DOCUMENT_LINK } = await import("./entities/documentParts");
  const store = storeOf(DOCUMENT_LINK);
  const target = (n: number) => role === "template" ? { templateId: n, dealId: null, listingId: null, linkedDeliverableId: null }
    : role === "listing" ? { listingId: n, dealId: null, templateId: null, linkedDeliverableId: null }
    : role === "replaced_by" ? { linkedDeliverableId: n, dealId: null, templateId: null, listingId: null }
    : { dealId: n, templateId: null, listingId: null, linkedDeliverableId: null };
  for (let i = 0; i < ids.length; i++) {
    const n = ids[i];
    if (!Number.isInteger(n) || n <= 0) throw new Error(`a document's ${role} link must be a record's #id, not ${String(n)}`);
    const w = await store.put(businessId, { deliverableId, role, position: i, ...target(n), removedAt: null });
    if (!w.ok) throw new Error(`document #${deliverableId}'s ${role} link at place ${i} was not kept: ${w.refused}`);
  }
  const past = await rowsOf<{ id: number }>(DOCUMENT_LINK, businessId, { deliverableId: [deliverableId], role: [role] }, { where: [gte(deliverableLinks.position, ids.length), isNull(deliverableLinks.removedAt)] });
  if (past.length) {
    const now = new Date().toISOString();
    const off = await store.updateMany(businessId, past.map((r) => ({ id: r.id, patch: { removedAt: now } })));
    const bad = off.find((w) => !w.ok);
    if (bad && !bad.ok) throw new Error(`document #${deliverableId}'s ${role} links past place ${ids.length} were not taken off: ${bad.refused}`);
  }
}

/** A survey's places as shown, each with its spaces: the rows written whole, then each row's spaces. */
async function writeSurveyRows(businessId: number, deliverableId: number, properties: SurveyProperty[]): Promise<void> {
  await writeChildList(T.surveyRows, businessId, deliverableId, properties.map((p) => {
    const listing = p.listingId == null || String(p.listingId).trim() === "" ? null : Number(String(p.listingId).trim());
    if (listing != null && (!Number.isInteger(listing) || listing <= 0)) throw new Error(`a survey's place is a listing by its #id, not "${String(p.listingId)}"`);
    return { listingId: listing, address: p.address, status: p.status ?? null, propertyDescription: p.propertyDescription ?? null, notes: p.notes ?? null, town: p.town ?? null, sourceFile: p.sourceFile ?? null, fits: p.fits?.length ? p.fits : null, tradeOffs: p.tradeOffs?.length ? p.tradeOffs : null,
      shortlistRole: p.shortlistRole ?? null, toured: p.toured ?? null, availableAsOf: p.availableAsOf ?? null };
  }));
  const rows = await readChildren<typeof deliverableSurveyRows.$inferSelect>(T.surveyRows, businessId, [deliverableId]);
  for (const r of rows) {
    const spaces: SurveySpace[] = properties[r.position]?.spaces ?? [];
    await writeChildList(SPACES, businessId, r.id, spaces.map((s) => ({
      label: s.label, sfMin: fig(s.sfMin) ?? null, sfMax: fig(s.sfMax) ?? null, rate: s.rate ?? null, rateMin: fig(s.rateMin) ?? null, rateMax: fig(s.rateMax) ?? null,
      rateUnit: s.rateUnit ?? null, maxContiguousSf: fig(s.maxContiguousSf) ?? null, leaseType: s.leaseType ?? null, dateAvailable: s.dateAvailable ?? null,
      serviceType: s.serviceType ?? null, basis: s.basis ?? null, description: s.description ?? null,
    })));
  }
}


/** A client page's places, each with its checks: the rows written whole, then each row's checks. */
async function writePageRows(businessId: number, deliverableId: number, properties: ClientPageProperty[]): Promise<void> {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  await writeChildList(T.pageRows, businessId, deliverableId, properties.map((p) => {
    const listing = p.listingId == null || String(p.listingId).trim() === "" ? null : Number(String(p.listingId).trim());
    if (listing != null && (!Number.isInteger(listing) || listing <= 0)) throw new Error(`a client page's place is a listing by its #id, not "${String(p.listingId)}"`);
    return {
      listingId: listing, address: p.address, town: p.town ?? null, state: p.state ?? null, zip: p.zip ?? null, spaceUse: p.spaceUse ?? null,
      sfMin: num(p.sfMin), sfMax: num(p.sfMax), contigSf: num(p.contigSf), rentMin: num(p.rentMin), rentMax: num(p.rentMax), leaseStructure: p.leaseStructure ?? null,
      availability: p.availability ?? null, leaseType: p.leaseType ?? null, leaseTerm: p.leaseTerm ?? null, sourceFile: p.sourceFile ?? null, floor: p.floor ?? null,
      clearHeightFt: num(p.clearHeightFt), dockDoors: num(p.dockDoors), gradeDoors: p.gradeDoors ?? null, yearBuilt: num(p.yearBuilt), parking: num(p.parking),
      buildingSf: num(p.buildingSf), leasingCompany: p.leasingCompany ?? null, contact: p.contact ?? null, contactPhone: p.contactPhone ?? null,
      lat: num(p.lat), lon: num(p.lon), gone: p.gone ?? null,
      confirmedAt: p.confirmed?.at ?? null, confirmedLine: p.confirmed?.line ?? null, confirmedGone: p.confirmed?.gone ?? null, confirmedUnsaid: p.confirmed?.unsaid ?? null,
    };
  }));
  const rows = await readChildren<typeof deliverableClientPageRows.$inferSelect>(T.pageRows, businessId, [deliverableId]);
  for (const r of rows) {
    await writeChildList(CHECKS, businessId, r.id, (properties[r.position]?.checks ?? []).map((c) => ({ label: c.label, value: c.value ?? null, verdict: c.verdict ?? null })));
  }
}

/** The figures a memorandum claims, each its own row, as the claim's contract declares them (entities/documentParts.ts). */
const CLAIM_FIGURES = OM_FIGURE_NAMES;

/**
 * EVERY VALUE HAS ITS TYPED HOME (rule 1: nothing a document was made from is dropped in silence). A part handed a key no
 * column or row of it keeps is thrown, so the write fails whole and is said, never filed without it. Pure.
 */
const HOMES: Record<string, readonly string[]> = {
  // The paper's own facts, from its contract (rule 1: one list, the contract's), less the document it is on.
  paper: Object.keys(DOCUMENT_PAPER.facts).filter((k) => k !== "deliverableId"),
  field: ["name", "label", "field", "value", "state", "say", "token", "said", "naming"],
  memorandum: ["propertyName", "address", "askingPrice", "buildingSf", "landSf", "occupancyPct", "grossScheduledIncome", "expenseRecoveries", "operatingExpenses", "tenants", "capitalImprovements", "photoAssetIds", "notes"],
  tenant: ["name", "sf", "leaseType", "expiry", "annualRent"],
  capitalWork: ["year", "title", "detail"],
  valuation: ["propertyName", "address", "ownerName", "propertyType", "buildingSf", "landSf", "yearBuilt", "occupancyPct", "tenantCount", "grossScheduledIncome", "expenseRecoveries", "otherIncome", "operatingExpenses", "capRates", "comps", "assumptions", "noiBasis", "effectiveDate", "recommendedListPrice", "listPriceRationale", "notes"],
  assumptions: ["vacancyPct", "managementPct", "reservesPerSf"],
  comp: ["address", "saleDate", "salePrice", "buildingSf", "capRatePct", "adjustmentPct", "adjustmentNote"],
  flyer: ["propertyName", "address", "purpose", "askingPrice", "availableSf", "propertyType", "features", "highlights", "photoAssetIds", "contactName", "contactPhone", "contactEmail", "licenseNumber", "notes", "leaveOff", "look", "headline", "blurb"],
  highlight: ["label", "value"],
  // The building's id rides the form beside the statement's values: it is the document's own propertyId column.
  statement: ["propertyId", "propertyName", "address", "periodLabel", "landlordName", "managerName", "units", "otherIncome", "expenses", "repairs", "maintenance", "managementFeePct", "managementFeeFlat", "openingBalance", "notes", "financials"],
  unit: ["unit", "tenant", "rentDue", "rentPaid", "leaseExpiry", "status"],
  line: ["label", "amount", "date", "note"],
  repair: ["date", "description", "cost", "vendor"],
  maintenance: ["description", "urgency", "estimate"],
  survey: ["presentedBy", "criteria", "sourceName", "coverBasis", "basedOn", "followUps", "followUpTaskIds", "properties"],
  surveyRow: ["address", "status", "propertyDescription", "notes", "listingId", "town", "sourceFile", "fits", "tradeOffs", "shortlistRole", "toured", "availableAsOf", "spaces"],
  space: ["label", "sfMin", "sfMax", "rate", "rateMin", "rateMax", "rateUnit", "maxContiguousSf", "leaseType", "dateAvailable", "serviceType", "basis", "description"],
  clientPage: ["sourceName", "fromSurvey", "client", "look", "rentUnit", "sourceAt"],
  pageRow: ["address", "town", "state", "zip", "spaceUse", "sfMin", "sfMax", "contigSf", "rentMin", "rentMax", "leaseStructure", "availability", "leaseType", "leaseTerm",
    "listingId", "sourceFile", "floor", "clearHeightFt", "dockDoors", "gradeDoors", "yearBuilt", "parking", "buildingSf", "leasingCompany", "contact", "contactPhone",
    "lat", "lon", "checks", "gone", "confirmed"],
  pageCheck: ["label", "value", "verdict"],
  confirmed: ["at", "line", "gone", "unsaid"],
  omReview: ["sourceFileName", "comparedFileName", "claims"],
  claims: ["title", "offeredFor", ...CLAIM_FIGURES],
  detail: ["listingKey", "periodFrom", "periodTo", "note", "propertyLabel", "periodLabel", "audience", "audienceName", "scope", "draftLabel"],
  carry: ["dealId", "item", "from", "notice"],
};
function homed(part: keyof typeof HOMES, o: object | null | undefined): void {
  if (!o) return;
  const keys = HOMES[part];
  const stray = Object.keys(o).filter((k) => (o as Record<string, unknown>)[k] !== undefined && keys.indexOf(k) < 0);
  if (stray.length) throw new Error(`a document's ${part} was given ${stray.join(", ")}, which has no typed home; nothing was filed`);
}
function homedAll(v: DocumentValues): void {
  homed("paper", v.paper);
  for (const f of v.fields ?? []) homed("field", f);
  if (v.memorandum) { homed("memorandum", v.memorandum); for (const t of v.memorandum.tenants ?? []) homed("tenant", t); for (const c of v.memorandum.capitalImprovements ?? []) homed("capitalWork", c); }
  if (v.valuation) { homed("valuation", v.valuation); homed("assumptions", v.valuation.assumptions); for (const c of v.valuation.comps ?? []) homed("comp", c); }
  if (v.flyer) { homed("flyer", v.flyer); for (const h of v.flyer.highlights ?? []) homed("highlight", h); }
  if (v.statement) {
    homed("statement", v.statement);
    for (const u of v.statement.units ?? []) homed("unit", u);
    for (const l of [...(v.statement.otherIncome ?? []), ...(v.statement.expenses ?? [])]) homed("line", l);
    for (const r of v.statement.repairs ?? []) homed("repair", r);
    for (const m of v.statement.maintenance ?? []) homed("maintenance", m);
  }
  if (v.survey) { homed("survey", v.survey); for (const p of v.survey.properties ?? []) { homed("surveyRow", p); for (const x of p.spaces ?? []) homed("space", x); } }
  homed("clientPage", v.clientPage);
  if (v.omReview) { homed("omReview", v.omReview); homed("claims", v.omReview.claims); }
  homed("detail", v.detail);
  for (const c of v.carry ?? []) homed("carry", c);
  for (const p of v.pageRows ?? []) { homed("pageRow", p); homed("confirmed", p.confirmed); for (const c of p.checks ?? []) homed("pageCheck", c); }
}

/** EVERY PART GIVEN, WRITTEN (see DocumentValues). Inside the caller's transaction when it has one. */
export async function writeDocumentValues(businessId: number, deliverableId: number, v: DocumentValues): Promise<void> {
  homedAll(v);
  if (v.paper) {
    const p = v.paper;
    await writeOwn(deliverablePapers, businessId, deliverableId, {
      blanks: listOf(p.blanks), onForm: listOf(p.onForm), leaseDated: p.leaseDated,
      packetKey: p.packetKey, packetKind: p.packetKind, contents: listOf(p.contents), earlierFileKeys: listOf(p.earlierFileKeys),
      termsRoundId: p.termsRoundId,
    });
    // ITS STATUS COUNTS ITS BLANKS (B1): the document keeps how many of its blanks are still empty, counted from the list just written.
    const { updateDeliverable } = await import("../../db");
    if (p.blanks !== undefined) await updateDeliverable(businessId, deliverableId, { blanksLeft: p.blanks?.length ?? 0 } as never, { op: "blanks_counted" });
  }
  if (v.fields) {
    await writeChildList(T.fields, businessId, deliverableId, v.fields.map((f) => ({
      name: f.name ?? null, label: f.label ?? null, field: f.field ?? null, value: f.value ?? null, state: f.state,
      say: f.say ?? null, token: f.token ?? null, said: f.said ?? null, naming: f.naming ?? null,
    })));
  }
  for (const role of LINK_ROLES) {
    const ids = v.links?.[role];
    if (ids) await writeLinks(businessId, deliverableId, role, ids);
  }
  if (v.memorandum) {
    const m = v.memorandum;
    await writeOwn(deliverableMemoranda, businessId, deliverableId, {
      propertyName: m.propertyName, address: m.address, askingPrice: fig(m.askingPrice), buildingSf: fig(m.buildingSf), landSf: fig(m.landSf),
      occupancyPct: fig(m.occupancyPct), grossScheduledIncome: fig(m.grossScheduledIncome), expenseRecoveries: fig(m.expenseRecoveries),
      operatingExpenses: fig(m.operatingExpenses), notes: m.notes,
    });
    if (m.tenants) await writeChildList(T.tenants, businessId, deliverableId, m.tenants.map((t: TenantRow) => ({ name: t.name, sf: fig(t.sf) ?? null, leaseType: t.leaseType ?? null, expiry: t.expiry ?? null, annualRent: fig(t.annualRent) ?? null })));
    if (m.capitalImprovements) await writeChildList(T.capital, businessId, deliverableId, m.capitalImprovements.map((c: CapitalImprovement) => ({ year: c.year ?? null, title: c.title, detail: c.detail ?? null })));
    if (m.photoAssetIds) await writeChildList(T.photos, businessId, deliverableId, m.photoAssetIds.map((id) => ({ mediaAssetId: id })));
  }
  if (v.valuation) {
    const b = v.valuation;
    await writeOwn(deliverableValuations, businessId, deliverableId, {
      propertyName: b.propertyName, address: b.address, ownerName: b.ownerName, propertyType: b.propertyType, buildingSf: fig(b.buildingSf),
      landSf: fig(b.landSf), yearBuilt: b.yearBuilt, occupancyPct: fig(b.occupancyPct), tenantCount: fig(b.tenantCount),
      grossScheduledIncome: fig(b.grossScheduledIncome), expenseRecoveries: fig(b.expenseRecoveries), otherIncome: fig(b.otherIncome),
      operatingExpenses: fig(b.operatingExpenses), capRates: listOf(b.capRates),
      vacancyPct: b.assumptions === undefined ? undefined : fig(b.assumptions?.vacancyPct) ?? null,
      managementPct: b.assumptions === undefined ? undefined : fig(b.assumptions?.managementPct) ?? null,
      reservesPerSf: b.assumptions === undefined ? undefined : fig(b.assumptions?.reservesPerSf) ?? null,
      noiBasis: b.noiBasis, effectiveDate: b.effectiveDate, recommendedListPrice: fig(b.recommendedListPrice), listPriceRationale: b.listPriceRationale, notes: b.notes,
    });
    if (b.comps) await writeChildList(T.comps, businessId, deliverableId, b.comps.map((c: Comp) => ({
      address: c.address, saleDate: c.saleDate ?? null, salePrice: fig(c.salePrice) ?? null, buildingSf: fig(c.buildingSf) ?? null,
      capRatePct: fig(c.capRatePct) ?? null, adjustmentPct: fig(c.adjustmentPct) ?? null, adjustmentNote: c.adjustmentNote ?? null,
    })));
  }
  if (v.flyer) {
    const f = v.flyer;
    await writeOwn(deliverableFlyers, businessId, deliverableId, {
      propertyName: f.propertyName, address: f.address, purpose: f.purpose, askingPrice: f.askingPrice, availableSf: f.availableSf,
      propertyType: f.propertyType, features: listOf(f.features), leaveOff: listOf(f.leaveOff), contactName: f.contactName, contactPhone: f.contactPhone,
      contactEmail: f.contactEmail, licenseNumber: f.licenseNumber, notes: f.notes, look: f.look, headline: f.headline, blurb: f.blurb,
    });
    if (f.highlights) await writeChildList(T.highlights, businessId, deliverableId, f.highlights.map((h: FlyerHighlight) => ({ label: h.label, value: h.value })));
    if (f.photoAssetIds) await writeChildList(T.photos, businessId, deliverableId, f.photoAssetIds.map((id) => ({ mediaAssetId: id })));
  }
  if (v.statement) {
    const s = v.statement;
    const fin = s.financials;
    await writeOwn(deliverableStatements, businessId, deliverableId, {
      propertyName: s.propertyName, address: s.address, periodLabel: s.periodLabel, landlordName: s.landlordName, managerName: s.managerName,
      managementFeePct: fig(s.managementFeePct), managementFeeFlat: fig(s.managementFeeFlat), openingBalance: fig(s.openingBalance), notes: s.notes,
      ...(fin === undefined ? {} : {
        rentDue: fig(fin?.rentDue) ?? null, rentCollected: fig(fin?.rentCollected) ?? null, arrears: fig(fin?.arrears) ?? null,
        collectionRatePct: fig(fin?.collectionRatePct) ?? null, otherIncomeTotal: fig(fin?.otherIncome) ?? null, grossIncome: fig(fin?.grossIncome) ?? null,
        expensesTotal: fig(fin?.expenses) ?? null, repairsCost: fig(fin?.repairsCost) ?? null, managementFee: fig(fin?.managementFee) ?? null,
        totalOut: fig(fin?.totalOut) ?? null, netToOwner: fig(fin?.netToOwner) ?? null, closingBalance: fig(fin?.closingBalance) ?? null,
      }),
    });
    if (s.units) await writeChildList(T.units, businessId, deliverableId, s.units.map((u: UnitRow) => ({ unit: u.unit, tenant: u.tenant ?? null, rentDue: fig(u.rentDue) ?? null, rentPaid: fig(u.rentPaid) ?? null, leaseExpiry: u.leaseExpiry ?? null, status: u.status ?? null })));
    if (s.otherIncome || s.expenses) {
      const line = (side: "other_income" | "expense") => (l: LineItem) => ({ side, label: l.label, amount: l.amount, date: l.date ?? null, note: l.note ?? null });
      await writeChildList(T.lines, businessId, deliverableId, [...(s.otherIncome ?? []).map(line("other_income")), ...(s.expenses ?? []).map(line("expense"))]);
    }
    if (s.repairs) await writeChildList(T.repairs, businessId, deliverableId, s.repairs.map((r: RepairRow) => ({ date: r.date ?? null, description: r.description, cost: fig(r.cost) ?? null, vendor: r.vendor ?? null })));
    if (s.maintenance) await writeChildList(T.maintenance, businessId, deliverableId, s.maintenance.map((m: MaintenanceRow) => ({ description: m.description, urgency: m.urgency ?? null, estimate: fig(m.estimate) ?? null })));
  }
  if (v.survey) {
    const s = v.survey;
    await writeOwn(deliverableSurveys, businessId, deliverableId, { presentedBy: s.presentedBy, criteria: s.criteria, sourceName: s.sourceName, coverBasis: s.coverBasis, basedOn: s.basedOn ?? null,
      ...(s.followUps !== undefined ? { followUps: s.followUps?.length ? s.followUps : null, followUpTaskIds: s.followUpTaskIds?.length ? s.followUpTaskIds : null } : {}) });
    if (s.properties) await writeSurveyRows(businessId, deliverableId, s.properties);
  }
  if (v.clientPage) {
    const c = v.clientPage;
    await writeOwn(deliverableClientPages, businessId, deliverableId, { sourceName: c.sourceName, fromSurvey: c.fromSurvey, client: c.client, look: c.look,
      rentUnit: c.rentUnit, sourceAt: c.sourceAt === undefined ? undefined : c.sourceAt === null ? null : new Date(c.sourceAt) });
  }
  if (v.pageRows) await writePageRows(businessId, deliverableId, v.pageRows);
  if (v.requirement !== undefined) await writeRequirement(businessId, deliverableId, v.requirement);
  if (v.omReview) {
    const r = v.omReview;
    const claims = r.claims;
    await writeOwn(deliverableOmReviews, businessId, deliverableId, {
      sourceFileName: r.sourceFileName, comparedFileName: r.comparedFileName,
      ...(claims === undefined ? {} : { claimTitle: claims?.title ?? null, offeredFor: claims?.offeredFor ?? null }),
    });
    if (claims !== undefined) {
      const rows = CLAIM_FIGURES.flatMap((k) => { const c = claims?.[k] as Claim | null | undefined; return c ? [{ figure: k, value: c.value, raw: c.raw }] : []; });
      await writeChildList(T.claims, businessId, deliverableId, rows);
    }
  }
  if (v.detail) await writeOwn(deliverableDetails, businessId, deliverableId, { ...v.detail });
  if (v.carry) await writeChildList(T.carry, businessId, deliverableId, v.carry.map((c) => ({ dealId: c.dealId, item: c.item, source: c.from, notice: c.notice === true ? true : null })));
}

/** The needs a document was made for: the search's own columns (columnsOfFacts), its place rules and named needs as rows. */
async function writeRequirement(businessId: number, deliverableId: number, facts: RequirementFacts | null): Promise<void> {
  const { columnsOfFacts, SEARCH } = await import("./entities/search");
  const { ruleFacts, featureFacts } = await import("./entities/searchParts");
  // Every column of the copy, none left from an earlier copy: a fact not held now is null.
  const cols: Record<string, unknown> = {};
  for (const name of Object.keys(SEARCH.fields)) {
    const key = SEARCH.fields[name].key;
    if (key in deliverableRequirements) cols[key] = null;
  }
  if (facts) Object.assign(cols, columnsOfFacts(facts));
  for (const k of ["id", "businessId", "deliverableId", "createdAt"]) delete cols[k];
  await writeOwn(deliverableRequirements, businessId, deliverableId, cols);
  await writeChildList(T.rules, businessId, deliverableId, (facts?.placeRules ?? []).map((r) => ruleFacts(r as never)));
  await writeChildList(T.features, businessId, deliverableId, (facts?.features ?? []).map((f) => featureFacts(f as never)));
}

/**
 * WHO A LETTER IS ADDRESSED TO HAS ONE HOME: ITS DEAR/TO LINE AS IT PRINTED (the owner's BUILD-1031 Rule 5; B2 before it). Its printed field,
 * by our own name for that blank (blankNames.ts BLANK_NAME.$recipientName), filled. A letter with no such field (made before its fields were
 * kept, 2026-09-26) has no addressee on file. The old paper column addressedTo is kept on file and read by nothing.
 */
export async function printedAddresseesOf(businessId: number, ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!ids.length) return out;
  const { BLANK_NAME } = await import("./blankNames");
  // Through the field row's own store (2.10 B, documents), oldest first.
  const { DOCUMENT_FIELD } = await import("./entities/documentParts");
  const { rowsOf } = await import("../../entities/store");
  const rows = (await rowsOf<{ id: number; deliverableId: number; value: string | null }>(DOCUMENT_FIELD, businessId, { deliverableId: ids },
    { where: [eq(deliverableFields.name, BLANK_NAME.$recipientName.name), eq(deliverableFields.state, "ok"), isNull(deliverableFields.removedAt)] })).sort((a, b) => a.id - b.id);
  for (const r of rows) { const v = String(r.value ?? "").trim(); if (v && !out.has(r.deliverableId)) out.set(r.deliverableId, v); }
  return out;
}

/**
 * THE CLIENT A DOCUMENT IS FOR, BY THE RECORDS IT WAS MADE FROM (rule 1C): the search's typed client, else the deal's client by the
 * typed party the deal's kind gives (its primary one first). Null when neither names one: nothing is guessed.
 */
export async function clientOfDocument(businessId: number, from: { searchId: number | null; dealId: number | null }): Promise<number | null> {
  if (from.searchId != null) {
    const { listSearches, listArchivedSearches } = await import("./scoreWork");
    const s = [...await listSearches(businessId), ...await listArchivedSearches(businessId)].find((x) => x.id === from.searchId);
    if (s?.clientContactId != null) return Number(s.clientContactId);
  }
  if (from.dealId != null) {
    // The client of the deal by the one rule (documentRecords.ts clientOfDeal), never the first party found.
    const c = await (await import("./documentRecords")).clientOfDeal(businessId, from.dealId);
    if (c.contactId != null) return c.contactId;
  }
  return null;
}

/**
 * A DOCUMENT FILED WITH ITS OWN VALUES, IN ONE TRANSACTION (the row through its store, db.ts insertDeliverable; its
 * values here): a failure anywhere leaves neither. Returns the row.
 */
export async function fileDocument(data: InsertDeliverable, v: DocumentValues = {}): Promise<Deliverable> {
  // ITS CLIENT, SET BY CODE (the owner's BUILD-1031, rule 1C: a document links its client and/or deal).
  const contactId = data.contactId ?? await clientOfDocument(data.businessId, { searchId: data.searchId ?? null, dealId: data.dealId ?? null });
  return inOneTransaction(data.businessId, async () => {
    const row = await insertDeliverable({ ...data, ...(contactId != null ? { contactId } : {}) }) as Deliverable;
    await writeDocumentValues(data.businessId, row.id, v);
    // READY, AS A LABEL (the owner's general rule, 10-31): filed ready with no blank left on it.
    if (data.status === "ready" && !(v.paper?.blanks ?? []).length) (await import("../../_core/judgmentLabels")).labelJudgment("ready", "document", [row.id], [String(data.title ?? "")]);
    // A document this turn made is one it may email: noted by #id for the draft door (the owner 10-24).
    const turn = await import("../../_core/turnPayload");
    turn.noteDocumentsRead([row.id]);
    // And as made, for a send asked with it (0217: the email held when the document is done carries this one).
    turn.noteDocumentMade(row.id);
    return row;
  });
}

/**
 * A DOCUMENT WRITTEN OVER WITH ITS OWN VALUES, IN ONE TRANSACTION: its row's columns through its store (db.ts
 * updateDeliverable, or updateDeliverableIfStatus when `ifStatus` is given: only while it still stands so), then its
 * values. False when it was not written (not on file, or it has moved since it was read); its values are then untouched.
 */
export async function rewriteDocument(businessId: number, id: number, data: Partial<InsertDeliverable>, v: DocumentValues,
  opts: { ifStatus?: string; op?: string; said?: string } = {}): Promise<boolean> {
  return inOneTransaction(businessId, async () => {
    const ok = opts.ifStatus ? await updateDeliverableIfStatus(id, businessId, opts.ifStatus, data)
      : await updateDeliverable(businessId, id, data, { op: opts.op, said: opts.said });
    if (ok) await writeDocumentValues(businessId, id, v);
    return ok;
  });
}

// ── Reading ──────────────────────────────────────────────────────────────────────

export type Part = "paper" | "fields" | "links" | "memorandum" | "valuation" | "flyer" | "statement" | "survey" | "clientPage" | "requirement" | "omReview" | "detail" | "carry" | "pageRows";
const ALL_PARTS: readonly Part[] = ["paper", "fields", "links", "memorandum", "valuation", "flyer", "statement", "survey", "clientPage", "requirement", "omReview", "detail", "carry", "pageRows"];

/** An object of only the parts that hold a value (a key with nothing is left out, as the writers left it out). */
const held = <O extends Record<string, unknown>>(o: O): { [K in keyof O]?: Exclude<O[K], null> } =>
  Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined && x !== null)) as { [K in keyof O]?: Exclude<O[K], null> };

/** A part's own row of each of these documents, by document, through its contract's named view (documentParts.ts partRows). */
async function ownRows<R extends { deliverableId: number }>(c: EntityContract, businessId: number, ids: number[]): Promise<Map<number, R>> {
  const t = c.table as unknown as { deliverableId: never };
  const rows = await partRows(c).rows(businessId, [inList(t.deliverableId, ids as never)]) as unknown as R[];
  return new Map(rows.map((r) => [r.deliverableId, r]));
}

/**
 * THE OWN VALUES OF THESE DOCUMENTS, TYPED, by id (a document with none of a part has no such part). `parts`: only these
 * (each is a read of its tables). A failed read throws: never "none on file".
 */
export async function readDocumentValues(businessId: number, ids: number[], parts: readonly Part[] = ALL_PARTS): Promise<Map<number, DocumentValues>> {
  const out = new Map<number, DocumentValues>(ids.map((id) => [id, {}] as const));
  if (!ids.length) return out;
  const want = new Set(parts);
  const at = (id: number) => out.get(id)!;
  if (want.has("paper")) {
    for (const [id, p] of Array.from(await ownRows<typeof deliverablePapers.$inferSelect>(DOCUMENT_PAPER, businessId, ids))) {
      at(id).paper = held({ blanks: p.blanks, onForm: p.onForm, leaseDated: p.leaseDated, packetKey: p.packetKey, packetKind: p.packetKind, contents: p.contents, earlierFileKeys: p.earlierFileKeys, termsRoundId: p.termsRoundId });
    }
  }
  if (want.has("fields")) {
    const rows = byParent(await readChildren<typeof deliverableFields.$inferSelect>(T.fields, businessId, ids), "deliverableId");
    for (const [id, list] of Array.from(rows)) at(id).fields = list.map((f: typeof deliverableFields.$inferSelect) => held({ name: f.name, label: f.label, field: f.field, value: f.value, state: f.state as FieldRow["state"], say: f.say, token: f.token, said: f.said, naming: f.naming }) as FieldRow);
  }
  if (want.has("links")) {
    const rows = await DOCUMENT_LINKS.rows(businessId, [inList(deliverableLinks.deliverableId, ids), isNull(deliverableLinks.removedAt)]);
    for (const r of rows) {
      const links = (at(r.deliverableId).links ??= {});
      const n = r.role === "template" ? r.templateId : r.role === "listing" ? r.listingId : r.role === "replaced_by" ? r.linkedDeliverableId : r.dealId;
      if (n != null) (links[r.role as LinkRole] ??= []).push(n);
    }
  }
  if (want.has("memorandum")) {
    const own = await ownRows<typeof deliverableMemoranda.$inferSelect>(DOCUMENT_MEMORANDUM, businessId, ids);
    const mine = Array.from(own.keys());
    const tenants = byParent(await readChildren<typeof deliverableMemorandumTenants.$inferSelect>(T.tenants, businessId, mine), "deliverableId");
    const capital = byParent(await readChildren<typeof deliverableCapitalWorks.$inferSelect>(T.capital, businessId, mine), "deliverableId");
    const photos = byParent(await readChildren<typeof deliverablePhotos.$inferSelect>(T.photos, businessId, mine), "deliverableId");
    for (const [id, m] of Array.from(own)) {
      at(id).memorandum = {
        propertyName: m.propertyName, address: m.address,
        ...held({ askingPrice: m.askingPrice, buildingSf: m.buildingSf, landSf: m.landSf, occupancyPct: m.occupancyPct, grossScheduledIncome: m.grossScheduledIncome, expenseRecoveries: m.expenseRecoveries, operatingExpenses: m.operatingExpenses }),
        ...(tenants.get(id) ? { tenants: tenants.get(id)!.map((t) => ({ name: t.name, ...held({ sf: t.sf, leaseType: t.leaseType, expiry: t.expiry, annualRent: t.annualRent }) })) } : {}),
        ...(capital.get(id) ? { capitalImprovements: capital.get(id)!.map((c) => ({ ...held({ year: c.year }), title: c.title, ...held({ detail: c.detail }) })) } : {}),
        ...(photos.get(id) ? { photoAssetIds: photos.get(id)!.map((p) => p.mediaAssetId) } : {}),
        ...held({ notes: m.notes }),
      };
    }
  }
  if (want.has("valuation")) {
    const own = await ownRows<typeof deliverableValuations.$inferSelect>(DOCUMENT_VALUATION, businessId, ids);
    const comps = byParent(await readChildren<typeof deliverableValuationComps.$inferSelect>(T.comps, businessId, Array.from(own.keys())), "deliverableId");
    for (const [id, b] of Array.from(own)) {
      const assumptions = held({ vacancyPct: b.vacancyPct, managementPct: b.managementPct, reservesPerSf: b.reservesPerSf });
      at(id).valuation = {
        propertyName: b.propertyName, address: b.address,
        ...held({ ownerName: b.ownerName, propertyType: b.propertyType, buildingSf: b.buildingSf, landSf: b.landSf, yearBuilt: b.yearBuilt, occupancyPct: b.occupancyPct,
          tenantCount: b.tenantCount, grossScheduledIncome: b.grossScheduledIncome, expenseRecoveries: b.expenseRecoveries, otherIncome: b.otherIncome, operatingExpenses: b.operatingExpenses, capRates: b.capRates }),
        ...(comps.get(id) ? { comps: comps.get(id)!.map((c) => ({ address: c.address, ...held({ saleDate: c.saleDate, salePrice: c.salePrice, buildingSf: c.buildingSf, capRatePct: c.capRatePct, adjustmentPct: c.adjustmentPct, adjustmentNote: c.adjustmentNote }) })) } : {}),
        ...(Object.keys(assumptions).length ? { assumptions } : {}),
        ...held({ noiBasis: b.noiBasis as BOVInputs["noiBasis"], effectiveDate: b.effectiveDate, recommendedListPrice: b.recommendedListPrice, listPriceRationale: b.listPriceRationale, notes: b.notes }),
      };
    }
  }
  if (want.has("flyer")) {
    const own = await ownRows<typeof deliverableFlyers.$inferSelect>(DOCUMENT_FLYER, businessId, ids);
    const mine = Array.from(own.keys());
    const highlights = byParent(await readChildren<typeof deliverableFlyerHighlights.$inferSelect>(T.highlights, businessId, mine), "deliverableId");
    const photos = byParent(await readChildren<typeof deliverablePhotos.$inferSelect>(T.photos, businessId, mine), "deliverableId");
    for (const [id, f] of Array.from(own)) {
      at(id).flyer = {
        propertyName: f.propertyName, address: f.address,
        ...held({ purpose: f.purpose as FlyerInputs["purpose"], askingPrice: f.askingPrice, availableSf: f.availableSf, propertyType: f.propertyType, features: f.features }),
        ...(highlights.get(id) ? { highlights: highlights.get(id)!.map((h) => ({ label: h.label, value: h.value })) } : {}),
        ...(photos.get(id) ? { photoAssetIds: photos.get(id)!.map((p) => p.mediaAssetId) } : {}),
        ...held({ contactName: f.contactName, contactPhone: f.contactPhone, contactEmail: f.contactEmail, licenseNumber: f.licenseNumber, notes: f.notes, leaveOff: f.leaveOff,
          look: f.look, headline: f.headline, blurb: f.blurb }),
      };
    }
  }
  if (want.has("statement")) {
    const own = await ownRows<typeof deliverableStatements.$inferSelect>(DOCUMENT_STATEMENT, businessId, ids);
    const mine = Array.from(own.keys());
    const units = byParent(await readChildren<typeof deliverableStatementUnits.$inferSelect>(T.units, businessId, mine), "deliverableId");
    const lines = byParent(await readChildren<typeof deliverableStatementLines.$inferSelect>(T.lines, businessId, mine), "deliverableId");
    const repairs = byParent(await readChildren<typeof deliverableStatementRepairs.$inferSelect>(T.repairs, businessId, mine), "deliverableId");
    const maint = byParent(await readChildren<typeof deliverableStatementMaintenance.$inferSelect>(T.maintenance, businessId, mine), "deliverableId");
    for (const [id, s] of Array.from(own)) {
      const lineOf = (l: typeof deliverableStatementLines.$inferSelect): LineItem => ({ label: l.label, amount: l.amount, ...held({ date: l.date, note: l.note }) });
      const ls = lines.get(id) ?? [];
      const income = ls.filter((l) => l.side === "other_income").map(lineOf);
      const spent = ls.filter((l) => l.side === "expense").map(lineOf);
      const fin = held({ rentDue: s.rentDue, rentCollected: s.rentCollected, arrears: s.arrears, collectionRatePct: s.collectionRatePct, otherIncome: s.otherIncomeTotal,
        grossIncome: s.grossIncome, expenses: s.expensesTotal, repairsCost: s.repairsCost, managementFee: s.managementFee, totalOut: s.totalOut, netToOwner: s.netToOwner, closingBalance: s.closingBalance });
      at(id).statement = {
        propertyName: s.propertyName, address: s.address, periodLabel: s.periodLabel,
        ...held({ landlordName: s.landlordName, managerName: s.managerName }),
        ...(units.get(id) ? { units: units.get(id)!.map((u) => ({ unit: u.unit, ...held({ tenant: u.tenant, rentDue: u.rentDue, rentPaid: u.rentPaid, leaseExpiry: u.leaseExpiry, status: u.status }) })) } : {}),
        ...(income.length ? { otherIncome: income } : {}),
        ...(spent.length ? { expenses: spent } : {}),
        ...(repairs.get(id) ? { repairs: repairs.get(id)!.map((r) => ({ ...held({ date: r.date }), description: r.description, ...held({ cost: r.cost, vendor: r.vendor }) })) } : {}),
        ...(maint.get(id) ? { maintenance: maint.get(id)!.map((m) => ({ description: m.description, ...held({ urgency: m.urgency as MaintenanceRow["urgency"], estimate: m.estimate }) })) } : {}),
        ...held({ managementFeePct: s.managementFeePct, managementFeeFlat: s.managementFeeFlat, openingBalance: s.openingBalance, notes: s.notes }),
        ...(Object.keys(fin).length ? { financials: fin } : {}),
      };
    }
  }
  if (want.has("survey")) {
    const own = await ownRows<typeof deliverableSurveys.$inferSelect>(DOCUMENT_SURVEY, businessId, ids);
    const rows = await readChildren<typeof deliverableSurveyRows.$inferSelect>(T.surveyRows, businessId, ids);
    const spaces = byParent(await readChildren<typeof deliverableSurveySpaces.$inferSelect>(SPACES, businessId, rows.map((r) => r.id)), "surveyRowId");
    const byDoc = byParent(rows, "deliverableId");
    for (const id of ids) {
      const s = own.get(id);
      const list = byDoc.get(id);
      if (!s && !list) continue;
      at(id).survey = {
        ...(s ? held({ presentedBy: s.presentedBy, criteria: s.criteria, sourceName: s.sourceName, coverBasis: s.coverBasis, basedOn: s.basedOn, followUps: s.followUps, followUpTaskIds: s.followUpTaskIds }) : {}),
        properties: (list ?? []).map((r) => ({
          address: r.address,
          ...held({ listingId: r.listingId == null ? null : String(r.listingId), town: r.town, sourceFile: r.sourceFile, status: r.status, propertyDescription: r.propertyDescription, notes: r.notes, fits: r.fits, tradeOffs: r.tradeOffs,
            shortlistRole: r.shortlistRole as SurveyProperty["shortlistRole"], toured: r.toured, availableAsOf: r.availableAsOf }),
          spaces: (spaces.get(r.id) ?? []).map((x) => ({
            label: x.label,
            ...held({ sfMin: x.sfMin, sfMax: x.sfMax, rate: x.rate, rateMin: x.rateMin, rateMax: x.rateMax, rateUnit: x.rateUnit as SurveySpace["rateUnit"], maxContiguousSf: x.maxContiguousSf,
              serviceType: x.serviceType, basis: x.basis, dateAvailable: x.dateAvailable, leaseType: x.leaseType, description: x.description }),
          })),
        })),
      };
    }
  }
  if (want.has("clientPage")) {
    for (const [id, c] of Array.from(await ownRows<typeof deliverableClientPages.$inferSelect>(DOCUMENT_CLIENT_PAGE, businessId, ids))) {
      at(id).clientPage = held({ sourceName: c.sourceName, fromSurvey: c.fromSurvey, client: c.client, look: c.look,
        rentUnit: c.rentUnit as ClientPageValues["rentUnit"], sourceAt: c.sourceAt ? c.sourceAt.toISOString() : null });
    }
  }
  if (want.has("requirement")) {
    const own = await ownRows<typeof deliverableRequirements.$inferSelect>(DOCUMENT_REQUIREMENT, businessId, ids);
    if (own.size) {
      const { SEARCH, requirementOfFacts } = await import("./entities/search");
      const { ruleOf, featureOf } = await import("./entities/searchParts");
      const mine = Array.from(own.keys());
      const rules = byParent(await readChildren<typeof deliverableRequirementPlaceRules.$inferSelect>(T.rules, businessId, mine), "deliverableId");
      const features = byParent(await readChildren<typeof deliverableRequirementFeatures.$inferSelect>(T.features, businessId, mine), "deliverableId");
      for (const [id, r] of Array.from(own)) {
        // Read as the search's own columns are read (its contract's projection), so the copy and the search compare value for value.
        const facts = SEARCH.project(r as unknown as Record<string, unknown>).facts;
        const pr = (rules.get(id) ?? []).map((x) => ruleOf(x as unknown as Record<string, unknown>));
        const fe = (features.get(id) ?? []).map((x) => featureOf(x as unknown as Record<string, unknown>));
        at(id).requirement = requirementOfFacts({ ...facts, placeRules: pr.length ? pr : null, features: fe.length ? fe : null });
      }
    }
  }
  if (want.has("omReview")) {
    const own = await ownRows<typeof deliverableOmReviews.$inferSelect>(DOCUMENT_OM_REVIEW, businessId, ids);
    const claims = byParent(await readChildren<typeof deliverableOmClaims.$inferSelect>(T.claims, businessId, Array.from(own.keys())), "deliverableId");
    for (const [id, r] of Array.from(own)) {
      const list = claims.get(id) ?? [];
      const hasClaims = list.length > 0 || r.claimTitle != null || r.offeredFor != null;
      at(id).omReview = {
        ...held({ sourceFileName: r.sourceFileName, comparedFileName: r.comparedFileName }),
        ...(hasClaims ? {
          claims: {
            title: r.claimTitle ?? null,
            ...Object.fromEntries(CLAIM_FIGURES.map((k) => [k, null])),
            ...Object.fromEntries(list.map((c) => [c.figure, { value: c.value, raw: c.raw }])),
            ...(r.offeredFor ? { offeredFor: r.offeredFor as "lease" | "sale" } : {}),
          } as OmClaims,
        } : {}),
      };
    }
  }
  if (want.has("detail")) {
    for (const [id, d] of Array.from(await ownRows<typeof deliverableDetails.$inferSelect>(DOCUMENT_DETAIL, businessId, ids))) {
      at(id).detail = held({ listingKey: d.listingKey, periodFrom: d.periodFrom, periodTo: d.periodTo, note: d.note, propertyLabel: d.propertyLabel, periodLabel: d.periodLabel,
        audience: d.audience as DetailValues["audience"], audienceName: d.audienceName, scope: d.scope, draftLabel: d.draftLabel });
    }
  }
  if (want.has("pageRows")) {
    const rows = await readChildren<typeof deliverableClientPageRows.$inferSelect>(T.pageRows, businessId, ids);
    const checks = byParent(await readChildren<typeof deliverableClientPageChecks.$inferSelect>(CHECKS, businessId, rows.map((r) => r.id)), "pageRowId");
    for (const [id, list] of Array.from(byParent(rows, "deliverableId"))) {
      at(id).pageRows = list.map((r) => ({
        address: r.address, town: r.town, state: r.state, zip: r.zip, spaceUse: r.spaceUse, sfMin: r.sfMin, sfMax: r.sfMax, contigSf: r.contigSf, rentMin: r.rentMin, rentMax: r.rentMax,
        leaseStructure: r.leaseStructure, availability: r.availability,
        ...held({ leaseType: r.leaseType, leaseTerm: r.leaseTerm, listingId: r.listingId == null ? null : String(r.listingId), sourceFile: r.sourceFile, floor: r.floor }),
        clearHeightFt: r.clearHeightFt, dockDoors: r.dockDoors, gradeDoors: r.gradeDoors, yearBuilt: r.yearBuilt, parking: r.parking, buildingSf: r.buildingSf,
        leasingCompany: r.leasingCompany, contact: r.contact, contactPhone: r.contactPhone, lat: r.lat, lon: r.lon,
        checks: (checks.get(r.id) ?? []).map((c) => ({ label: c.label, value: c.value, ...held({ verdict: c.verdict as "meets" | "misses" | null }) })),
        ...held({ gone: r.gone }),
        ...(r.confirmedAt != null || r.confirmedLine != null
          ? { confirmed: { at: r.confirmedAt ?? "", line: r.confirmedLine ?? "", ...(r.confirmedGone ? { gone: true } : {}), ...(r.confirmedUnsaid ? { unsaid: true } : {}) } }
          : {}),
      }));
    }
  }
  if (want.has("carry")) {
    const rows = byParent(await readChildren<typeof deliverableCarryItems.$inferSelect>(T.carry, businessId, ids), "deliverableId");
    for (const [id, list] of Array.from(rows)) at(id).carry = list.map((c) => ({ dealId: c.dealId, item: c.item, from: c.source as CarryItem["from"], ...(c.notice ? { notice: true as const } : {}) }));
  }
  return out;
}

/** The own values of one document; an empty set when it has none. */
export async function valuesOf(businessId: number, id: number, parts?: readonly Part[]): Promise<DocumentValues> {
  return (await readDocumentValues(businessId, [id], parts)).get(id) ?? {};
}

// ── The old shape, for the readers that go over every value ─────────────────────

/** The row's own columns a document's values were kept beside. */
export type DocumentColumns = Pick<Deliverable, "id" | "kind" | "title"> & Partial<Pick<Deliverable,
  "dealId" | "searchId" | "tenancyId" | "templateId" | "fromUploadId" | "propertyId" | "fileKey" | "fileName" | "clientName" | "heldUntilShared" | "sharedAt" | "sharedById" | "offMarket">>;

/**
 * A DOCUMENT'S VALUES IN THE SHAPE ITS OLD JSON HAD (pure), each key as its writer named it, in the order the writer
 * wrote it, only the keys that hold a value: for draftChanges.ts (every value compared with the draft before's) and the
 * "make another like this" form (deliverablesRouter.ts inputsOf). The records it was built from are their ids; the needs it
 * was made for are their typed copy ({ typed }), as entities/search.ts copyOfRequirement makes it.
 */
export function inputsView(d: DocumentColumns, v: DocumentValues): Record<string, unknown> {
  const links = v.links ?? {};
  const own = (o: Record<string, unknown> | undefined) => o ?? {};
  const out: Record<string, unknown> = {};
  const put = (k: string, x: unknown) => { if (x !== undefined && x !== null && !(Array.isArray(x) && x.length === 0 && k !== "fields" && k !== "properties")) out[k] = x; };
  switch (d.kind) {
    case "offering_memorandum": Object.assign(out, own(v.memorandum)); break;
    case "bov": Object.assign(out, own(v.valuation)); break;
    case "property_report": {
      const { financials: _f, ...s } = v.statement ?? ({} as StatementValues);
      Object.assign(out, s);
      break;
    }
    case "flyer": {
      const { look: _l, headline: _h, blurb: _b, ...f } = v.flyer ?? ({} as FlyerValues);
      Object.assign(out, f);
      put("dealId", d.dealId); put("fromFileId", d.fromUploadId);
      break;
    }
    case "availability_survey": {
      const s = v.survey;
      put("title", d.title); put("presentedBy", s?.presentedBy); put("criteria", s?.criteria);
      put("requirement", v.requirement ? { typed: v.requirement } : undefined);
      put("clientName", d.clientName); put("properties", s?.properties);
      put("searchId", d.searchId); put("dealId", d.dealId); put("source", s?.sourceName); put("basis", s?.coverBasis);
      break;
    }
    case "client_page": {
      put("requirement", v.requirement ? { typed: v.requirement } : undefined);
      put("source", v.clientPage?.sourceName); put("fromSurvey", v.clientPage?.fromSurvey); put("searchId", d.searchId);
      put("listings", links.listing?.map(String));
      break;
    }
    default: {
      // A filled paper (a letter, a form, a packet, an addendum, a PDF made in the sandbox) and every other kind.
      const p = v.paper ?? {};
      put("dealId", d.dealId); put("tenancyId", d.tenancyId); put("templateId", d.templateId);
      put("fileKey", d.fileKey); put("fileName", d.fileName); put("packet", p.packetKey); put("packetKind", p.packetKind);
      put("documents", p.contents); put("templateIds", links.template);
      put("blanks", p.blanks);
      if (v.fields) out.fields = v.fields;
      put("onForm", p.onForm); put("leaseDated", p.leaseDated);
      put("earlierFiles", p.earlierFileKeys); put("dealIds", links.company);
      if (v.detail) Object.assign(out, held({ listingKey: v.detail.listingKey, from: v.detail.periodFrom, to: v.detail.periodTo, scope: v.detail.scope, draftLabel: v.detail.draftLabel,
        property: v.detail.propertyLabel, period: v.detail.periodLabel, audience: v.detail.audience }));
      if (v.omReview?.comparedFileName) Object.assign(out, held({ aSource: v.omReview.sourceFileName, bSource: v.omReview.comparedFileName }));
      else if (v.omReview) Object.assign(out, held({ sourceFile: v.omReview.sourceFileName, claims: v.omReview.claims }));
      put("heldUntilShared", d.heldUntilShared); put("offMarket", d.offMarket);
    }
  }
  return out;
}

/** The documents' values in their old shape (inputsView), by id: one read of each part for all of them. */
export async function documentInputs(businessId: number, rows: DocumentColumns[]): Promise<Map<number, Record<string, unknown>>> {
  const values = await readDocumentValues(businessId, rows.map((r) => r.id));
  return new Map(rows.map((r) => [r.id, inputsView(r, values.get(r.id) ?? {})] as const));
}

