/**
 * WHAT MAY BE DONE TO A CLIENT'S SEARCH, DECLARED ON ITS DESCRIPTION (client searches rebuilt on the descriptions, 10-18).
 * Each operation is an OpSpec with its own behaviour (`run`), run by change_record: the search found by its #id (none for
 * op open), the patch checked by the op's typed form, then made now (every op here is his own record, nothing is sent), every
 * write through SEARCH_STORE, logged there once, all of one call in one change set so "undo" puts it back together.
 *
 * Written fresh on the contract (search.ts) and the requirement reader (requirement.ts). What the client needs is Claude's
 * typed reading of what he said, by the search contract's own fact names; ONLY WHAT HE SAID IS KEPT: a figure passed and not
 * named in `stated`, or given as `inferred`, is taken out before anything is written and asked back (provenance). Whose
 * search it is, is a contact by #id, or a person named here matched by the contact contract (email or number, then the whole
 * name), never a name alone. A search is never deleted: archived, and brought back.
 */
import { resultLine } from "../../../sendResult";
import { DATE_PRECISIONS, PERIOD_DAY_RULE, periodEnded, periodOnPatch, periodSchema } from "../../../entities/datePrecision";
import { openWord } from "../../../entities/facts";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { customers } from "../../../../drizzle/schema";
import { getDb } from "../../../db";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../../records/types";
import type { Condition } from "../../../records/queryRecords";
import { rowOfProjection } from "../../../records/doors";
import { heldSaid, RefusedWrite, registerDomainUndo, type Written } from "../../../entities/store";
import { provenanceForm, type EntityContract, type HeldFact, type Projection } from "../../../entities/defineEntity";
import { PERSON, personOf, type Person } from "../../../personMatch";
import { namedExactly } from "../../../resolver";
import { SEARCH, PLACE_RULE, NEED_CLASSES, readingOfFacts, requirementOfFacts } from "./search";
import { TIE_ROLE_KINDS, type TieRoleKind } from "../../../entities/horizontal/contact";
import { FEATURE_KEYS, FIELD_TESTS, tieSaid } from "../requirement";
import { LEASE_BASES, USE_KINDS } from "./vocabularies";
import { changeSearchRecord, findSearchRecords, getSearchRecord, openSearchRecord } from "./searchParts";
import {
  classesFromArgs, criteriaFromArgs, describeRequirement, mergeRequirementSay, readRequirement, requirementRows, askRows,
  type CriteriaArgs, type Requirement,
} from "../requirement";
import { asStandIn, freshLabel, isNamedSearch, labelForRequirement, nameOfSearch, withClient } from "../clientSearch";
import { inputId } from "../../../records/inputId";

const refuse = (words: string): never => { throw new RefusedWrite(words); };
const C = SEARCH as unknown as EntityContract;
const DAY = z.string().length(10).regex(/^\d{4}-\d{2}-\d{2}$/, "a day, YYYY-MM-DD"); // parse-only: the form's own day shape

// ── The say: what he said the client needs, typed by the contract's own fact names ──────────────────────────────

/**
 * A need beyond the figures, as Claude heard it: its name, its class, the figure and the better figure for a count; and,
 * for a need a field of his listings holds, that field, how it is checked on it, and the value (the restaurant ranking,
 * 10-20: "ground floor" and "existing restaurant infrastructure" were refused in this shape twice and then kept as free
 * needs no field held, so nothing checked them).
 */
const NEED = z.object({
  need: z.string().trim().min(1).max(120).describe("A name only: size, rent, location, clear height, dock doors, parking, move-in, price, or a feature in his words."),
  class: z.enum(NEED_CLASSES).describe("must, preference, flexible, or unknown (asked of the client, never scored)."),
  figure: z.number().optional().describe("A count or feet, as said (dock doors 4, clear height 24)."),
  prefer: z.number().optional().describe("A better figure they would rather have, as said."),
  key: z.enum(FEATURE_KEYS).optional().describe("A named feature's own key, when it is one of these."),
  field: z.string().trim().min(1).max(160).optional().describe("THE FIELD OF HIS LISTINGS THAT HOLDS THIS NEED, when one does: a listing column (floor, parking, spaceUse, clearHeight, dockDoors, gradeDoorCount, gradeDoors, opex, leaseStructure, leaseKind, subleaseEndsOn, yearBuilt, buildingSf...) or a field his listings have, by its key (floorLevel, hasHood, condition...). Pick the typed one over words: a ground floor is floorLevel at_most 1, not floor; grade-level loading is gradeDoorCount at_least 1, not gradeDoors."),
  test: z.enum(FIELD_TESTS).optional().describe("With field: how the need is checked on it. match (the field holds value), at_least, at_most (its figure against value), within_days (its day within value days of today), present (it has any: a count above zero, a yes), lease_through (on subleaseEndsOn: the space can be held through the month or day in value, a direct lease or a sublease running through it; a month said as a month is YYYY-MM, kept as that month: \"a sublease must run through February 2029\" is field subleaseEndsOn, test lease_through, value 2029-02; a day only when he said the day (\"through Feb 15, 2029\" is 2029-02-15); a direct lease preferred is a separate need, field leaseKind, test match, value direct)."),
  value: z.union([z.number(), z.string().trim().min(1).max(200), z.boolean()]).optional().describe("With field: what it is checked against, in the field's own type (a number for a figure, true or false for a yes or no, one of a field's choices as stored, for lease_through a month YYYY-MM as said, or a day YYYY-MM-DD when he said the day). None for present."),
  inNoField: z.literal(true).optional().describe("true only when no field of the user's listings holds this need (a need in words alone). A need with a figure (amps, volts, a height, a count, a size) is a field, a test and a value. A cap on yearly rent increases is no need: it is a deal term, save_round's increaseCap."),
}).strict();

/** The figures he said, by the contract's fact names: what the provenance gate holds back when not said. */
const SAID_FIGURES = ["sizeMinSf", "sizeMaxSf", "sizeTolerancePct", "rentValue", "rentTolerancePct", "budgetValue", "priceValue", "priceMin", "priceStretchTo", "moveInBy", "areas"] as const;
const SAY_PROVENANCE = provenanceForm([[C, SAID_FIGURES]]);

const SAY_FORM = {
  said: z.string().max(20_000).optional().describe("His own words for these needs, VERBATIM: kept as words, never read for a value. A change made from his message keeps his whole message instead."),
  sizeMinSf: z.number().positive().optional().describe("The least square feet, a number."),
  sizeMaxSf: z.number().positive().optional().describe("The most square feet, a number."),
  sizeAbout: z.boolean().optional().describe("true when he said about or around the size."),
  sizeTolerancePct: z.number().positive().max(50).optional().describe("The give or take he said on the size, in percent: 'give or take 10%' is 10."),
  rentValue: z.number().positive().optional().describe("The most rent, dollars per SF per month, a number."),
  budgetValue: z.number().positive().optional().describe("The most a month, dollars, a number."),
  rentAround: z.boolean().optional().describe("true when the rent or budget was said as about or around: it ranks and is no cap."),
  rentTolerancePct: z.number().positive().max(50).optional().describe("The give or take he said on the rent, in percent: 'up to $3.40 give or take 5%' is 5. The rent stays a cap that gives by it."),
  budgetStretch: z.boolean().optional().describe("true when the monthly budget can stretch."),
  budgetAllIn: z.boolean().optional().describe("true when the monthly budget is all-in."),
  basis: openWord(LEASE_BASES, "The lease basis the rent or budget was said against.").optional(),
  priceValue: z.number().positive().optional().describe("A buyer's most, whole dollars."),
  priceMin: z.number().positive().optional().describe("A buyer's least, whole dollars."),
  priceStretchTo: z.number().positive().optional().describe("How far a buyer's most can stretch, whole dollars."),
  areas: z.array(z.string().trim().min(1).max(120)).optional().describe("Every town the client will take, each as said."),
  downtownAreas: z.array(z.string().trim().min(1).max(120)).optional().describe("The towns said as downtown, each one of areas."),
  areasBetween: z.boolean().optional().describe("true for between two towns."),
  uses: z.array(z.string().trim().min(1).max(120)).optional().describe("Every use the client has, each as said: light industrial or flex is two."),
  kinds: z.array(z.enum(USE_KINDS)).optional().describe("The kinds of space the client's use takes, each from the one list: medical office is [\"medical\"] only (the owner, 11-02: a plain office space does not count); a space must be every one."),
  needs: z.array(NEED).optional().describe("Each need's class as he said it, with a count's figure."),
  dropNeeds: z.array(z.string().trim().min(1).max(120)).optional().describe("Needs taken away, by name."),
  exclusions: z.array(z.string().trim().min(1).max(200)).optional().describe("What the client does NOT want, as said."),
  placeRules: z.array(PLACE_RULE.omit({ at: true })).optional().describe("A place rule he meant: not_south_of, not_north_of, not_east_of, not_west_of a town or a street address with its town, or within miles of one."),
  moveInBy: periodSchema("The day they must be in by.").optional(),
  moveInByPrecision: z.enum(DATE_PRECISIONS).optional().describe("How exact the move-in day was said: month, season, quarter or year when he gave no day (L65); left out for a day he gave."),
  moveInBySaid: z.string().trim().min(1).max(200).optional().describe("His words for the move-in day, exactly as he said them (\"by spring\", \"next June\"), passed with moveInBy."),
  moveInMust: z.boolean().optional().describe("true when the move-in day was said as a must."),
  openEnded: z.boolean().optional().describe("true when the needs hold what a plain read cannot place (a split, a business described): they are read for the kind of space first."),
  ...SAY_PROVENANCE.shape,
  // THE LEASE BASIS IS KEPT ONLY WHEN HE SAID IT (the owner's #75, 10-21, trace 3964: "maximum monthly base rent is now $15,000"
  // was kept as "$15,000 a month, Gross"): the basis rides inside the rent's and the budget's money fact, so naming the budget
  // stated kept any basis passed with it. It is named in stated on its own; one not named is held back and asked.
  stated: z.array(z.union([(SAY_PROVENANCE.shape.stated.unwrap() as z.ZodArray<z.ZodTypeAny>).element, z.literal("basis")]))
    .optional().describe("The facts of this call the user said or confirmed, by name, basis too when the user said the lease basis. A fact passed but not named here is not kept, and is asked back."),
};

/** Someone named here as the client, not given by #id: matched by the one person matcher (personMatch.ts), or made. */
const CLIENT_PERSON = PERSON.extend({
  name: z.string().trim().min(1).max(200).describe("Their name, EXACTLY as he said it: a person, or the business when no person was named."),
});

const WHO_FORM = {
  clientId: z.number().int().positive().optional().describe("The client's contact #id."),
  client: CLIENT_PERSON.optional().describe("The client named here and not given by #id: matched to his contacts by email or number, else by name (several, or one with another email or number, is asked), or made a new contact."),
  company: z.string().trim().min(1).max(200).optional().describe("The client company, as said. A named company is the client: the search is the company's; a person passed in client beside it is tied to it with no role (a role comes in representatives)."),
  representatives: z.array(CLIENT_PERSON.extend({
    contactId: z.number().int().positive().optional().describe("The person's contact #id, when on file."),
    role: z.string().trim().min(1).max(80).describe("Their role for the client, as said (\"representative\", \"broker\", \"CFO\")."),
    roleKind: z.enum(TIE_ROLE_KINDS).optional().describe("The kind of role, typed (save_search passes it); his words stay in role."),
  })).optional().describe("The people who act for the client company, each with their role as said: each is tied to the company by that role."),
  dealId: z.number().int().positive().optional().describe("The deal these needs are for, by #id: the search is tied to it."),
};

/**
 * THE CLIENT'S NEEDS ON THE DEAL THE SEARCH IS FOR (Flow 11, 10-23; the one writer, dealClientNeeds.ts): the move-in day this call kept on
 * the search (as stored, after the provenance gate) and the cap passed, typed on the deal, with the risk lines for this reply. No deal:
 * a cap passed is said as not kept.
 */
async function needsOnDeal(businessId: number, dealId: number | null, patch: Patch, stored: Projection, said: string): Promise<string[]> {
  const day = typeof patch.moveInBy === "string" && String(stored.facts.moveInBy ?? "").slice(0, 10) === patch.moveInBy ? patch.moveInBy : null;
  // The client's cap on yearly increases is save_round's now (the desk's ruling 5, 11-02): none is kept from a search.
  const cap = null;
  if (dealId == null) return [];
  const lines = await (await import("./dealClientNeeds")).keepClientNeeds(businessId, dealId, { needsBy: day, ...(typeof patch.moveInBySaid === "string" ? { needsBySaid: patch.moveInBySaid } : {}), needsByPrecision: typeof patch.moveInByPrecision === "string" ? patch.moveInByPrecision : null, increaseCap: cap }, said);
  return lines.length ? [`Kept on the deal, typed: ${lines.join(" ")}`] : [];
}

/**
 * THE MOVE-IN DAY AS EXACT AS HE SAID IT (L65): when this call kept a move-in day, how exact it was said (Claude's typed precision; none:
 * a day) and today as the day he said it, on the search. A day kept again with no precision is a day.
 */
/** A move-in period said ahead is the coming one (0182, the owner 10-28): one that had ended before today is refused, with why. */
async function moveInAhead(businessId: number, patch: Patch): Promise<void> {
  if (typeof patch.moveInBy !== "string") return;
  // Today in his time zone (plan 11-02, step 9; hisDay.ts). With his zone not on file, whether it has ended is not known: it is kept, named once.
  const today = await (await import("../../../entities/hisDay")).daySaidOf(businessId);
  const why = today ? periodEnded(patch.moveInBy, typeof patch.moveInByPrecision === "string" ? patch.moveInByPrecision : null, today) : null;
  if (why) refuse(`${why} Nothing was changed.`);
}

/** The day he said it: the one helper for a day said (hisDay.ts daySaidOf); none, noted once for the answer, with no time zone on file. */
async function saidToday(businessId: number): Promise<string | null> {
  return (await import("../../../entities/hisDay")).daySaidOf(businessId);
}

/**
 * The move-in's precision, his words and the day said, as the search's columns, when the say kept this call's day: what moveInAsSaid keeps,
 * for an open's own write. A day kept as a day has no precision. Pure but for today's day.
 */
function moveInColumnsOf(patch: Patch, sayDay: string | null, today: string | null): Record<string, unknown> {
  if (typeof patch.moveInBy !== "string" || sayDay !== patch.moveInBy) return {};
  const prec = typeof patch.moveInByPrecision === "string" && patch.moveInByPrecision !== "day" ? patch.moveInByPrecision : null;
  const words = typeof patch.moveInBySaid === "string" && patch.moveInBySaid.trim() ? patch.moveInBySaid.trim() : null;
  const col = (name: string) => SEARCH.fields[name].key;
  return { ...(prec ? { [col("moveInByPrecision")]: prec, [col("moveInByConfirm")]: true } : {}), ...(today ? { [col("moveInBySaidOn")]: today } : {}), ...(words ? { [col("moveInBySaid")]: words } : {}) };
}

async function moveInAsSaid(businessId: number, patch: Patch, stored: Projection, said: string): Promise<void> {
  const day = typeof patch.moveInBy === "string" && String(stored.facts.moveInBy ?? "").slice(0, 10) === patch.moveInBy ? patch.moveInBy : null;
  if (!day) return;
  const prec = typeof patch.moveInByPrecision === "string" && patch.moveInByPrecision !== "day" ? patch.moveInByPrecision : null;
  // His words and whether it is still to be made a day (0182): kept with the day; a day given again with no words keeps none.
  const words = typeof patch.moveInBySaid === "string" && patch.moveInBySaid.trim() ? patch.moveInBySaid.trim() : null;
  const { changeSearchRecord } = await import("./searchParts");
  const w = await changeSearchRecord(businessId, stored.id, { moveInByPrecision: prec, moveInBySaidOn: await (await import("../../../entities/hisDay")).daySaidOf(businessId), moveInByConfirm: !!prec, ...(words ? { moveInBySaid: words } : {}) }, null,
    { domain: true, op: "move_in_as_said", said, ...(prec || !words ? { clear: [...(prec ? [] : ["moveInByPrecision"]), ...(words ? [] : ["moveInBySaid"])] } : {}) });
  if (!w.ok) throw new RefusedWrite(w.refused);
}

/** The say as the reader keeps it: Claude's typed criteria and classes, his words. Pure. */
function sayOf(p: Patch, hisWords: string): { req: Requirement; unreadMoveIn?: string } {
  const args: CriteriaArgs & { moveInMust?: unknown } = {
    sfMin: p.sizeMinSf, sfMax: p.sizeMaxSf, sizeApprox: p.sizeAbout, sizeTolerancePct: p.sizeTolerancePct, rentMax: p.rentValue, rentApprox: p.rentAround, rentTolerancePct: p.rentTolerancePct, kind: p.kinds,
    budgetMax: p.budgetValue, budgetStretch: p.budgetStretch, budgetAllIn: p.budgetAllIn, structure: p.basis,
    priceMin: p.priceMin, priceMax: p.priceValue, priceStretch: p.priceStretchTo,
    towns: p.areas, downtownTowns: p.downtownAreas, townsBetween: p.areasBetween, use: p.uses,
    needs: p.needs, dropNeeds: p.dropNeeds, exclusions: p.exclusions, placeRules: p.placeRules, moveInBy: p.moveInBy, moveInByPrecision: p.moveInByPrecision,
    moveInMust: p.moveInMust,
  };
  const c = criteriaFromArgs(args);
  const needs: Requirement["needs"] = {};
  for (const { attribute, cls } of classesFromArgs(args.needs, args.moveInMust)) needs[attribute] = cls;
  return { req: { criteria: [c.typed], needs, said: hisWords }, ...(c.unreadMoveIn ? { unreadMoveIn: c.unreadMoveIn } : {}) };
}

/** Whether a reading holds anything to keep. Pure. */
const holdsAnything = (r: ReturnType<typeof readRequirement>): boolean =>
  r.criteria.length > 0 || !!r.asks?.length || !!r.removals?.length || !!r.exclusions?.length || !!r.area?.length;

/** The say, gated (provenance), its place rules placed by code, and Claude's reading of it for the kind of space when asked. */
async function gatedSay(businessId: number, patch: Patch, ctx: ApplyCtx): Promise<{ req: Requirement; held: HeldFact[]; unread?: string; kindLine: string; subtitle?: string; spaceUse?: string }> {
  const basisSaid = Array.isArray(patch.stated) && (patch.stated as unknown[]).indexOf("basis") >= 0;
  const gate = SAY_PROVENANCE.gate({ ...patch, ...(Array.isArray(patch.stated) ? { stated: (patch.stated as unknown[]).filter((x) => x !== "basis") } : {}) });
  const p = gate.args as Patch;
  if (p.basis !== undefined && !basisSaid) {
    gate.held.push({ fact: "basis", label: "lease basis", value: String(p.basis), why: "not said" });
    delete p.basis;
  }
  await checkTiedNeeds(businessId, p.needs);
  // A street address in a place rule gets its point from code (addressPoint.ts), never from Claude.
  if (Array.isArray(p.placeRules) && p.placeRules.length) await (await import("../addressPoint")).placeAddressRules(businessId, p as { placeRules?: unknown });
  // HIS WHOLE STATEMENT IS KEPT (BUILD-1031 W6): the words of the say are his message of the turn, set by code, never
  // Claude's excerpt of it (the realtor's test 10-29: the sentence naming who called was cut from the say Claude passed,
  // and a later question who asked for the change had nothing on file). Claude's words for it are kept only off a turn.
  const turnWords = (await import("../../../attachedTurn")).hisWordsOf(ctx.said);
  // Off a turn, Claude's own words for it; none passed is none, never the op's reason (BUILD-1031 rule 4, the desk's ruling).
  const hisWords = turnWords || (await import("../../../attachedTurn")).hisWordsOf(typeof p.said === "string" ? p.said : "");
  const { req, unreadMoveIn } = sayOf(p, hisWords);
  // Claude's reading of the needs for the kind of space, BEFORE anything is saved: a failed read saves nothing.
  let kindLine = "", subtitle: string | undefined, spaceUse: string | undefined;
  if (p.openEnded === true) {
    const u = await (await import("../understand")).understandRequirement(req.said);
    spaceUse = u?.spaceUse ?? undefined;
    subtitle = [u?.layout, u?.business].filter(Boolean).join(" · ") || undefined;
    if (spaceUse || u?.layout) kindLine = `Kind of space: ${[spaceUse, u?.layout].filter(Boolean).join(", ")}.`;
  }
  return { req, held: gate.held as HeldFact[], ...(unreadMoveIn ? { unread: unreadMoveIn } : {}), kindLine, ...(subtitle ? { subtitle } : {}), ...(spaceUse ? { spaceUse } : {}) };
}

/**
 * THE KEYS OF THE OTHER FACTS HIS SUITES AND BUILDINGS HOLD (extras, #93), for a need to be tied to one (marketListing.ts
 * tieFields): each key once per kind of record, the kind of value it mostly holds and its usual unit. Worked out in SQL, as the
 * answers' view v_extra_keys does: keys only, never the rows. A failed read is thrown.
 */
export async function extraKeysForTies(businessId: number): Promise<import("./marketListing").ExtraKeyOnFile[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { sql } = await import("drizzle-orm");
  const res = await db.execute(sql`
    select "on", key, mode() within group (order by t) as t, mode() within group (order by unit) as unit from (
      select 'suite' as "on", e.key, jsonb_typeof(e.value->'value') as t, e.value->>'unit' as unit
        from "listings" l, jsonb_each(case when jsonb_typeof(l."extras") = 'object' then l."extras" end) e
        where l."businessId" = ${businessId} and l."removedAt" is null and l."sameAsId" is null
      union all
      select 'property', e.key, jsonb_typeof(e.value->'value'), e.value->>'unit'
        from "properties" p, jsonb_each(case when jsonb_typeof(p."extras") = 'object' then p."extras" end) e
        where p."businessId" = ${businessId} and p."removedAt" is null
    ) x where t in ('number', 'string', 'boolean') group by "on", key order by "on" desc, key`);
  const rows = (Array.isArray(res) ? res : (res as { rows?: unknown[] }).rows ?? []) as Array<{ on: "suite" | "property"; key: string; t: string; unit: string | null }>;
  return rows.map((r) => ({ key: r.key, on: r.on, kind: r.t === "number" ? "number" : r.t === "boolean" ? "yes_no" : "words", unit: r.unit }));
}

/**
 * EACH NEED TIED TO A FIELD IS CHECKED AGAINST HIS LISTINGS' FIELDS BEFORE ANYTHING IS SAVED (marketListing.ts tieFields): the
 * field is one of them, the test fits its type (a figure for at_least and at_most, a day for within_days), and a matched value
 * is of its type (a number, a yes or no, one of its choices). One that does not fit is refused whole, naming every field.
 */
async function checkTiedNeeds(businessId: number, needs: unknown): Promise<void> {
  const all = (Array.isArray(needs) ? needs : []) as Array<{ need: string; field?: unknown; key?: unknown; inNoField?: unknown }>;
  const tied = all.filter((n) => typeof n?.field === "string") as Array<{ need: string; field: string; test?: string; value?: unknown }>;
  // A NEED NO FIELD HOLDS IS SAID SO (the owner's #74, 10-21, trace 3963: "at least 400A electrical service" and "grease duct" were
  // kept as words, so no listing was checked against them; #73's rule on the client's needs): a need that is none of the
  // requirement's own (size, rent, clear height...), no named feature and tied to no field is turned back unless it is declared
  // inNoField. Nothing of its words is read here; which needs are the requirement's own or named features is canonicalNeed's.
  const { canonicalNeed } = await import("../requirement");
  // A need under its own name is a feature no code knows (canonicalNeed "feature:<its name>"); the requirement's own and the
  // named features (FEATURE_KEYS) are checked by what they are.
  const own = (n: { need: string; key?: unknown }) => {
    const c = canonicalNeed(String(n?.need ?? ""), n?.key);
    return !c || (c.attribute.startsWith("feature:") && (FEATURE_KEYS as readonly string[]).indexOf(c.attribute.slice("feature:".length)) < 0);
  };
  const loose = all.filter((n) => typeof n?.field !== "string" && n?.inNoField !== true && own(n));
  if (!tied.length && !loose.length) return;
  const { MARKET_LISTING, tieFields } = await import("./marketListing");
  const fields = tieFields(await (await import("../../../entities/customFields")).fieldsOf(businessId, MARKET_LISTING.name), await extraKeysForTies(businessId));
  const KIND_SAID: Record<string, string> = { number: "a figure", words: "words", day: "a day", yes_no: "yes or no", choice: "one of its choices" };
  // As data (2.10): the needs tied to no field, and the fields his listings hold (each its kind and choices), save_search next.
  const fieldsData = () => fields.map((f) => ({ field: f.name, kind: f.kind, ...(f.choices?.length ? { choices: f.choices } : {}) }));
  if (loose.length) refuse(`The client's needs were not saved: ${loose.map((n) => `"${n.need}"`).join(", ")} ${loose.length === 1 ? "is" : "are"} tied to no field of the user's listings.\n${resultLine({ notTied: loose.map((n) => n.need), fields: fieldsData() }, [{ job: "save_search" }])}`);
  const why: string[] = [];
  for (const n of tied) {
    const f = fields.find((x) => x.name === n.field);
    if (!f) { why.push(`"${n.need}" is tied to "${n.field}", which is no field of his listings`); continue; }
    if (!n.test) { why.push(`"${n.need}" names the field ${f.name} and no test`); continue; }
    if ((n.test === "at_least" || n.test === "at_most") && f.kind !== "number") why.push(`"${n.need}": ${f.name} holds ${KIND_SAID[f.kind]}, not a figure, so ${n.test} cannot check it`);
    if (n.test === "within_days" && f.kind !== "day") why.push(`"${n.need}": ${f.name} holds ${KIND_SAID[f.kind]}, not a day, so within_days cannot check it`);
    if (n.test === "lease_through" && f.kind !== "day") why.push(`"${n.need}": ${f.name} holds ${KIND_SAID[f.kind]}, not a day, so lease_through cannot check it`);
    if (n.test === "match") {
      const v = n.value;
      const fits = f.kind === "number" ? typeof v === "number" : f.kind === "yes_no" ? typeof v === "boolean" : f.kind === "choice" ? typeof v === "string" && (f.choices ?? []).includes(v) : typeof v === "string"; // parse-only: membership in a typed list, our own keys or ids
      if (!fits) why.push(`"${n.need}": ${JSON.stringify(v ?? null)} is not ${KIND_SAID[f.kind]} of ${f.name}`);
    }
  }
  if (why.length) refuse(`The client's needs were not saved: ${why.join("; ")}.\n${resultLine({ notFitting: why.length, fields: fieldsData() }, [{ job: "save_search" }])}`);
}

// ── Whose search ─────────────────────────────────────────────────────────────────

/**
 * THE CLIENT: a #id on file; or a person named here, matched by the one person matcher of every kind (personMatch.ts
 * personOf: an email or number on file, else the whole name; several, or one with another email or number, is asked and
 * nothing is written), else made a new contact through the contact contract's create.
 */
type Rep = { id: number; name: string; role: string; made: boolean };
type Owner = { id: number; name: string; made: boolean; kind: "company" | "person" | null; reps: Rep[] };

/** A contact on file by #id, with its kind; refused when not on file. */
async function contactById(businessId: number, id: number): Promise<{ id: number; name: string; kind: string | null }> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [c] = await db.select({ id: customers.id, name: customers.name, kind: customers.kind, deletedAt: customers.deletedAt, mergedIntoId: customers.mergedIntoId })
    .from(customers).where(and(eq(customers.businessId, businessId), eq(customers.id, id))).limit(1);
  if (!c || c.deletedAt || c.mergedIntoId != null) refuse(`There is no contact #${id}. Nothing was saved.`);
  return { id: c!.id, name: c!.name, kind: c!.kind ?? null };
}

/** A contact's kind kept from the slot it came in, through the contact's store, when none is on file; one on file stays as it is. */
async function keepKind(businessId: number, id: number, now: string | null, kind: "company" | "person", said: string): Promise<"company" | "person" | null> {
  if (now === "company" || now === "person") return now;
  const { CONTACT_STORE } = await import("../../../entities/horizontal");
  const w = await CONTACT_STORE.update(businessId, id, { kind }, { op: "kind_kept", said });
  if (!w.ok) refuse(`The client could not be saved: ${w.refused}`);
  return kind;
}

/**
 * THE CLIENT COMPANY BY ITS NAME (BUILD-1031 W1): the one contact of exactly that whole name, else made, kept as a company. Two of the
 * name, or one on file as a person, is asked; nothing is written.
 */
async function companyOf(businessId: number, name: string, said: string): Promise<{ id: number; name: string; made: boolean }> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = (await db.select({ id: customers.id, name: customers.name, kind: customers.kind, deletedAt: customers.deletedAt, mergedIntoId: customers.mergedIntoId })
    .from(customers).where(and(eq(customers.businessId, businessId), eq(customers.name, name)))).filter((c) => !c.deletedAt && c.mergedIntoId == null);
  // The whole name exactly as stored (item 2.8: resolver.ts namedExactly's compare, read in SQL); a name written another way makes none.
  if (rows.length > 1) refuse(`More than one contact is called ${name}: ${rows.map((r) => `#${r.id}`).join(", ")}. Nothing was saved.\n${resultLine({ ask: { which: "contact", holders: rows.map((r) => r.id) } }, [{ job: "save_search" }])}`);
  if (rows.length === 1) {
    if (rows[0].kind === "person") refuse(`${rows[0].name} is on file as a person, not a company. Nothing was saved.\n${resultLine({ ask: { personOrCompany: { contactId: rows[0].id } } }, [{ job: "save_search" }])}`);
    await keepKind(businessId, rows[0].id, rows[0].kind ?? null, "company", said);
    return { id: rows[0].id, name: rows[0].name, made: false };
  }
  const { addContact } = await import("../../../contacts");
  const made = await addContact(businessId, { name, kind: "company" }, { source: "manual" });
  return { id: made.id, name: made.name, made: true };
}

type RepIn = Person & { contactId?: number; role: string; roleKind?: TieRoleKind };
type Found = { id: number; name: string; made: boolean; role: string; roleKind: TieRoleKind | null };

/** Each person who acts for the client, matched or made (in the order named), kept as a person. */
async function peopleOf(businessId: number, reps: RepIn[], said: string): Promise<Found[]> {
  const { roleOf } = await import("../../../contactEntities");
  const out: Found[] = [];
  for (const r of reps) {
    const one = r.contactId != null ? { ...(await contactById(businessId, r.contactId)), made: false } : await personOf(businessId, r, said, { again: "call again", idField: "contactId" });
    if ("ask" in one) refuse(one.ask);
    const who = one as { id: number; name: string; made: boolean; kind?: string | null };
    await keepKind(businessId, who.id, who.made ? null : (who.kind ?? (await contactById(businessId, who.id)).kind), "person", said);
    out.push({ id: who.id, name: who.name, made: who.made, role: roleOf(r.role), roleKind: r.roleKind ?? null });
  }
  return out;
}

/** The people found, tied to the client by their role (contactTies, both sides); the client itself is never its own. */
async function tieReps(businessId: number, clientId: number, people: Found[], said: string): Promise<Rep[]> {
  const { setEntityLink } = await import("../../../contactEntities");
  const out: Rep[] = [];
  for (const who of people) {
    if (who.id === clientId) continue;
    if (!(await setEntityLink(businessId, who.id, clientId, who.role, false, said, who.roleKind))) refuse(`${who.name} could not be tied to the client just now. Nothing was saved.`);
    out.push(who);
  }
  return out;
}

/**
 * WHOSE SEARCH (BUILD-1031 W1 and rule 1C, set by code from the slots Claude passed): a named company is the client, kept as a company,
 * and the person passed with it in client is its representative; each of representatives is tied by the role said. With no company, the
 * client is the contact by #id, or the person named, kept as a person.
 */
async function clientOf(businessId: number, patch: Patch, said_: string): Promise<Owner | null> {
  const reps = (Array.isArray(patch.representatives) ? patch.representatives : []) as RepIn[];
  const p = patch.client as Person | undefined;
  const company = typeof patch.company === "string" && patch.company.trim() ? patch.company.trim() : null;
  if (company && patch.clientId == null) {
    // The person passed with the company is tied to it with no role: code never infers a role from where a name was passed (the desk's
    // ruling 10-30); a role comes in representatives, by his words.
    const withPerson = p && !namedExactly([p], (x) => x.name, company).length && !namedExactly(reps, (r) => r.name, p.name).length ? [{ ...p, role: "" }, ...reps] : reps;
    const people = await peopleOf(businessId, withPerson, said_);
    const co = await companyOf(businessId, company, said_);
    return { ...co, kind: "company", reps: await tieReps(businessId, co.id, people, said_) };
  }
  if (patch.clientId != null) {
    const c = await contactById(businessId, inputId(patch.clientId, "clientId"));
    return { id: c.id, name: c.name, made: false, kind: (c.kind as Owner["kind"]) ?? null, reps: await tieReps(businessId, c.id, await peopleOf(businessId, reps, said_), said_) };
  }
  if (!p) return null;
  const who = await personOf(businessId, p, said_, { again: "call again", idField: "clientId" });
  if ("ask" in who) return refuse(who.ask);
  const kind = await keepKind(businessId, who.id, who.made ? null : (await contactById(businessId, who.id)).kind, "person", said_);
  return { ...who, kind, reps: await tieReps(businessId, who.id, await peopleOf(businessId, reps, said_), said_) };
}

/** Whose search it is, as kept: "Search saved for <company> (client), <person> (representative)." Pure. */
// rule4-ok: words said when no role was said; no value is kept
const ownerLine = (o: Owner): string => `Search saved for ${o.name} (client)${o.reps.length ? `, ${o.reps.map((r) => `${r.name} (${r.role || "no role said"})`).join(", ")}` : ""}.`;
/** The contacts this call added, said: the client and the people tied to it. Pure. */
const madeLine = (o: Owner): string => {
  const made = [...(o.made ? [`${o.name}${o.kind === "company" ? " (as a company)" : ""}`] : []), ...o.reps.filter((r) => r.made).map((r) => r.name)];
  return made.length ? `${made.join(" and ")} ${made.length === 1 ? "is" : "are"} in your contacts now.` : "";
};

/** The deal these needs are for, on file. */
async function dealOnFile(businessId: number, dealId: number): Promise<{ id: number; title: string }> {
  const { dealRec } = await import("./dealWrites");
  const d = await dealRec(businessId, dealId);
  return d ? { id: d.id, title: d.title } : refuse(`There is no deal #${dealId} on file. Nothing was saved.`);
}


// ── Reading a search back ────────────────────────────────────────────────────────

const written = (w: Written): Extract<Written, { ok: true }> => (w.ok ? w : refuse(`The client's search was not saved. ${w.refused}`));
const rowOf = (p: Projection): RecordRow => rowOfProjection(C, p as never);
const EMPTY = (label: string): RecordRow => ({ id: 0, label, fields: {} });

/** The requirement card on the turn, and the read-back in words with the same figures. */
async function readBack(businessId: number, p: Projection, title: string, extra: { kindLine?: string; subtitle?: string; spaceUse?: string } = {}): Promise<string> {
  const r = readingOfFacts(requirementOfFacts(p.facts));
  const asks = askRows(r).map((a) => `ask the client whether ${a.label}${a.value ? ` (${a.value})` : ""} is a must`);
  const { handOffCard } = await import("../cardText");
  const { agentTypeFor } = await import("../../../../shared/workOwners");
  handOffCard({
    kind: "requirement", title, ...(extra.spaceUse ? { spaceUse: extra.spaceUse } : {}), ...(extra.subtitle ? { subtitle: extra.subtitle } : {}),
    criteria: [
      ...requirementRows(r).map((row) => ({ label: row.flexible ? `${row.label} (flexible)` : row.label, value: row.value, tone: row.mustHave ? "must" as const : "nice" as const })),
      ...(r.exclusions?.length ? [{ label: "not wanted", value: r.exclusions.join(", "), tone: "must" as const }] : []),
    ],
    ...(asks.length ? { alsoHeard: asks.join("; ") } : {}),
    agent: agentTypeFor("availability_report"),
  } as never);
  // Each need a later say replaced, from the says on file, read back as the earlier version (#96).
  const earlier = Array.isArray(p.facts.criteria) ? readRequirement(requirementOf(p)).earlier : undefined;
  return `${describeRequirement({ ...r, ...(earlier?.length ? { earlier } : {}) }, await (await import("../zone")).zoneOf(businessId))}${extra.kindLine ? `\n${extra.kindLine}` : ""}`;
}

/** What was held back and the move-in not read, said under the answer. */
function heldTail(held: HeldFact[], unread: string | undefined, searchId: number): string {
  const out: string[] = [];
  if (held.length) out.push(heldSaid(held, [], JSON.stringify({ next: [{ job: "save_search", ids: { searchId } }] })));
  if (unread) out.push(`The move-in day "${unread}" was not read as a day, so it is not kept. Which day must they be in by?`);
  return out.join("\n\n");
}

// ── The ops ──────────────────────────────────────────────────────────────────────

/** A NEW CLIENT'S SEARCH: whose it is (by #id or matched), the needs said, his words; nothing else is touched. */
async function openSearch(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  periodOnPatch(patch, "moveInBy"); // L148: "next June" passed as 2027-06 is June 1 with precision month
  await moveInAhead(businessId, patch);
  const say = await gatedSay(businessId, patch, ctx);
  const read = readRequirement(say.req);
  // A SEARCH IS ALWAYS A CLIENT'S (build-1031 Rule 1C, the desk's ruling 10-30): with no client named, nothing is opened and he is asked.
  const who = (await clientOf(businessId, patch, ctx.reason)) ?? refuse(`Nothing was opened: a client search is always for a client, and none was named.\n${resultLine({ missing: ["client"] }, [{ job: "save_search" }])}`);
  const deal = typeof patch.dealId === "number" ? await dealOnFile(businessId, patch.dealId) : null;
  // A CLIENT ON FILE WITH A SEARCH ALREADY IS UPDATED, NEVER OPENED AGAIN (#113, the owner's engineer 10-22: "New client Ravenwood
  // Pottery" answered "set up as a new client" though Ravenwood was on file): their one search, open or archived (an archived one
  // comes back), takes these needs as op add does, and the answer says it was on file. Two searches of theirs: which is asked.
  // THE CLIENT BRIEF IDENTITY RULE (briefIdentity.ts; RC1, the owner 10-23): the client is the brief; one current, earlier ones kept.
  const { briefsOfClient } = await import("../briefIdentity");
  const theirs = who && !who.made ? await findSearchRecords(businessId, { clientContactId: [who.id] }) : [];
  if (!Array.isArray(theirs)) refuse(theirs.refused);
  const briefs = briefsOfClient(theirs as Projection[]);
  if (who && !who.made && patch.newSearch !== true) {
    const all = theirs as Projection[];
    const open = briefs.current;
    const pick = open.length ? open : all;
    if (pick.length > 1) refuse(`${who.name} has ${pick.length} ${open.length ? "open" : "archived"} searches on file: ${pick.map((s) => `#${s.id} ${nameOfSearch(searchName(s))}`).join(", ")}. Nothing was opened.\n${resultLine({ ask: { which: "client_search", searches: pick.map((x) => x.id) } }, [{ job: "save_search", args: { searchIds: pick.map((x) => x.id) } }, { job: "save_search", args: { newSearch: true } }])}`);
    if (pick.length === 1) {
      const { client: _c, clientId: _i, newSearch: _n, ...needs } = patch as Patch & { client?: unknown; clientId?: unknown; newSearch?: unknown };
      const updated = await addNeeds(businessId, rowOf(pick[0]), { ...needs, clientId: who.id }, ctx);
      return { ...updated, said: `${who.name} is already on file as your client, with a search (#${pick[0].id}), so it is updated, not set up again.\n${updated.said ?? ""}` };
    }
  }
  const open = await findSearchRecords(businessId, { status: ["active"] });
  if (!Array.isArray(open)) refuse(open.refused);
  const typed = withClient(say.req, who.name);
  const label = who.name.slice(0, 200);
  // THE MOVE-IN AS EXACT AS HE SAID IT, IN THE OPEN'S OWN WRITE (T6, the desk 11-02: the open's reply said a month-only move-in as its first
  // day, read before moveInAsSaid kept its precision): the precision, his words and the day said go in with the day, as moveInAsSaid keeps them.
  const asSaid = moveInColumnsOf(patch, (say.req.criteria[0] as { moveIn?: string } | undefined)?.moveIn ?? null, await saidToday(businessId));
  const w = written(await openSearchRecord(businessId, {
    label, ...(who ? { clientContactId: who.id } : {}), ...(deal ? { dealId: deal.id } : {}),
  }, typed, { op: "open", said: ctx.reason, columns: { createdBy: (await import("../../../_core/loginScope")).loginColumn(), ...asSaid } }));
  const after = rowOf(w.after);
  // A NEW BRIEF ON HIS WORD IS THE CURRENT ONE (RC1): the client's brief before it is kept, archived, and said; never two current.
  const keptLines: string[] = [];
  if (who && patch.newSearch === true) {
    for (const was of briefs.current) {
      const k = await changeSearchRecord(businessId, was.id, { status: "archived" }, null, { domain: true, op: "archive", said: ctx.reason, columns: { updatedAt: new Date() } });
      keptLines.push(k.ok ? `Their brief before it, #${was.id} ${nameOfSearch(searchName(was))}, is kept as an earlier one (archived).` : `Their brief before it, #${was.id}, could not be set down just now: ${k.refused}`);
    }
  }
  const lines = [
    holdsAnything(read) ? await readBack(businessId, w.after, label, say) : "What do they need? Size, rent or monthly budget, the area, and anything they can't do without.",
    ...(who ? [ownerLine(who), madeLine(who)] : []),
    ...(deal ? [`Their needs are **${deal.title}**'s (deal #${deal.id}).`] : []),
    ...(await moveInAsSaid(businessId, patch, w.after, ctx.reason), await needsOnDeal(businessId, deal?.id ?? null, patch, w.after, ctx.reason)),
    ...keptLines,
    heldTail(say.held, say.unread, w.id),
  ].filter(Boolean);
  return { before: EMPTY(after.label), after, changed: w.changed.map((field) => ({ field, after: String(after.fields[field] ?? "") })), ...(keptLines.length ? { said: `**${after.label}** is a new brief, #${w.id}.\n${lines.join("\n")}` } : { note: `Saved as #${w.id}.\n${lines.join("\n")}` }) };
}

/** A search as the name readers take it, from a projection read with its rows (searchParts.ts). Pure. */
const searchName = (p: Projection) => ({ label: String(p.facts.label ?? p.label), criteria: (p.facts.criteria as Requirement["criteria"]) ?? [] });
/** The search's requirement as stored, from a projection read with its rows (searchParts.ts). Pure. */
const requirementOf = (p: Projection): Requirement => ({ criteria: (p.facts.criteria as Requirement["criteria"]) ?? [], needs: (p.facts.needs as Requirement["needs"]) ?? {}, said: String(p.facts.said ?? ""),
  ...(Array.isArray(p.facts.saidSays) ? { says: (p.facts.saidSays as unknown[]).map(String) } : {}) });

async function searchOf(businessId: number, row: RecordRow | null): Promise<Projection> {
  const p = row ? await getSearchRecord(businessId, row.id) : null;
  return p ?? refuse("That client search is not on file. Nothing was changed.");
}

/**
 * NEEDS ADDED TO A CLIENT'S SEARCH (a later say wins per need, a drop takes one away): the say merged onto what it holds,
 * through its store; an archived search is brought back by it, said. A stand-in's name becomes the client's when one comes.
 */
async function addNeeds(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  periodOnPatch(patch, "moveInBy"); // L148
  await moveInAhead(businessId, patch);
  const was = await searchOf(businessId, row);
  const say = await gatedSay(businessId, patch, ctx);
  const read = readRequirement(say.req);
  const who = await clientOf(businessId, patch, ctx.reason);
  const deal = typeof patch.dealId === "number" ? await dealOnFile(businessId, patch.dealId) : null;
  if (!holdsAnything(read) && !who && !deal) {
    refuse(`Nothing was added to ${nameOfSearch(searchName(was))}: no need, client or deal came with it.${say.held.length ? `\n\n${heldTail(say.held, say.unread, was.id)}` : ""}`);
  }
  const archived = was.facts.status === "archived";
  // ALREADY SO, NOTHING WRITTEN (BUILD-1031 T10): no need said, the client named is the one on file, no deal, no one newly tied to it.
  if (!holdsAnything(read) && who && !who.reps.length && Number(was.facts.clientContactId) === who.id && !deal && !archived) {
    const row = rowOf(was);
    return { before: row, after: row, wrote: false, changed: [], said: `${who.name} is already the client on this search. Nothing was changed.` };
  }
  const merged = holdsAnything(read) ? mergeRequirementSay(requirementOf(was), say.req) : requirementOf(was);
  const standIn = !isNamedSearch(searchName(was));
  const typed = who && standIn ? withClient(merged, who.name) : merged;
  const before = rowOf(was);
  const w = written(await changeSearchRecord(businessId, was.id, {
    ...(who && standIn ? { label: who.name.slice(0, 200) } : {}),
    ...(who ? { clientContactId: who.id } : {}), ...(deal ? { dealId: deal.id } : {}),
    ...(archived ? { status: "active" } : {}),
  }, typed, { domain: true, op: "add", said: ctx.reason, columns: { updatedAt: new Date() } }));
  const after = rowOf(w.after);
  const name = nameOfSearch(searchName(w.after));
  const lines = [
    archived ? `${name} was in the archive, so their needs are back and updated.` : `Updated ${name}.`,
    holdsAnything(read) ? await readBack(businessId, w.after, `${name}, updated`, say) : "",
    ...(who ? [ownerLine(who), madeLine(who)] : []),
    ...(deal ? [`Their needs are **${deal.title}**'s (deal #${deal.id}).`] : []),
    ...(await moveInAsSaid(businessId, patch, w.after, ctx.reason), await needsOnDeal(businessId, deal?.id ?? (typeof w.after.facts.dealId === "number" ? w.after.facts.dealId : null), patch, w.after, ctx.reason)),
    heldTail(say.held, say.unread, was.id),
    holdsAnything(read) ? await shortlistNowEarlier(businessId, was.id, name) : "",
  ].filter(Boolean);
  return { before, after, changed: w.changed.map((field) => ({ field, before: String(before.fields[field] ?? ""), after: String(after.fields[field] ?? "") })), said: lines.join("\n") };
}

/**
 * A SHORTLIST KEPT BEFORE THE NEEDS CHANGED IS THE EARLIER VERSION (#111, the owner's engineer 10-22: after the brief changed, the
 * status answer still listed 659 Broadway from the old shortlist): said to him as made for the earlier needs, and handed to Claude
 * with each listing's stored facts, to rank his listings again against the needs now, keep the new shortlist in this turn (op
 * shortlist; the earlier one stays on file as history, its rows marked, never deleted) and say which shortlisted spaces no longer
 * fit. Ranking is Claude's (step 6, 10-21); nothing here judges a fit. "" when no shortlist is kept. A failed read is said.
 */
async function shortlistNowEarlier(businessId: number, searchId: number, name: string): Promise<string> {
  const { readKept } = await import("../rankingKept");
  let kept: Awaited<ReturnType<typeof readKept>>;
  try { kept = await readKept(businessId, searchId); } catch { return `${name}'s shortlist could not be read just now, so whether it fits the new needs is not checked.`; }
  if (!kept?.rows.length) return "";
  const ids = kept.rows.map((r) => r.listingId).filter((n): n is number => typeof n === "number");
  const { listingsOfIds } = await import("../listingSearch");
  const got = ids.length ? await listingsOfIds(businessId, ids.map(String)).catch(() => null) : null;
  const byId = new Map((got?.rows ?? []).map((r) => [Number(r.id), r.fields as Record<string, unknown>] as const));
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const factsOf = (id: number | undefined): string => {
    const f = id != null ? byId.get(id) : undefined;
    if (!f) return "its record could not be read";
    const sf = num(f.sfMin) ?? num(f.sfMax), rent = num(f.rentMonthMin), amps = num(f.powerAmps);
    return [sf != null ? `${sf.toLocaleString("en-US")} SF` : "", rent != null ? `$${rent.toFixed(2)}/SF/mo${f.leaseBasis ? ` ${String(f.leaseBasis)}` : ""}` : "", amps != null ? `${amps} amps` : "",
      // A space no longer available is said as that, never "free" by its old day (10-23).
      f.offMarketAs ? `${f.offMarketAs === "leased" ? "leased" : "no longer available"}${f.offMarketOn ? ` ${String(f.offMarketOn).slice(0, 10)}` : ""}`
        : typeof f.availableBy === "string" ? `free ${f.availableBy}` : ""].filter(Boolean).join(", ") || "no figures on file";
  };
  const day = new Date(kept.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", ...(await (await import("../../../zone")).shownZoneOfId(businessId)) });
  return [
    `${name}'s shortlist of ${day} was made for the earlier needs; it is kept as the earlier version.`,
    // As data (2.10): the earlier shortlist with each listing's stored facts and the client's reactions; match on this search next.
    resultLine({ earlierShortlist: { at: kept.at, rows: kept.rows.map((r) => ({ listingId: r.listingId ?? null, label: r.label, facts: factsOf(r.listingId) })) }, reactions: await reactionsData(businessId, searchId) }, [{ job: "match", ids: { searchId } }]),
  ].join("\n");
}

/** The client's reactions on this search's shortlists, for Claude to weigh when ranking again (0185); "" when none. A failed read is said. */
/** The client's reactions on a search's shortlists, as data: each listing and its reaction as kept; "unread" when they could not be read. */
async function reactionsData(businessId: number, searchId: number): Promise<Array<{ listingId: number | null; address: string; reaction: string }> | "unread"> {
  const zone = await (await import("../zone")).zoneOf(businessId);
  const { reactionsOf, reactionWords } = await import("../rankingKept");
  const got = await reactionsOf(businessId, searchId).catch(() => null);
  if (got === null) return "unread";
  return got.map((r) => ({ listingId: r.listingId ?? null, address: r.address, reaction: reactionWords(r, zone) }));
}

/** A search set down ("scratch that") or brought back: its status, through its store. Never deleted. */
async function setStatus(businessId: number, row: RecordRow | null, status: "active" | "archived", ctx: ApplyCtx): Promise<Applied> {
  const was = await searchOf(businessId, row);
  const name = nameOfSearch(searchName(was));
  if (was.facts.status === status) refuse(status === "archived" ? `${name} is archived already. Nothing was changed.` : `${name} is on the book already. Nothing was changed.`);
  const before = rowOf(was);
  const w = written(await changeSearchRecord(businessId, was.id, { status }, null, { domain: true, op: status === "archived" ? "archive" : "restore", said: ctx.reason, columns: { updatedAt: new Date() } }));
  const after = rowOf(w.after);
  return {
    before, after, changed: [{ field: "status", before: String(was.facts.status), after: status }],
    said: status === "archived"
      ? `${name} is archived, not deleted. Bring them back with op restore on #${was.id}.`
      : `${name} is back on the book.\n${describeRequirement(readingOfFacts(requirementOfFacts(w.after.facts)), await (await import("../zone")).zoneOf(businessId))}`,
  };
}

/** The client renamed everywhere the name is kept (their search, contact, deals, documents, calls), by record ids. */
async function rename(businessId: number, row: RecordRow | null, patch: Patch): Promise<Applied> {
  const was = await searchOf(businessId, row);
  const before = rowOf(was);
  const search = {
    ...requirementOf(was), id: was.id, label: String(was.facts.label ?? ""), touchedAt: 0,
    clientContactId: (was.facts.clientContactId as number | null) ?? null, dealId: (was.facts.dealId as number | null) ?? null,
  };
  const said = await (await import("../clientRename")).renameClient(businessId, search, String(patch.renameTo));
  const now = await getSearchRecord(businessId, was.id);
  const after = now ? rowOf(now) : before;
  return { before, after, wrote: after.label !== before.label, changed: [{ field: "label", before: before.label, after: after.label }], said };
}

/**
 * THE LISTINGS HE IS LOOKING AT, KEPT AS A CLIENT'S SEARCH ("save these as Dana's search"; item 2.8): the last list shown in this
 * conversation must be his listings (resolver.ts lastShown, kept with the conversation), and its needs are the conditions that list
 * was found by, typed by Claude from his words or the search match ran on (each named in stated). Opened through op open's own path.
 */
async function fromShown(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  // The last list shown, by the one resolver's reader (resolver.ts lastShown): each row's kind as it was kept. Read as it is, with no walled
  // read: this op runs inside its change's transaction, where a walled read cannot (tenant.ts readInWall).
  const { lastShown } = await import("../../../resolver");
  const rows = await lastShown(businessId);
  if (!rows.length || rows.some((r) => r.kind !== "market_listing")) refuse(`No list of your listings was the last list shown in this conversation, so there is nothing to keep as a search. Nothing was opened.`);
  return openSearch(businessId, row, patch, ctx);
}

const NEW_FORM = { ...SAY_FORM, ...WHO_FORM, newSearch: z.boolean().optional().describe("true on his word: a new brief for a client who has one open; it is the current one, and the one before it is kept as archived.") };
/** The needs passed, as the card and the change's line say them: "ground floor (preference, at most 1)", never a field's key. Pure. */
function needsOnCard(patch: Patch): Patch {
  if (!Array.isArray(patch.needs)) return patch;
  const needs = (patch.needs as Array<z.infer<typeof NEED>>).map((n) => {
    const tie = n.field && n.test ? tieSaid({ field: n.field, test: n.test, ...(typeof n.value === "number" ? { number: n.value } : typeof n.value === "boolean" ? { yes: n.value } : typeof n.value === "string" ? { text: n.value } : {}) }, n.need) : "";
    const figure = n.figure != null ? String(n.figure) : "";
    return `${n.need} (${[n.class, figure, tie].filter(Boolean).join(", ")})`;
  });
  return { ...patch, needs };
}

const SAY_FIELDS_SAID = "said (his words VERBATIM), sizeMinSf, sizeMaxSf, sizeAbout, sizeTolerancePct (%), rentValue ($/SF/mo), rentTolerancePct (%), budgetValue ($/mo), rentAround, budgetStretch, budgetAllIn, basis, priceValue, priceMin, priceStretchTo, areas[], downtownAreas[], areasBetween, uses[], kinds[], needs[{need,class,figure,prefer,key,field,test,value}], dropNeeds[], exclusions[], placeRules[{rule,of,miles}], moveInBy, moveInByPrecision, moveInBySaid, moveInMust, openEnded, stated[], inferred[]";

/**
 * THE CLIENT'S SHORTLIST, AS CLAUDE JUDGED IT (step 6, the owner's order 10-21: ranking his listings against a client is Claude's,
 * from query_records rows; the ranking tool is gone). The listings Claude passes, in its order, each with the one line of why,
 * are kept with the search as its ranking (rankingKept.ts saveKept: the same rows the clients screen and the search read).
 */
/** The shortlist op: match's groups on the search, from the reports named (FIX2 rule 1); none kept is said, nothing written. */
async function shortlistByMatch(businessId: number, row: RecordRow | null, patch: Patch): Promise<Applied> {
  const was = await searchOf(businessId, row);
  const reports = Array.isArray(patch.reports) ? (patch.reports as number[]) : [];
  const { matchFor, keptOf } = await import("../match");
  const out = await matchFor(businessId, { searchId: was.id, ...(reports.length ? { inFiles: reports } : {}) });
  if ("refused" in out) return refuse(out.refused);
  const kept = keptOf(out);
  if (!kept.length) refuse(`No space has every core requirement on file and met, or only its rent to check, so no shortlist is kept for ${nameOfSearch(searchName(was))}.`);
  const applied = await keepShortlist(businessId, row, { listings: kept, ...(reports.length ? { reports } : {}) } as unknown as Patch);
  // Listings it was given are said as not taken, never dropped without a word (rule 8).
  const named = Array.isArray(patch.listings) && patch.listings.length;
  // The listings it was given are not taken (the shortlist is matching's groups, the owner's rule): said as data, never dropped without a word.
  return named ? { ...applied, said: `${applied.said ?? ""}\n${resultLine({ notTaken: { listings: patch.listings as unknown[], why: "matching_groups" } })}` } : applied;
}

/** The shortlist kept by code for a search by its #id (real-run-1031 rule 3: match keeps what it shows); its words for Claude. */
export async function keepShortlistOf(businessId: number, searchId: number, patch: { listings: Array<{ id: number; why: string; /** How its row is shown: its group's name, when it is kept apart from the fits. */ shownAs?: string; /** Kept, shown, and not among the fits (FIX2: the rent-not-on-file group). */ notFit?: true }>; reports?: number[] }): Promise<string> {
  return (await keepShortlist(businessId, { id: searchId } as RecordRow, patch as unknown as Patch)).said ?? "";
}

async function keepShortlist(businessId: number, row: RecordRow | null, patch: Patch): Promise<Applied> {
  const zone = await (await import("../zone")).zoneOf(businessId);
  const was = await searchOf(businessId, row);
  const name = nameOfSearch(searchName(was));
  const given = (Array.isArray(patch.listings) ? patch.listings : []) as Array<{ id: number | string; why: string; shownAs?: string; notFit?: true }>;
  const { listingsOfIds } = await import("../listingSearch");
  const got = await listingsOfIds(businessId, given.map((g) => String(g.id)));
  if (got.unknown.length) refuse(`Not one of his listings: ${got.unknown.map((u) => `#${u}`).join(", ")}. Nothing was kept.`);
  const byId = new Map(got.rows.map((r) => [r.id, r] as const));
  const reading = readingOfFacts(requirementOfFacts(was.facts));
  // THE TRADE-OFFS AND THE FIGURES, BY CODE (feature 1, 10-24): each listing's typed columns against the client's needs and against
  // the rest of this shortlist (shortlistLines.ts); Claude's why is kept as its own words beside them.
  const { optionOfListing } = await import("../listingsTable");
  const { shortlistLinesOf, rowWords, notCoveredBy, reportsWithCoverage, searchSizeOf } = await import("../shortlistLines");
  const chosen = given.map((g) => byId.get(String(g.id).replace(/^#/, ""))!); // parse-only: our own #id form
  // THE REPORTS IT WAS RANKED FROM (build-1031 W5): each upload Claude names by its #id; each space's figures are that report's own
  // reading of it (the newest of the named reports that lists it), its availability said as of that report's day; a space none of them
  // lists is refused, named. "LATEST" IN CODE (build-1031 Rule 6): with no report named, each space's latest reading by its report's own
  // day (then the newer upload) is the one its figures are from, decided here from the dates, never by the model; the answer names it.
  const reports = Array.isArray(patch.reports) ? (patch.reports as number[]) : [];
  const { marketReadings } = await import("../marketStore");
  const { listingHistory } = await import("../../../../drizzle/schema");
  const { inList } = await import("../../../inList");
  const readingOf = new Map<number, Awaited<ReturnType<typeof marketReadings>>[number]>();
  // Every reading compared here is one of a file (the loop below takes no other), so each has its upload's id.
  const latestFirst = (a: { observedAt: Date; documentId: number | null }, b: { observedAt: Date; documentId: number | null }) => b.observedAt.getTime() - a.observedAt.getTime() || Number(b.documentId) - Number(a.documentId);
  for (const r of await marketReadings(businessId, reports.length ? reports : undefined, { where: [inList(listingHistory.listingId, chosen.map((l) => Number(l.id)))], cells: false })) {
    if (r.listingId == null || r.documentId == null) continue;
    const had = readingOf.get(r.listingId);
    if (!had || latestFirst(r, had) < 0) readingOf.set(r.listingId, r);
  }
  const notIn = reports.length ? chosen.filter((l) => !readingOf.has(Number(l.id))) : [];
  if (notIn.length) refuse(`Not in the report${reports.length === 1 ? "" : "s"} you ranked from (${reports.map((d) => `#${d}`).join(", ")}): ${notIn.map((l) => `#${l.id} ${String(l.fields.address ?? "")}`).join("; ")}. Nothing was kept.`);
  const dayOfReading = (id: number) => { const r = readingOf.get(id); return r ? r.observedAt.toISOString().slice(0, 10) : null; };
  const asRead = (l: (typeof chosen)[number]) => { const r = readingOf.get(Number(l.id)); return r ? { ...l, fileName: r.fileName ?? l.fileName, fields: { ...r.fields, offMarketAs: l.fields.offMarketAs, offMarketOn: l.fields.offMarketOn } as typeof l.fields } : l; };
  // ONE JUDGE (check R5-tradeoffs-one-judge): each space's verdict per need is match's, on what match judges, the listing's own facts. A
  // report's reading holds only what that report printed (the listing's largest contiguous size, its town from its ZIP and its kinds of
  // space are the listing's), so judged on the reading the true fits read "not on file: size, location, use". The figures shown stay the
  // report's own (W5).
  const { judgedOf } = await import("../match");
  const judged = await judgedOf(businessId, was.id, chosen.map((l) => ({ id: Number(l.id), fileName: String(l.fileName ?? ""), fields: l.fields })));
  if (!judged) refuse(`Client search #${was.id} is not on file. Nothing was kept.`);
  const lines = shortlistLinesOf(chosen.map((l) => ({ listingId: Number(l.id), option: optionOfListing(asRead(l)), judged: judged!.get(Number(l.id))!, reportDay: dayOfReading(Number(l.id)) })), "month");
  const { readKept, saveKept, reactionsOf, reactionWords } = await import("../rankingKept");
  // What the client said on earlier shortlists of this search, by listing: said beside a listing shown again, and the passed ones left out named.
  const reactions = await reactionsOf(businessId, was.id);
  const reactionOf = (id: number) => reactions.find((r) => r.listingId === id);
  const rows = chosen.map((l, i) => {
    const address = String(l.fields.address ?? "");
    const said = reactionOf(Number(l.id));
    // A space already marked no longer available goes on the shortlist marked, and is said (10-23).
    const gone = l.fields.offMarketAs ? { goneAs: String(l.fields.offMarketAs), goneOn: l.fields.offMarketOn == null ? null : String(l.fields.offMarketOn).slice(0, 10) } : {};
    return { address, label: given[i].shownAs ?? address, notFit: given[i].notFit === true, facts: `${rowWords(given[i].why, lines[i])}${said ? `. Earlier, ${reactionWords(said, zone)}` : ""}`, listingId: Number(l.id), ...gone };
  });
  // Where they were read from: the reports it was ranked from by name (W5), else his listings stated in chat.
  const used = Array.from(readingOf.values());
  const files = Array.from(new Set(used.map((r) => r.fileName).filter(Boolean))).join(", ") || "his listings stated in chat";
  const sourceAsOf = used.length ? used.map((r) => r.observedAt.toISOString().slice(0, 10)).sort().slice(-1)[0] : null;
  const fromDocumentIds = Array.from(new Set(used.map((r) => r.documentId).filter((d): d is number => d != null)));
  const before = await readKept(businessId, was.id);
  // The needs it was made for, as read back now (#111): what a later change is compared with.
  const needsThen = requirementRows(reading).map((r) => `${r.label}${r.value ? ` ${r.value}` : ""} (${r.mustHave ? "must" : r.flexible ? "flexible" : "preference"})`);
  // The fits are the ranking's fit list; a row kept apart (its group named on it) is shown, never counted a fit (FIX2, 10-31).
  await saveKept(businessId, was.id, { at: new Date().toISOString(), files, needs: needsThen, evaluated: rows.length, rows, fit: rows.filter((r) => !r.notFit).map((r) => r.address), fromDocumentIds, sourceAsOf });
  const towns = ((reading.criteria as Array<{ attribute: string; cities?: string[] }>).find((c) => c.attribute === "location")?.cities) ?? [];
  // THE ONE FOOTER (FIX3): the files its rows were read from, never another report on file (a shortlist from listings stated in chat
  // names none), and what the search asks that no report covers.
  const onFile = await reportsWithCoverage(businessId);
  const { answerFooter } = await import("../../../answerFooter");
  const coverage = answerFooter({ from: used.map((r) => r.fileName ?? ""), notCovered: notCoveredBy(onFile, onFile.filter((r) => fromDocumentIds.indexOf(r.id) >= 0), towns, searchSizeOf(reading.criteria as never)) });
  const shownIds = new Set(rows.map((r) => r.listingId));
  const passedOut = reactions.filter((r) => r.reaction === "pass" && (r.listingId == null || !shownIds.has(r.listingId)));
  const likedOut = reactions.filter((r) => r.reaction === "like" && r.listingId != null && !shownIds.has(r.listingId));
  const asRow = rowOf(was);
  return {
    before: asRow, after: asRow, 
    changed: [{ field: "shortlist", before: before ? before.fit.join("; ") : "", after: rows.map((r) => r.address).join("; ") }],
    said: [
      // Which report each space's figures are from, and how it was chosen (Rule 6): his named report, else each one's latest by date.
      `${name}'s shortlist is kept, ${rows.length} space${rows.length === 1 ? "" : "s"}, from ${files}${sourceAsOf ? `, as of ${new Date(`${sourceAsOf}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}` : ""}${used.length && !reports.length ? " (each space's latest report)" : ""}:`,
      ...rows.map((r, i) => `${i + 1}. ${r.address}${"goneAs" in r && r.goneAs ? ` (marked ${r.goneAs === "leased" ? "leased" : "no longer available"}${r.goneOn ? ` ${r.goneOn}` : ""})` : ""}: ${r.facts}`),
      coverage,
      ...(passedOut.length ? [`Left out after the client passed: ${passedOut.map((r) => `${r.address} (${reactionWords(r, zone)})`).join("; ")}.`] : []),
      ...(likedOut.length ? [`Liked before and not on this one: ${likedOut.map((r) => `${r.address} (${reactionWords(r, zone)})`).join("; ")}.`] : []),
    ].join("\n"),
    // ONE TAP TO TOUR THEM (feature 1): the button's sentence names the client and the spaces by name, never an #id (rule 9: the phone puts it in his box).
    next: { label: "Plan tours", say: `Plan tours for ${name} of their shortlist: ${rows.map((r) => r.address).join("; ")}`.slice(0, 300) },
  };
}

/**
 * THE CLIENT'S REACTIONS TO THEIR SHORTLIST, KEPT ON THE ROWS SHOWN (feature 1, 10-24: "they like #2, not #4"): each like or pass on the
 * listing by its #id, with the client's words quoted, on the row of the shortlist that showed it (rankingKept.ts keepReaction). A need
 * that now matters more is op add (its class). The next shortlist reads every reaction (keepShortlist above). Nothing is sent.
 */
async function keepReactions(businessId: number, row: RecordRow | null, patch: Patch): Promise<Applied> {
  const was = await searchOf(businessId, row);
  const name = nameOfSearch(searchName(was));
  const given = (Array.isArray(patch.reactions) ? patch.reactions : []) as Array<{ listingId: number; reaction: "like" | "pass"; note?: string }>;
  const { keepReaction } = await import("../rankingKept");
  const kept: string[] = [], notShown: number[] = [], likedNow: string[] = [];
  for (const g of given) {
    const k = await keepReaction(businessId, was.id, { listingId: g.listingId, reaction: g.reaction, note: g.note ?? null, via: "chat" });
    if (!k) { notShown.push(g.listingId); continue; }
    if (g.reaction === "like") likedNow.push(k.address);
    kept.push(`${g.reaction === "like" ? "they like" : "they passed on"} ${k.current ? `#${k.position}, ` : ""}${k.address}${g.note?.trim() ? `: "${g.note.trim()}"` : ""}`);
  }
  if (!kept.length) refuse(`None of those is on a shortlist of ${name}, so no reaction was kept.\n${resultLine({ notOnShortlist: notShown }, [{ job: "read_records", kind: "client_search", args: { view: "ranking" } }])}`);
  const asRow = rowOf(was);
  return {
    before: asRow, after: asRow, 
    changed: [{ field: "reactions", before: "", after: kept.join("; ") }],
    said: [
      `Kept for ${name}: ${kept.join("; ")}.`,
      ...(notShown.length ? [resultLine({ notOnShortlist: notShown })] : []),
      JSON.stringify({ next: [{ job: "save_search", ids: { searchId: was.id } }, { job: "match", ids: { searchId: was.id } }] }),
    ].join("\n"),
    // One tap to tour the ones they like, named by address (rule 9).
    ...(likedNow.length ? { next: { label: "Plan tours", say: `Plan tours for ${name} of the spaces they like: ${likedNow.join("; ")}`.slice(0, 300) } } : {}),
  };
}

export const SEARCH_OPS: Record<string, OpSpec> = {
  // Opened and added to by save_search only (the plan 11-02, step 4, S2): its own tool, off change_record's list.
  open: {
    internal: true, tool: "save_search", effect: "internal", creates: true, fields: [], form: NEW_FORM, notOnCard: ["stated", "inferred", "openEnded", "said"], onCard: needsOnCard,
    fieldsSaid: `${SAY_FIELDS_SAID}; whose: clientId or client{name,email,phone,samePerson}, company, representatives[{name,email,phone,contactId,role}], dealId, newSearch`,
    describe: "open a new client's search: what they need (each figure he said, named in stated), and whose it is",
    example: { say: "new tenant client Dana Reyes needs 6 to 10k feet in Hayward under $1.95 NNN", patch: { client: { name: "Dana Reyes" }, sizeMinSf: 6000, sizeMaxSf: 10000, areas: ["Hayward"], rentValue: 1.95, basis: "nnn", stated: ["sizeMinSf", "sizeMaxSf", "areas", "rent", "basis"], said: "needs 6 to 10k feet in Hayward under $1.95 NNN" } },
    run: openSearch,
  },
  from_shown: {
    effect: "internal", creates: true, fields: [], form: NEW_FORM, notOnCard: ["stated", "inferred", "openEnded", "said"], onCard: needsOnCard,
    fieldsSaid: `${SAY_FIELDS_SAID}; whose: clientId or client{name,email,phone,samePerson}, company, representatives[{name,email,phone,contactId,role}], dealId, newSearch`,
    describe: "keep the listings he is looking at (the last list shown) as a client's search: its needs are what that list was found by, from his words or the search match ran on, each named in stated",
    example: { say: "save these as Dana Reyes's search", patch: { client: { name: "Dana Reyes" }, sizeMinSf: 6000, areas: ["Hayward"], stated: ["sizeMinSf", "areas"] } },
    run: fromShown,
  },
  add: {
    internal: true, tool: "save_search", effect: "internal", form: { ...SAY_FORM, ...WHO_FORM }, patchOptional: true, notOnCard: ["stated", "inferred", "openEnded", "said"], onCard: needsOnCard,
    fieldsSaid: `${SAY_FIELDS_SAID}; clientId or client{...}, company, representatives[{name,email,phone,contactId,role}], dealId`,
    describe: "add or change what a client's search needs (a later say wins per need; dropNeeds takes one away), or tie it to its client or deal; an archived search comes back",
    example: { say: "Dana can go to 12,000 feet now, dock doors are a must, and she would like a ground floor", patch: { sizeMaxSf: 12000, needs: [{ need: "dock doors", class: "must" }, { need: "ground floor", class: "preference", field: "floorLevel", test: "at_most", value: 1 }], stated: ["sizeMaxSf"] } },
    run: addNeeds,
  },
  shortlist: {
    effect: "internal",
    // MATCHING'S GROUPS, NEVER A PICK (the owner's FIX2 rule 1, 10-31): the shortlist kept is match's fits group and its rent-not-on-file group.
    form: { reports: z.array(z.number().int().positive()).min(1).optional().describe("The report or reports to shortlist from, each by its upload #id; none: every listing on file"),
      // Taken only to say it is not used: the shortlist is matching's groups (FIX2 rule 1), so a call that names listings still keeps them.
      listings: z.array(z.unknown()).optional().describe("Not used: the shortlist is matching's groups, never listings you name") },
    describe: "keep this client's shortlist: matching's fits group (every core requirement on file and met) and its spaces whose only gap is the rent (rent not on file, check with the broker), judged in code from the reports you name; never your own picks. The reply adds each one's figures and trade-offs from its record, the reports it rests on, and the client's earlier reactions: say them as given",
    example: { say: "make Dana's shortlist from the Hayward report", patch: { reports: [301] } },
    run: (biz, row, patch) => shortlistByMatch(biz, row, patch),
  },
  react: {
    effect: "internal",
    form: { reactions: z.array(z.object({
      listingId: z.number().int().positive().describe("The listing's #id as shown on the client's shortlist"),
      reaction: z.enum(["like", "pass"]).describe("like or pass, as the client said"),
      note: z.string().trim().min(1).max(500).optional().describe("What the client said about it, VERBATIM"),
    }).strict()).min(1).describe("Each listing the client reacted to") },
    describe: "keep the client's reactions to their shortlist (\"they like #2, not #4\"): each like or pass on the listing by its #id, with their words; a need that now matters more is saved with save_search",
    example: { say: "they like #2 and not #4, too small", patch: { reactions: [{ listingId: 812, reaction: "like" }, { listingId: 905, reaction: "pass", note: "too small" }] } },
    run: (biz, row, patch) => keepReactions(biz, row, patch),
  },
  archive: {
    effect: "internal", soft: true, undo: "restore", patchOptional: true, describe: "set a client's search down (scratch that): archived, never deleted",
    example: { say: "scratch the Dana search" },
    run: (biz, row, _p, ctx) => setStatus(biz, row, "archived", ctx),
  },
  restore: {
    effect: "internal", soft: true, patchOptional: true, describe: "bring an archived client's search back",
    example: { say: "bring Dana's search back" },
    run: (biz, row, _p, ctx) => setStatus(biz, row, "active", ctx),
  },
  rename: {
    effect: "internal", form: { renameTo: z.string().trim().min(1).max(200).describe("The client's new name, as he said it.") },
    describe: "rename the client everywhere their name is kept: their search, contact, deals, documents and calls",
    example: { say: "the client is Marrow Industries now, not Marrow Instruments", patch: { renameTo: "Marrow Industries" } },
    run: rename,
  },
};

// ── Undo of the search's own ops ─────────────────────────────────────────────────

/**
 * A search's op put back: its facts as they were, and its says and classes as they were (kept on the change's line, `$undo`,
 * by changeSearchRecord), with the requirement worked out from them again, through its store; a new search is archived,
 * never deleted.
 */
registerDomainUndo(SEARCH.changeKind, ["add", "archive", "restore", "rename"], async (businessId, ch) => {
  const facts = Object.fromEntries(Object.keys(ch.before).filter((k) => SEARCH.fields[k]).map((k) => [k, ch.before[k] ?? null]));
  const kept = ch.before.$undo as { criteria?: Requirement["criteria"]; needs?: Requirement["needs"] } | undefined;
  const says = kept && Array.isArray(kept.criteria) ? kept : null;
  if (!Object.keys(facts).length && !says) return { said: "That change has nothing to put back. Nothing was changed.", undone: false };
  const now = says ? await getSearchRecord(businessId, ch.recordId) : null;
  if (says && !now) return { said: "That client search is not on file any more. Nothing was changed.", undone: false };
  const req = says && now ? { criteria: says.criteria!, needs: says.needs ?? {}, said: String(facts.said ?? now.facts.said ?? "") } : null;
  const { said: _said, ...rest } = facts;
  const w = await changeSearchRecord(businessId, ch.recordId, req ? rest : facts, req, { domain: true, op: ch.op });
  if (!w.ok) return { said: w.refused, undone: false };
  return { said: `Undone. ${nameOfSearch(searchName(w.after))}'s search is back as it was.`, undone: true };
});
registerDomainUndo(SEARCH.changeKind, ["open"], async (businessId, ch) => {
  const w = await changeSearchRecord(businessId, ch.recordId, { status: "archived" }, null, { domain: true, op: "archive" });
  if (!w.ok) return { said: w.refused, undone: false };
  return { said: `Undone. That search is archived, kept, never deleted.`, undone: true };
});
