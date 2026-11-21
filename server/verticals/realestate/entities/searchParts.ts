/**
 * A CLIENT SEARCH'S ROWS, WRITTEN AND READ WITH IT (0046, 10-19; rule 14: values are typed columns).
 *
 * Until 0046 a search kept its says (`criteria`), each need's class (`needs`), and the place rules and named needs of the
 * requirement as it stands (`placeRules`, `features`) as JSON on its own row. Each is a row of its own now, a child of the
 * search by id in the order it was in, every part a typed column:
 *   - a say: a searchSays row (SEARCH_SAY), its place rules and named needs searchSayPlaceRules and searchSayFeatures rows;
 *   - a need's class: a searchNeedClasses row (SEARCH_NEED_CLASS);
 *   - a place rule and a named need of the requirement as it stands: searchPlaceRules and searchFeatureNeeds rows.
 * The requirement as it stands is worked out from the says (search.ts requirementFactsOf) and written in the same
 * transaction as the says: its figures into the search's columns, its rules and named needs into their rows.
 *
 * WRITTEN HERE ONLY (openSearchRecord, changeSearchRecord), through each table's store, in one transaction, each row's change
 * logged by its store. A row a write no longer holds (an undo) is marked taken off, never deleted (rule 5). READ HERE ONLY
 * (partsOf, withParts): a reader of a search reads its rows with it, as the requirement reader and every screen take them
 * (`criteria`, `needs`, `placeRules`, `features` beside the search's own facts).
 */
import { sameValue } from "../../../../shared/sameValue";
import { inOneTransaction } from "../../../tenant";
import type { Projection } from "../../../entities/defineEntity";
import type { EntityStore, StoreCtx, UpdateCtx, Written } from "../../../entities/store";
import { columnsOfFacts, partsOfTie, requirementFactsOf, requirementFields, SEARCH_SAY, tieOfNeed, type COUNTED, type FEATURE_NEED, type RequirementFacts } from "./search";
import {
  SEARCH_FEATURE_NEED_STORE, SEARCH_NEED_CLASS_STORE, SEARCH_PLACE_RULE_STORE, SEARCH_SAY_FEATURE_STORE, SEARCH_SAY_PLACE_RULE_STORE,
  SEARCH_SAY_STORE, SEARCH_STORE,
} from "./index";
import type { FieldTie, NeedClass, NeedClasses, PlaceRule, Requirement, TypedCriteria } from "../requirement";
import { FEATURE_KEYS } from "../requirement";
import type { z } from "zod";
import { nullsStated } from "../../../entities/stated";
import { syncChildRows } from "../../../entities/childSync";

type Facts = Record<string, unknown>;
type FeatureNeed = z.infer<typeof FEATURE_NEED>;
type Counted = (typeof COUNTED)[number];

/** A search's rows, as the reader takes them. */
export type SearchParts = {
  /** Claude's typed reading of each say, in the order said; null for a say kept before the reading was kept. */
  criteria: Array<TypedCriteria | null>;
  /** Each need's class by its code, a later say winning. */
  needs: NeedClasses;
  /** The place rules of the requirement as it stands; null: none. */
  placeRules: PlaceRule[] | null;
  /** The named needs of the requirement as it stands, each with its class; null: none. */
  features: FeatureNeed[] | null;
};

// ── A say as its rows' facts, and back (pure) ────────────────────────────────────

/** Each count a say may hold, by its attribute: the columns of the figure needed and the figure preferred. */
const COUNT_COLUMNS: Record<Counted, { value: string; prefer: string }> = {
  clearHeightFt: { value: "clearHeightFt", prefer: "clearHeightPreferFt" },
  dockDoors: { value: "dockDoors", prefer: "dockDoorsPrefer" },
  parkingSpaces: { value: "parkingSpaces", prefer: "parkingPrefer" },
};
/** A band kept in percent (searchSays, 0189) and read as the fraction a must gives by; none when not said. Pure. */
const pctOf = (f: number | undefined): number | null => (typeof f === "number" && f > 0 ? Math.round(f * 10000) / 100 : null);
const fractionOf = (p: unknown): number | undefined => (typeof p === "number" && p > 0 ? Math.round(p * 100) / 10000 : undefined);

/** Every part a say keeps: the say's own contract's facts (rule 1, the lifecycle's S27), less its search and its place. */
const SAY_KEYS = Object.keys(SEARCH_SAY.facts).filter((k) => k !== "searchId" && k !== "position" && k !== "threadId" && k !== "madeBy");

/** One say as its row's facts (every part, none as null) and its place rules' and named needs' rows' facts, in order. Pure. */
export function sayRowFacts(t: TypedCriteria | null): { say: Facts; rules: Facts[]; features: Facts[] } {
  const say: Facts = Object.fromEntries(SAY_KEYS.map((k) => [k, null]));
  say.typed = t != null;
  if (!t) return { say, rules: [], features: [] };
  Object.assign(say, {
    client: t.client ?? null, unnamed: t.unnamed ?? null,
    sizeMinSf: t.size?.min ?? null, sizeMaxSf: t.size?.max ?? null, sizeApprox: t.size?.approx ?? null, sizeGives: t.size?.gives ?? null, sizeTolerancePct: pctOf(t.size?.tolerance),
    rentMax: t.rent?.max ?? null, rentFrom: t.rent?.from ?? null, rentStructure: t.rent?.structure ?? null, rentApprox: t.rent?.approx ?? null, rentAround: t.rent?.around ?? null, rentTolerancePct: pctOf(t.rent?.tolerance),
    budgetMax: t.budget?.max ?? null, budgetAllIn: t.budget?.allIn ?? null, budgetStructure: t.budget?.structure ?? null, budgetApprox: t.budget?.approx ?? null, budgetAround: t.budget?.around ?? null,
    priceMin: t.price?.min ?? null, priceMax: t.price?.max ?? null, priceStretch: t.price?.stretch ?? null, stretch: t.stretch ?? null,
    towns: t.towns ?? null, downtown: t.downtown ?? null, between: t.between ?? null, uses: t.use ?? null, kinds: t.kinds ?? null,
    counted: t.counted ? t.counted.map((c) => c.attribute) : null,
    moveIn: t.moveIn ?? null, moveInPrecision: t.moveInPrecision ?? null, notWanted: t.not ?? null, drops: t.drop ?? null, leftOut: t.leftOut ?? null, unsettled: t.unsettled ?? null,
  });
  for (const c of t.counted ?? []) {
    const cols = COUNT_COLUMNS[c.attribute];
    say[cols.value] = c.value ?? null;
    say[cols.prefer] = c.prefer ?? null;
  }
  return { say, rules: (t.area ?? []).map(ruleFacts), features: (t.features ?? []).map((f) => ({ key: f.key, label: f.label, countedFrom: f.of ?? null, atLeast: f.atLeast ?? null, ...tieFacts(f.tie) })) };
}

/** A named need's field tie as its row's facts (each part, none as null). Pure. */
function tieFacts(t: FieldTie | undefined): Facts {
  const p = partsOfTie(t);
  return { field: p.field ?? null, test: p.test ?? null, valueNumber: p.valueNumber ?? null, valueText: p.valueText ?? null, valueBool: p.valueBool ?? null, valueDate: p.valueDate ?? null, valueDatePrecision: p.valueDatePrecision ?? null };
}
/** A named need's field tie from its row's facts. Pure. */
const tieOfFacts = (x: Facts): FieldTie | undefined =>
  tieOfNeed({ field: x.field as string | null, test: x.test as string | null, valueNumber: x.valueNumber as number | null, valueText: x.valueText as string | null, valueBool: x.valueBool as boolean | null, valueDate: x.valueDate as string | null, valueDatePrecision: x.valueDatePrecision as string | null });

/** A place rule as its row's facts. Pure. */
export const ruleFacts = (r: PlaceRule): Facts => ({ rule: r.rule, of: r.of, miles: r.miles ?? null, atLat: r.at?.lat ?? null, atLon: r.at?.lon ?? null });
/** A place rule from its row's facts. Pure. */
export const ruleOf = (f: Facts): PlaceRule => ({
  rule: f.rule as PlaceRule["rule"], of: String(f.of),
  ...(f.miles != null ? { miles: f.miles as number } : {}),
  ...(f.atLat != null && f.atLon != null ? { at: { lat: f.atLat as number, lon: f.atLon as number } } : {}),
});

/** Only the parts that hold a value, as an object; null when none does. Pure. */
function held<T extends Facts>(o: T): Partial<T> | null {
  const out = Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)) as Partial<T>;
  return Object.keys(out).length ? out : null;
}

/** One say from its row's facts and its rules' and named needs' rows (each in order): the reader's TypedCriteria. Pure. */
export function sayOfRow(f: Facts, rules: Facts[], features: Facts[]): TypedCriteria | null {
  if (f.typed !== true) return null;
  const t: TypedCriteria = {};
  const put = <K extends keyof TypedCriteria>(k: K, v: unknown) => { if (v != null) t[k] = v as TypedCriteria[K]; };
  put("client", f.client);
  put("unnamed", f.unnamed);
  put("size", held({ min: f.sizeMinSf, max: f.sizeMaxSf, approx: f.sizeApprox, gives: f.sizeGives, tolerance: fractionOf(f.sizeTolerancePct) }));
  if (f.rentMax != null) t.rent = { max: f.rentMax as number, ...held({ from: f.rentFrom, structure: f.rentStructure, approx: f.rentApprox, around: f.rentAround, tolerance: fractionOf(f.rentTolerancePct) }) } as TypedCriteria["rent"];
  if (f.budgetMax != null) t.budget = { max: f.budgetMax as number, ...held({ allIn: f.budgetAllIn, structure: f.budgetStructure, approx: f.budgetApprox, around: f.budgetAround }) } as TypedCriteria["budget"];
  put("price", held({ min: f.priceMin, max: f.priceMax, stretch: f.priceStretch }));
  put("stretch", f.stretch);
  put("towns", f.towns);
  put("downtown", f.downtown);
  put("between", f.between);
  put("use", f.uses);
  if (Array.isArray(f.counted)) {
    t.counted = (f.counted as Counted[]).map((attribute) => {
      const cols = COUNT_COLUMNS[attribute];
      return { attribute, ...(f[cols.value] != null ? { value: f[cols.value] as number } : {}), ...(f[cols.prefer] != null ? { prefer: f[cols.prefer] as number } : {}) };
    });
  }
  put("kinds", f.kinds);
  if (rules.length) t.area = rules.map(ruleOf);
  if (features.length) {
    t.features = features.map((x) => ({
      key: String(x.key), label: String(x.label),
      ...(x.countedFrom != null ? { of: x.countedFrom as string[] } : {}), ...(x.atLeast != null ? { atLeast: x.atLeast as number } : {}),
      ...(tieOfFacts(x) ? { tie: tieOfFacts(x) } : {}),
    }));
  }
  put("moveIn", f.moveIn);
  // How exact it was said (T6, 11-02); none on a say kept before: a day, as it always read.
  put("moveInPrecision", f.moveInPrecision);
  put("not", f.notWanted);
  put("drop", f.drops);
  put("leftOut", f.leftOut);
  put("unsettled", f.unsettled);
  return t;
}

/** A named need of the requirement as it stands as its row's facts, and back. Pure. */
export const featureFacts = (f: FeatureNeed): Facts => ({ key: f.key, label: f.label, countedFrom: f.countedFrom ?? null, atLeast: f.atLeast ?? null, ...tieFacts(tieOfNeed(f)), class: f.class });
export const featureOf = (f: Facts): FeatureNeed => ({
  key: String(f.key), label: String(f.label),
  ...(f.countedFrom != null ? { countedFrom: f.countedFrom as FeatureNeed["countedFrom"] } : {}),
  ...(f.atLeast != null ? { atLeast: f.atLeast as number } : {}),
  ...partsOfTie(tieOfFacts(f)),
  class: f.class as FeatureNeed["class"],
});

// ── Reading ──────────────────────────────────────────────────────────────────────

/** The rows of one store under the parents given, in order, each parent's own; a failed read is thrown, never "none". */
async function rowsUnder(store: EntityStore, businessId: number, parentFact: string, ids: number[]): Promise<Map<number, Projection[]>> {
  const out = new Map<number, Projection[]>();
  if (!ids.length) return out;
  const found = await store.find(businessId, { [parentFact]: ids });
  if (!Array.isArray(found)) throw new Error(`the ${store.contract.plural ?? store.contract.label} could not be read: ${found.refused}`);
  for (const p of found.sort((a, b) => Number(a.facts.position) - Number(b.facts.position))) {
    const of = Number(p.facts[parentFact]);
    out.set(of, [...(out.get(of) ?? []), p]);
  }
  return out;
}

/** The rows of the searches given (their says, classes, place rules and named needs), by search id. */
export async function partsOf(businessId: number, ids: number[]): Promise<Map<number, SearchParts>> {
  const says = await rowsUnder(SEARCH_SAY_STORE, businessId, "searchId", ids);
  const sayIds = Array.from(says.values()).flat().map((p) => p.id);
  // One after another: inside a write's transaction every read is on its one connection.
  const sayRules = await rowsUnder(SEARCH_SAY_PLACE_RULE_STORE, businessId, "sayId", sayIds);
  const sayFeatures = await rowsUnder(SEARCH_SAY_FEATURE_STORE, businessId, "sayId", sayIds);
  const classes = await rowsUnder(SEARCH_NEED_CLASS_STORE, businessId, "searchId", ids);
  const rules = await rowsUnder(SEARCH_PLACE_RULE_STORE, businessId, "searchId", ids);
  const features = await rowsUnder(SEARCH_FEATURE_NEED_STORE, businessId, "searchId", ids);
  const out = new Map<number, SearchParts>();
  for (const id of ids) {
    const r = (rules.get(id) ?? []).map((p) => ruleOf(p.facts));
    const f = (features.get(id) ?? []).map((p) => featureOf(p.facts));
    out.set(id, {
      criteria: (says.get(id) ?? []).map((s) => sayOfRow(s.facts, (sayRules.get(s.id) ?? []).map((p) => p.facts), (sayFeatures.get(s.id) ?? []).map((p) => p.facts))),
      needs: Object.fromEntries((classes.get(id) ?? []).map((p) => [String(p.facts.need), p.facts.class as NeedClass])),
      placeRules: r.length ? r : null,
      features: f.length ? f : null,
    });
  }
  return out;
}

/** A search's projection with its rows beside its facts (`criteria`, `needs`, `placeRules`, `features`). Pure. */
export const withPartsOf = (p: Projection, parts: SearchParts): Projection => ({ ...p, facts: { ...p.facts, ...parts } });

/** The searches' projections, each with its rows beside its facts, as every reader of a search takes them. */
export async function withParts(businessId: number, ps: Projection[]): Promise<Projection[]> {
  const parts = await partsOf(businessId, ps.map((p) => p.id));
  return ps.map((p) => withPartsOf(p, parts.get(p.id)!));
}

/** The searches matching the search form's filters, each with its rows; a refused filter is handed back. */
export async function findSearchRecords(businessId: number, filter: Record<string, unknown>): Promise<Projection[] | { refused: string }> {
  const found = await SEARCH_STORE.find(businessId, filter);
  return Array.isArray(found) ? withParts(businessId, found) : found;
}

/** One search by its id, with its rows; null when this business has none by that id. */
export async function getSearchRecord(businessId: number, id: number): Promise<Projection | null> {
  const p = await SEARCH_STORE.get(businessId, id);
  return p ? (await withParts(businessId, [p]))[0] : null;
}

// ── Writing ──────────────────────────────────────────────────────────────────────

/** A refused child write, thrown so the transaction leaves none of the search's rows: our fault, said. */
const ok = (w: Written, what: string): void => { if (!w.ok) throw new Error(`a client search's ${what} was not written: ${w.refused}`); };
/** Only the facts that hold a value (a new row takes no none). Pure. */
const given = (f: Facts): Facts => Object.fromEntries(Object.entries(f).filter(([, v]) => v != null));

/** A client search's list of rows through its store (entities/childSync.ts, the one writer of a parent's child rows). */
const syncRows = (store: EntityStore, businessId: number, parentFact: string, parentId: number, wanted: Facts[], ctx: StoreCtx, what: string, onCreate: Facts = {}): Promise<number[]> =>
  syncChildRows(store, businessId, parentFact, parentId, wanted, ctx, `a client search's ${what}`, onCreate);

/** Each need's class, by its code: the row of the same need written over where its class moved, a new need a new row. */
async function syncClasses(businessId: number, searchId: number, needs: NeedClasses, ctx: StoreCtx): Promise<void> {
  const every = await SEARCH_NEED_CLASS_STORE.find(businessId, { searchId: [searchId] }, { withRemoved: true });
  if (!Array.isArray(every)) throw new Error(`a client search's classes could not be read: ${every.refused}`);
  const current = every.filter((p) => p.bookkeeping.removedAt == null);
  let next = every.reduce((m, p) => Math.max(m, Number(p.facts.position) + 1), 0);
  for (const [need, cls] of Object.entries(needs)) {
    const had = current.find((p) => p.facts.need === need);
    if (had && had.facts.class === cls) continue;
    ok(had
      ? await SEARCH_NEED_CLASS_STORE.update(businessId, had.id, { class: cls }, ctx)
      : await SEARCH_NEED_CLASS_STORE.create(businessId, { searchId, position: next++, need, class: cls }, ctx), "classes");
  }
  for (const gone of current.filter((p) => !Object.prototype.hasOwnProperty.call(needs, String(p.facts.need)))) ok(await SEARCH_NEED_CLASS_STORE.remove(businessId, gone.id, ctx), "classes");
}

/** The search's rows made to hold the says and classes given and the requirement worked out from them. */
async function syncParts(businessId: number, searchId: number, req: Requirement, t: RequirementFacts, ctx: StoreCtx): Promise<SearchParts> {
  const says = req.criteria.map(sayRowFacts);
  // Each new say with the chat it was said in (#118), by the chat's own number, 0 included (1ei-a: threadScope.ts chatNumber); none: no chat.
  const { chatNumber } = await import("../../../_core/threadScope");
  const { turnUserId } = await import("../../../_core/turnPayload");
  const thread = chatNumber();
  const sayIds = await syncRows(SEARCH_SAY_STORE, businessId, "searchId", searchId, says.map((s) => s.say), ctx, "says", { threadId: thread, ...(thread != null || turnUserId() != null ? { madeBy: "him" } : {}) });
  for (let i = 0; i < sayIds.length; i++) {
    await syncRows(SEARCH_SAY_PLACE_RULE_STORE, businessId, "sayId", sayIds[i], says[i].rules, ctx, "place rules said");
    await syncRows(SEARCH_SAY_FEATURE_STORE, businessId, "sayId", sayIds[i], says[i].features, ctx, "named needs said");
  }
  // A NAMED NEED REPLACED TAKES ITS CLASS WITH IT (L62, the rerun's F7/06: "at least 300 amps" became "at least 400 amps" and the
  // class row of the 300 stayed on, an orphan): a class of a named need (our own key, feature:<key>) is kept only while that need is
  // among the search's named needs now, or is one of the built-in ones; the one taken off is marked, never deleted (syncClasses).
  const named = new Set((t.features ?? []).map((f) => String((f as { key?: unknown }).key ?? "")));
  // parse-only: our own feature: key form
  const keep = (need: string) => !need.startsWith("feature:") || named.has(need.slice(8)) || (FEATURE_KEYS as readonly string[]).indexOf(need.slice(8)) >= 0;
  const needs = Object.fromEntries(Object.entries(req.needs).filter(([k]) => keep(k))) as NeedClasses;
  await syncClasses(businessId, searchId, needs, ctx);
  await syncRows(SEARCH_PLACE_RULE_STORE, businessId, "searchId", searchId, (t.placeRules ?? []).map(ruleFacts), ctx, "place rules");
  await syncRows(SEARCH_FEATURE_NEED_STORE, businessId, "searchId", searchId, (t.features ?? []).map(featureFacts), ctx, "named needs");
  return { criteria: req.criteria, needs, placeRules: t.placeRules, features: t.features };
}

const NO_SAY = "Nothing was changed: a search needs at least one say.";

/**
 * A NEW CLIENT'S SEARCH: its facts (label, his words, whose, which deal), its says and classes as rows, and the requirement
 * worked out from them into its columns and rows, in one transaction. The result's `after` holds its rows.
 */
export async function openSearchRecord(businessId: number, facts: Facts, req: Requirement, ctx: StoreCtx = {}): Promise<Written> {
  if (!req.criteria.length) return { ok: false, refused: NO_SAY };
  return inOneTransaction(businessId, async () => {
    const t = requirementFactsOf(req);
    const w = await SEARCH_STORE.create(businessId, { ...facts, said: req.said }, { ...ctx, columns: { ...(ctx.columns ?? {}), ...columnsOfFacts(t) } });
    if (!w.ok) return w;
    const parts = await syncParts(businessId, w.id, req, t, { op: ctx.op, said: ctx.said });
    return { ...w, after: withPartsOf(w.after, parts) };
  });
}

/**
 * A SEARCH CHANGED: its facts given (label, whose, which deal, status), and, with `req`, its says and classes as they now
 * stand (his words with them), the requirement worked out from them into its columns and rows, in one transaction. The
 * says and classes it held are kept on the change's line (`$undo`) for its undo. The result's `after` holds its rows.
 */
export async function changeSearchRecord(businessId: number, id: number, patch: Facts, req: Requirement | null, ctx: UpdateCtx = {}): Promise<Written> {
  if (req && !req.criteria.length) return { ok: false, refused: NO_SAY };
  return inOneTransaction(businessId, async () => {
    if (!req) {
      const w = await SEARCH_STORE.update(businessId, id, patch, { ...ctx, clear: [...nullsStated(patch), ...(ctx.clear ?? [])] });
      return w.ok ? { ...w, after: (await withParts(businessId, [w.after]))[0] } : w;
    }
    const had = (await partsOf(businessId, [id])).get(id)!;
    const t = requirementFactsOf(req);
    // ONLY WHAT THE SAYS CHANGE IS WRITTEN (the owner 11-02: search 1744's move-in made a month cleared its kinds of space, medical and
    // office, kept on the search by the listing repair and in none of its says; its budget changed next cleared the move-in's precision
    // and words): the requirement as the says stood before this change and as they stand now, each worked out the same way, and only a
    // field that differs between the two is written. A need the says no longer state is one they take off (rule 2); a field the says
    // never held stays as it is on the search.
    const need = requirementFields(t);
    const wasNeed = requirementFields(requirementFactsOf({ criteria: had.criteria, needs: had.needs, said: req.said }));
    const moved = Object.fromEntries(Object.entries(need).filter(([k, v]) => !sameValue(wasNeed[k] ?? null, v ?? null)));
    const w = await SEARCH_STORE.update(businessId, id, { ...patch, said: req.said, ...(req.says ? { saidSays: req.says } : {}), ...moved }, {
      ...ctx, clear: [...nullsStated(moved), ...nullsStated(patch), ...(ctx.clear ?? [])], domain: true, undoState: { ...(ctx.undoState ?? {}), criteria: had.criteria, needs: had.needs },
    });
    if (!w.ok) return w;
    const parts = await syncParts(businessId, id, req, t, { op: ctx.op, said: ctx.said });
    return { ...w, after: withPartsOf(w.after, parts) };
  });
}
