/**
 * EVERY WRITE OF A PAGE, THROUGH ITS STORE (entity contracts, G3.8, 10-17).
 *
 * The page's contract is entities/horizontal/page.ts; this file is its doors, the only code that writes the `microsites`
 * table (retiredLegacy.test.ts holds it):
 *  - `makePage`: a new page, its address made once (unique across every account: /s/<slug> has no account in it), the look
 *    a new page takes (the default design, as every page made since the design has), logged as "create";
 *  - `changePage`: some of its facts changed, one line per fact that actually moved (a sentence's typed facts, his edit on
 *    the screen, a rewrite of its words, the automatic site update), each under its op;
 *  - `publishPage` / `unpublishPage`: where it stands, its own door (a publish from chat is held for his yes before it
 *    gets here, rule 6; a press on the screen is his yes);
 *  - `withdrawPage`: marked withdrawn, never deleted (rule 5): its address stops answering and it leaves every list;
 *  - `countPageView` and `keepGrowthState`: the row's own bookkeeping (a visit counted; the automatic site updates' state),
 *    written through the store and never on the record of changes (no fact moved).
 *
 * "Undo" of any of them is the record of changes' one undo (answer_changes undo #N, store.ts undoEntityChange): the facts a
 * change moved go back, a page made is withdrawn again, a withdrawn page comes back. Nothing here sends anything.
 *
 * And the one typed reading of a page row every reader uses (`pageView`): its sections, its look and colour, and the facts
 * it states, from their own columns; its key figures and tables of facts from their own rows (`pageFigures`, step 6), and
 * the automatic site updates' state from its typed columns and rows (`keepGrowthState` writes them). Nothing reads them from
 * the old lists or object any more.
 */
import type { Actor } from "./_core/actorScope";
import { nanoid } from "nanoid";
import { pageFactTableRows, pageFactTables, pageGrowthAnswers, pageGrowthEvents, pageKeyFacts, type Microsite } from "../drizzle/schema";
import { PAGE, PAGE_DETAIL_FIELDS, PAGE_STORE, type PageKind } from "./entities/horizontal/page";
import { RefusedWrite, type StoreCtx, type UpdateCtx, type Written } from "./entities/store";
import { appendChildren, byParent, readChildren, writeChildList, type ChildTable } from "./entities/childRows";
import { inOneTransaction } from "./tenant";
import { slugExists } from "./db";
import type { SiteGrowthState } from "./siteGrowth";
import { nullsStated } from "./entities/stated";

/**
 * HIS PAGES, AS THE READERS READ THEM (G3.14c): through the page's store (scoped to his business; a withdrawn page is none),
 * each handed back as the row it is (store.ts columnsOf), newest first. Every reader of his pages reads here.
 */
export async function pageRows(businessId: number): Promise<Microsite[]> {
  return (await PAGE_STORE.rows(businessId)) as Microsite[];
}
import { DEFAULT_TEMPLATE, type PageTemplate } from "./pageDesign";
import type { MicrositeSection } from "./micrositeSections";
import type { MicrositeDetails } from "./micrositeDetails";

/** A value given as none (null, undefined, nothing typed) is left out: a new page keeps no column for it. Pure. */
const given = (v: unknown) => v !== null && v !== undefined && !(typeof v === "string" && !v.trim());

/** Letters and digits of a name, as an address (/s/<slug>). parse-only: slug characters. Pure. */
export function slugify(s: string): string {
  // parse-only: slug / file name characters
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "page";
}

/** An address no page of any account has yet: the name's own, else with five letters after it. */
export async function uniqueSlug(base: string): Promise<string> {
  const slug = slugify(base);
  return (await slugExists(slug)) ? `${slug}-${nanoid(5).toLowerCase()}` : slug;
}

/** What a maker hands over: the page's facts by the contract's names, the facts it states among them. */
export type NewPage = {
  templateType: PageKind; title: string; slugBase: string;
  targetKeyword?: string | null; metaDescription?: string | null; heroHeadline?: string | null; heroSubhead?: string | null; ctaText?: string | null;
  sections: MicrositeSection[]; look?: PageTemplate | null; accent?: string | null; paletteKey?: string | null;
  eventId?: number | null; dealId?: number | null;
  details?: MicrositeDetails | null;
  /** The home site's automatic site updates' first state (siteGrowth.ts ensureSiteDraft), written with the page. */
  growth?: SiteGrowthState | null;
  status: "draft" | "published";
};

/** The page's facts as the store takes them: none of a fact given as none. Pure. */
function factsOf(p: Omit<NewPage, "slugBase" | "details" | "growth"> & { slug: string }, details: MicrositeDetails | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) if (given(v)) out[k] = v;
  for (const k of PAGE_DETAIL_FIELDS) {
    const v = (details as Record<string, unknown> | null | undefined)?.[k];
    if (given(v)) out[k] = v;
  }
  return out;
}

/* ── The page's key figures and tables of facts: child rows (step 6, 10-19) ─────────────────────────────────────── */

export type KeyFact = { label: string; value: string };
export type FactTable = { heading: string; columns: string[]; rows: string[][] };
/** A page's key figures and tables of facts on file, in its order. */
export type PageFigures = { keyFacts: KeyFact[]; tables: FactTable[] };

const KEY_FACT_ROWS: ChildTable = { table: pageKeyFacts, parent: pageKeyFacts.micrositeId, business: pageKeyFacts.businessId, position: pageKeyFacts.position };
const FACT_TABLE_ROWS: ChildTable = { table: pageFactTables, parent: pageFactTables.micrositeId, business: pageFactTables.businessId, position: pageFactTables.position };
const FACT_TABLE_LINES: ChildTable = { table: pageFactTableRows, parent: pageFactTableRows.factTableId, business: pageFactTableRows.businessId, position: pageFactTableRows.position };

/** The key figures and tables of a page, written once with the page (a page's figures are not changed after it is made). */
async function writePageFigures(businessId: number, id: number, details: MicrositeDetails | null | undefined): Promise<void> {
  const keyFacts = details?.keyFacts ?? [];
  const tables = details?.tables ?? [];
  await writeChildList(KEY_FACT_ROWS, businessId, id, keyFacts.map((f) => ({ label: f.label, value: f.value })));
  await writeChildList(FACT_TABLE_ROWS, businessId, id, tables.map((t) => ({ heading: t.heading, columnNames: t.columns })));
  if (!tables.length) return;
  const made = await readChildren<typeof pageFactTables.$inferSelect>(FACT_TABLE_ROWS, businessId, [id]);
  for (const t of made) await writeChildList(FACT_TABLE_LINES, businessId, t.id, tables[t.position].rows.map((cells) => ({ cells })));
}

/** THE KEY FIGURES AND TABLES OF THESE PAGES, from their own rows, by page id (a page with none has empty lists). */
export async function pageFigures(businessId: number, ids: number[]): Promise<Map<number, PageFigures>> {
  const [facts, tables] = await Promise.all([
    readChildren<typeof pageKeyFacts.$inferSelect>(KEY_FACT_ROWS, businessId, ids),
    readChildren<typeof pageFactTables.$inferSelect>(FACT_TABLE_ROWS, businessId, ids),
  ]);
  const lines = byParent(await readChildren<typeof pageFactTableRows.$inferSelect>(FACT_TABLE_LINES, businessId, tables.map((t) => t.id)), "factTableId");
  const factsOf = byParent(facts, "micrositeId"), tablesOf = byParent(tables, "micrositeId");
  return new Map(ids.map((id) => [id, {
    keyFacts: (factsOf.get(id) ?? []).map((f) => ({ label: f.label, value: f.value })),
    tables: (tablesOf.get(id) ?? []).map((t) => ({ heading: t.heading, columns: t.columnNames, rows: (lines.get(t.id) ?? []).map((r) => r.cells) })),
  }]));
}

/** ONE PAGE'S FACTS, WHOLE: its own columns (pageView) with its key figures and tables from their rows. */
export async function pageDetails(businessId: number, row: Record<string, unknown> & { id: number }): Promise<MicrositeDetails> {
  const figures = (await pageFigures(businessId, [row.id])).get(row.id)!;
  return { ...pageView(row).details, keyFacts: figures.keyFacts, tables: figures.tables };
}

/**
 * A NEW PAGE, THROUGH THE STORE: checked against the contract, written with its line on the record of changes in one
 * transaction, its key figures and tables of facts as its rows and, for the home site, the automatic site updates' first
 * state, in the same transaction. A page made with no look takes the default design (pageDesign.ts DEFAULT_TEMPLATE), as
 * every page has since the design came. A published one is stamped with the moment. A refusal is thrown (RefusedWrite).
 */
export async function makePage(businessId: number, p: NewPage, ctx: StoreCtx = {}): Promise<Microsite> {
  const { slugBase, details, growth, ...rest } = p;
  const refused = await notOnSite(businessId, (rest as { dealId?: unknown }).dealId);
  if (refused) throw new RefusedWrite(refused);
  const slug = await uniqueSlug(slugBase);
  const facts = factsOf({ ...rest, slug, look: rest.look ?? DEFAULT_TEMPLATE }, details);
  return inOneTransaction(businessId, async () => {
    const w = await PAGE_STORE.create(businessId, facts, { ...ctx, columns: { ...(ctx.columns ?? {}), ...(growth ? growthColumns(growth) : {}), ...(p.status === "published" ? { publishedAt: new Date() } : {}) } });
    if (!w.ok) throw new RefusedWrite(w.refused);
    const row = w.row as unknown as Microsite;
    await writePageFigures(businessId, row.id, details);
    if (growth) await writeGrowthRows(businessId, row.id, growth);
    return row;
  });
}

/** Some facts of a page changed (null takes one off), one line per fact that moved. Returns the store's answer. */
export async function changePage(businessId: number, id: number, patch: Record<string, unknown>, ctx: UpdateCtx = {}): Promise<Written> {
  const refused = await notOnSite(businessId, patch.dealId);
  if (refused) return { ok: false, refused } as Written;
  return PAGE_STORE.update(businessId, id, patch, { op: "edit", clear: nullsStated(patch), ...ctx });
}

/**
 * A PAGE ADVERTISES ONLY WHAT HE MAY ADVERTISE (tracker 21-25 W2; TRACE item 7: a report space was a page "for lease"): a page tied to a
 * deal is written only when his trade's own rule says that deal may go on his site (verticals' notOnSiteWhy; a brokerage's notForSite).
 * Every page door asks it (makePage, changePage, keepGrowthState); a market space is never a page's deal. Null when the page may be
 * written; the reason, said plainly, when not. A failed read throws.
 */
export async function notOnSite(businessId: number, dealId: unknown): Promise<string | null> {
  const id = typeof dealId === "number" ? dealId : Number(dealId);
  if (dealId == null || dealId === "" || !Number.isInteger(id) || id <= 0) return null;
  const { moduleObjectFor } = await import("./verticalModule");
  const trade = await moduleObjectFor(businessId);
  const why = trade?.notOnSiteWhy ? await trade.notOnSiteWhy(businessId, id) : null;
  return why ? `Not written: ${why}.` : null;
}

/** A page made public now (rule 6: his yes came before this door). */
export function publishPage(businessId: number, id: number, ctx: StoreCtx = {}): Promise<Written> {
  return PAGE_STORE.update(businessId, id, { status: "published", publishedAt: new Date().toISOString() }, { ...ctx, op: "publish", domain: true });
}

/** A page made a draft again: its address stops answering for anyone but him. */
export function unpublishPage(businessId: number, id: number, ctx: StoreCtx = {}): Promise<Written> {
  return PAGE_STORE.update(businessId, id, { status: "draft" }, { ...ctx, op: "unpublish", domain: true });
}

/** A page withdrawn: marked, never deleted; out of every list and its address answers no one. */
export function withdrawPage(businessId: number, id: number, ctx: StoreCtx = {}): Promise<Written> {
  return PAGE_STORE.remove(businessId, id, ctx);
}

/** One visit counted on a public page: bookkeeping, through the store, its time of last change kept as it was. */
export async function countPageView(site: Pick<Microsite, "id" | "businessId" | "views" | "updatedAt">): Promise<void> {
  // rule4-ok: the view counter this door itself keeps (NOT NULL, starts at 0), raised by one
  const w = await PAGE_STORE.write(site.businessId, site.id, {}, { columns: { views: (site.views ?? 0) + 1, updatedAt: site.updatedAt } });
  if (!w.ok) throw new Error(w.refused);
}

/* ── The automatic site updates' own state (siteGrowth.ts): typed columns and child rows (step 6, 10-19) ─────────── */

const GROWTH_ANSWER_ROWS: ChildTable = { table: pageGrowthAnswers, parent: pageGrowthAnswers.micrositeId, business: pageGrowthAnswers.businessId, position: pageGrowthAnswers.position, removedAt: pageGrowthAnswers.removedAt };
const GROWTH_EVENT_ROWS: ChildTable = { table: pageGrowthEvents, parent: pageGrowthEvents.micrositeId, business: pageGrowthEvents.businessId, position: pageGrowthEvents.position };

/** The state's own columns on the page's row. Pure. */
function growthColumns(g: SiteGrowthState): Record<string, unknown> {
  return { growthPaused: g.paused, growthLastRunAt: g.lastRunAt ? new Date(g.lastRunAt) : null, growthLastScore: g.lastScore };
}

/** The state's rows: the answers as they now are (one no longer carried is marked removed), the history's new lines added. */
async function writeGrowthRows(businessId: number, id: number, g: SiteGrowthState): Promise<void> {
  await writeChildList(GROWTH_ANSWER_ROWS, businessId, id, g.answers.map((a) => ({ question: a.q, answer: a.a, sourceKind: a.source.kind, sourceIds: a.source.ids ?? null })));
  await appendChildren(GROWTH_EVENT_ROWS, businessId, id, g.history.map((e) => ({ at: new Date(e.at), kind: e.kind, summary: e.summary })));
}

/**
 * THE AUTOMATIC SITE UPDATES' STATE OF A PAGE, read from its columns (the row given) and its rows: paused, the last pass and
 * its score, the answers it carries and its whole history, in order.
 */
export async function growthOf(businessId: number, row: Pick<Microsite, "id" | "growthPaused" | "growthLastRunAt" | "growthLastScore">): Promise<SiteGrowthState> {
  const [answers, history] = await Promise.all([
    readChildren<typeof pageGrowthAnswers.$inferSelect>(GROWTH_ANSWER_ROWS, businessId, [row.id]),
    readChildren<typeof pageGrowthEvents.$inferSelect>(GROWTH_EVENT_ROWS, businessId, [row.id]),
  ]);
  const at = row.growthLastRunAt as Date | string | null;
  return {
    paused: row.growthPaused === true,
    lastRunAt: at == null ? null : new Date(at).toISOString(),
    lastScore: row.growthLastScore ?? null,
    answers: answers.map((a) => ({ q: a.question, a: a.answer, source: { kind: a.sourceKind as SiteGrowthState["answers"][number]["source"]["kind"], ...(a.sourceIds ? { ids: a.sourceIds } : {}) } })),
    history: history.map((e) => ({ at: new Date(e.at).toISOString(), kind: e.kind as SiteGrowthState["history"][number]["kind"], summary: e.summary })),
  };
}

/**
 * THE AUTOMATIC SITE UPDATES' OWN STATE (siteGrowth.ts): its columns on the row as bookkeeping and its rows, with any facts
 * changed beside it in the same transaction (the sections a growth pass rewrote), logged under `op` when a fact moved.
 */
export async function keepGrowthState(businessId: number, id: number, growth: SiteGrowthState, facts: Record<string, unknown> = {}, ctx: UpdateCtx = {}): Promise<Written> {
  const refused = await notOnSite(businessId, facts.dealId);
  if (refused) return { ok: false, refused } as Written;
  return inOneTransaction(businessId, async () => {
    const w = await PAGE_STORE.update(businessId, id, facts, { clear: nullsStated(facts), ...ctx, columns: { ...(ctx.columns ?? {}), ...growthColumns(growth) } });
    if (w.ok) await writeGrowthRows(businessId, id, growth);
    return w;
  });
}

/** A page's typed reading: what every reader of a page row takes from its own columns. */
export type PageView = {
  sections: MicrositeSection[];
  /** None: a page made before the design keeps its first look. */
  look: PageTemplate | null;
  accent: string | null;
  details: MicrositeDetails;
};

/**
 * A PAGE ROW, READ AS ITS TYPES (the contract's projection): its sections, its look and colour, and the facts it states.
 * A fact not on file is none, never a guess. Pure.
 */
export function pageView(row: Record<string, unknown>): PageView {
  const f = PAGE.project(row).facts as Record<string, unknown>;
  const details: Record<string, unknown> = {};
  for (const k of PAGE_DETAIL_FIELDS) details[k] = f[k] ?? null;
  return {
    sections: (f.sections as MicrositeSection[] | null | undefined) ?? [],
    look: (f.look as PageTemplate | null | undefined) ?? null,
    accent: (f.accent as string | null | undefined) ?? null,
    details: details as MicrositeDetails,
  };
}

/** The retired JSON columns (step 6), never handed to a screen. */
type Retired = "oldContentJson" | "oldDetails" | "oldKeyFacts" | "oldFactTables";

/**
 * A PAGE AS THE SCREENS READ IT (web and phone, rule 10: the same shape as before): the row, with its sections where the
 * screens read them (`contentJson`) and the facts it states as one object (`details`), from their own columns and its key
 * figures and tables from their rows (`figures`, pageFigures).
 */
export function pageWire<T extends Record<string, unknown>>(row: T, figures: PageFigures): Omit<T, Retired> & { contentJson: MicrositeSection[]; details: MicrositeDetails; priceFree: boolean | null } {
  const v = pageView(row);
  const { oldContentJson: _c, oldDetails: _d, oldKeyFacts: _k, oldFactTables: _t, ...rest } = row as Record<string, unknown>;
  return { ...(rest as Omit<T, Retired>), contentJson: v.sections, details: { ...v.details, keyFacts: figures.keyFacts, tables: figures.tables }, priceFree: v.details.free ?? null };
}

/** Pages as the screens read them, their figures read in one go. */
export async function pageWires<T extends Record<string, unknown> & { id: number }>(businessId: number, rows: T[]): Promise<Array<ReturnType<typeof pageWire<T>>>> {
  const figures = await pageFigures(businessId, rows.map((r) => r.id));
  return rows.map((r) => pageWire(r, figures.get(r.id)!));
}

/** A line on the record of changes about a page, as undo reads it. */
export type PageChangeLine = { id: number; kind: string; recordId: number; op: string; before: unknown; patch: unknown; after: unknown; status: string };

/**
 * THE NEWEST CHANGE OF A KIND STILL ON A PAGE (op "grow": the last automatic site update): applied, not undone, no undo
 * itself. Null when there is none. `changedSince`: a later change that moved one of the same facts (his own edit since),
 * which an undo of this one would write over. A read that fails throws.
 */
export async function lastPageChange(businessId: number, id: number, op: string): Promise<(PageChangeLine & { changedSince: boolean }) | null> {
  const { getDb } = await import("./db");
  const { recordChanges } = await import("../drizzle/schema");
  const { and, desc, eq, gt, isNull } = await import("drizzle-orm");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const mine = and(eq(recordChanges.businessId, businessId), eq(recordChanges.kind, PAGE.changeKind), eq(recordChanges.recordId, id), eq(recordChanges.status, "applied"), isNull(recordChanges.undoesId));
  const [last] = await db.select().from(recordChanges).where(and(mine, eq(recordChanges.op, op))).orderBy(desc(recordChanges.id)).limit(1);
  if (!last) return null;
  const moved = Object.keys((last.patch ?? {}) as object);
  const later = await db.select({ patch: recordChanges.patch }).from(recordChanges).where(and(mine, gt(recordChanges.id, last.id)));
  const changedSince = later.some((l) => Object.keys((l.patch ?? {}) as object).some((f) => moved.indexOf(f) >= 0));
  return { ...(last as unknown as PageChangeLine), changedSince };
}

/** For Claude: the change's number and how it is undone (the record of changes' one undo). Empty with no change. Pure. */
export function pageUndoNote(changeId: number | null | undefined): string {
  return changeId ? `this is change #${changeId}; to undo it, answer_changes {"answer":"undo","change":"${changeId}"}.` : "";
}

/** Who made a change, in his words, by its typed actor. */
const ACTOR_SAID: Record<Actor, string> = { owner: "you", claude: "Claude", crew: "your crew" };

/** What a page's change was, in his words, by the door's own op (our codes, never his words). */
const OP_SAID: Record<string, string> = {
  create: "made", draft: "drafted", edit: "changed", edit_details: "its facts changed", edit_copy: "its words changed", set_palette: "its colours changed",
  regenerate: "rewritten", rewrite: "rewritten", dress: "its look or photos changed", replace: "text replaced", publish: "published",
  unpublish: "taken down", remove: "withdrawn", restore: "brought back", grow: "updated by the automatic site updates", seo_frame: "its search frame rewritten",
};

/**
 * WHO CHANGED A PAGE LAST, AND HOW (the page door's status view): its newest line on the record of changes, with the day, said by the
 * line's own typed actor (tracker 21-25, 1ck 3; _core/actorScope.ts): "you" (owner), "Claude" or "your crew". A line from before the
 * actor was kept says no one (rule 18: never "you"); a page with no line says so. A read that fails throws.
 */
export async function pageLastChangedBy(businessId: number, id: number, tz?: string | null): Promise<string> {
  const { getDb } = await import("./db");
  const { recordChanges } = await import("../drizzle/schema");
  const { and, desc, eq } = await import("drizzle-orm");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [last] = await db.select({ op: recordChanges.op, actor: recordChanges.actor, at: recordChanges.createdAt, undoesId: recordChanges.undoesId })
    .from(recordChanges).where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.kind, PAGE.changeKind), eq(recordChanges.recordId, id)))
    .orderBy(desc(recordChanges.id)).limit(1);
  if (!last) return "its changes are not on file";
  const what = last.undoesId ? "put back" : OP_SAID[last.op] ?? "changed";
  const day = new Date(last.at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...(tz ? { timeZone: tz } : {}) });
  const by = last.actor ? ACTOR_SAID[last.actor as Actor] : undefined;
  return `${what}${by ? ` by ${by}` : ""}, ${day}`;
}

/**
 * A PAGE THE CREW MADE GOES PUBLIC ONLY ON HIS YES (rule 6; the desk's decision, 10-17): the weekly blog post, the answer
 * pages and the review wall are made as drafts, and their publish is held through the one publish door (publish_content,
 * kind page) under Waiting for you. Nothing is public until he says yes; his yes runs publish_content, which publishes it
 * through the page's store. Returns the held item's id, or null when it could not be held (the page stays a draft).
 */
export async function holdPagePublish(businessId: number, page: { id: number; title: string; slug: string }, said: string): Promise<number | null> {
  const { saveHeldStep } = await import("./heldSteps");
  const { ENV } = await import("./_core/env");
  return saveHeldStep(businessId, {
    tool: "publish_content", args: { kind: "page", id: page.id, what: page.title }, said,
    why: "a page goes public under the business's name", shown: `Publish "${page.title}" at ${ENV.appUrl}/s/${page.slug}`,
  });
}
