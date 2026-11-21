/**
 * A CLIENT'S SEARCH, OPENED AND ADDED TO ON ONE STRICT TOOL (the plan 11-02, step 4; the testing lane's ORDER.md S2; the desk's ruling: not
 * split, so a named need cannot be skipped). Each input is required and none is nullable (0 optional fields, 0 unions): a thing he did not say
 * is an item left out of a list, never a null and never a made-up value (rule 3). Each need is typed in its own list with his words beside it;
 * code puts each typed item on the search's own typed facts through the search's one write path (searchOps.ts open and add, run here by
 * change_record with byTool, so the provenance gate, the tied needs' check and the client's ties are the same ones). change_record no longer
 * takes op open or add on a client_search from the chat: it refuses it (the op is marked this tool's own, OpSpec.tool).
 *
 * THE FIELDS A NAMED NEED CAN TIE TO ARE THE ACCOUNT'S (the desk's ruling Q1 (a)): namedNeeds.field is checked here as words and sent to
 * Claude as an enum built per account at request time (searchFieldEnum, chatRouter.ts): the listing's own fields, the account's custom
 * fields and its other facts' keys (marketListing.ts tieFields). A field none of those is refused by searchOps.ts checkTiedNeeds, by name.
 */
import { resultLine } from "../../../sendResult";
import { z } from "zod";
import { clientRef, defineCapability, ref } from "../../../capabilities/define";
import { brokerageRun } from "./call";
import { DATE_PRECISIONS, periodInputOf } from "../../../entities/datePrecision";
import { isIsoDay } from "../../../entities/facts";
import { TIE_ROLE_KINDS } from "../../../entities/horizontal/contact";
import { LEASE_BASES, USE_KINDS } from "../entities/vocabularies";
import { NEED_CLASSES, PLACE_RULES, SEARCH } from "../entities/search";
import { factSlot } from "../../../entities/factSlot";
import { FEATURE_KEYS, FIELD_TESTS } from "../requirement";

const WORDS = z.string().describe("His words for it, VERBATIM.");
const CLASS = z.enum(NEED_CLASSES).describe("must, preference, flexible (said as about, around, or able to stretch), or unknown (asked of the client, never scored).");

/** The needs a bound is on, and the units each takes (BOUND_UNITS). */
export const BOUND_NEEDS = ["size", "contiguous", "rent", "budget", "price"] as const;
export const BOUND_UNITS = ["sf", "usd_per_sf_month", "usd_per_sf_year", "usd_per_month", "usd_per_year", "usd"] as const;
const UNITS_OF: Record<typeof BOUND_NEEDS[number], readonly typeof BOUND_UNITS[number][]> = {
  size: ["sf"], contiguous: ["sf"], rent: ["usd_per_sf_month", "usd_per_sf_year"], budget: ["usd_per_month", "usd_per_year"], price: ["usd"],
};
const BOUND = z.object({
  need: z.enum(BOUND_NEEDS).describe("What the bound is on: size (square feet), contiguous (square feet in one space), rent (per SF), budget (a month or a year), price (a buyer's)."),
  bound: z.enum(["at_least", "at_most"]).describe("at_least for a least (\"at least 2,000 feet\", \"from 2M\"), at_most for a most (\"under $4\", \"up to 5,500\")."),
  figure: z.number().describe("The figure, as he said it, in its unit."),
  unit: z.enum(BOUND_UNITS).describe("sf for a size; usd_per_sf_month or usd_per_sf_year for a rent; usd_per_month or usd_per_year for a budget; usd for a price."),
  basis: z.enum([...LEASE_BASES, "none"]).describe("The lease basis he said with a rent or a budget; none when he said none, and for a size or a price."),
  class: CLASS,
  givePct: z.array(z.number()).describe("The give or take he said on it, in percent (\"give or take 10%\" is [10]); empty when none."),
  allIn: z.boolean().describe("true when a budget was said as all-in (every cost in it); false otherwise."),
  words: WORDS,
});
const MOVE_IN = z.object({
  day: z.string().describe("The day they must be in by, YYYY-MM-DD; for a period said (a month, a season, a year), its first day, with that precision."),
  precision: z.enum(DATE_PRECISIONS).describe("How exact he said it: day only when he said the day of the month."),
  class: CLASS,
  words: WORDS,
});
const NAMED_NEED = z.object({
  // Sent to Claude as the account's own enum (searchFieldEnum); checked against the same list when called.
  field: z.string().describe("The field of his listings that holds the need, one of the list."),
  test: z.enum(FIELD_TESTS).describe("How the need is checked on the field: match (it holds the value), at_least, at_most (its figure against the value), within_days (its day within the value's days of today), present (it has any), lease_through (subleaseEndsOn: held through the month or day in valueText)."),
  valueNumber: z.array(z.number()).describe("The value when it is a figure (a count, feet, days); empty otherwise."),
  valueText: z.array(z.string()).describe("The value when it is one of the field's choices or words, or for lease_through a month YYYY-MM (a day YYYY-MM-DD only when he said the day); empty otherwise."),
  valueYesNo: z.array(z.boolean()).describe("The value when the field is a yes or no; empty otherwise. All three empty for present."),
  preferNumber: z.array(z.number()).describe("A better figure the client would rather have (\"24 feet, 28 would be better\" is [28]); empty when none."),
  class: CLASS,
  words: WORDS,
});
const FEATURE_NEED = z.object({
  key: z.enum([...FEATURE_KEYS, "other"]).describe("The feature, from the list; other for a feature none of them names (his words say it)."),
  class: CLASS,
  words: WORDS,
});
const PLACE = z.object({
  rule: z.enum(PLACE_RULES).describe("not_south_of, not_north_of, not_east_of, not_west_of a town or a street address with its town, or within miles of one."),
  of: z.string().describe("The town, or the street address with its town, as he said it."),
  miles: z.array(z.number()).describe("For within: the miles, [n]; empty for the other rules."),
});
const REP = z.object({
  contactId: z.number().int().describe("The person's contact #id (new_client adds one not on file)."),
  role: z.enum(TIE_ROLE_KINDS).describe("Their kind of role for the client: representative, broker, decision_maker, finance, operations, or other."),
  words: WORDS,
});

const SAVE_SEARCH = defineCapability({
  name: "save_search",
  label: "Saving the client's needs",
  module: "realestate",
  catalog: "Use when the owner gives what a client needs, opens a client's search, or changes one.",
  input: {
    searchIds: z.array(z.number().int()),
    ...clientRef(),
    dealIds: z.array(z.number().int()),
    newSearch: z.boolean(),
    useWords: z.array(z.string()),
    // The owner's ruling, 11-02: "medical office" is medical only; a plain office space does not count.
    kinds: z.array(z.enum(USE_KINDS)),
    towns: z.array(z.string()),
    downtownTowns: z.array(z.string()),
    between: z.array(z.object({ from: z.string(), to: z.string() })),
    bounds: z.array(BOUND),
    moveIn: z.array(MOVE_IN),
    namedNeeds: z.array(NAMED_NEED),
    featureNeeds: z.array(FEATURE_NEED),
    exclusions: factSlot(SEARCH, "exclusions", "one"),
    placeRules: z.array(PLACE),
    representatives: z.array(REP),
    dropped: z.array(z.string()),
  },
  tier: "record",
  why: "Saves what his client needs; sends nothing",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => {
    const { patch, named } = searchPatchOf(input as SearchInput);
    const { execChangeRecord } = await import("../../../records/change");
    const { recordsFor } = await import("../../../verticalModule");
    // The person's name is the contact's own (the reps' form names each one); passed by #id only.
    if (input.representatives.length) {
      const { CONTACT_STORE } = await import("../../../entities/horizontal");
      for (const r of patch.representatives as Array<{ contactId: number; name: string }>) {
        const c = await CONTACT_STORE.get(biz.id, r.contactId);
        if (!c) return `There is no contact #${r.contactId}. Nothing was saved.`;
        r.name = String((c as { facts: { name?: unknown } }).facts.name ?? "");
      }
    }
    const [target] = input.searchIds;
    const out = await execChangeRecord(biz.id, { kind: "client_search", op: target != null ? "add" : "open", ...(target != null ? { targetId: target } : {}), patch } as never, ctx.said, await recordsFor(biz.id), { byTool: "save_search" });
    const text = "text" in out ? out.text : "";
    const done = !("refused" in out && out.refused);
    // KINDS NOT CLEAR ON A NEW SEARCH (the desk's S2 ruling): the search saves, and the same reply asks.
    // As data (2.10): no kind of space given on a new search; the choices, and save_search next.
    const ask = done && target == null && !input.kinds.length ? resultLine({ ask: { kinds: USE_KINDS } }, [{ job: "save_search" }]) : "";
    return [text, ...(named.length ? [`Not kept: ${named.join("; ")}.`] : []), ...(ask ? [ask] : [])].join("\n\n");
  }),
});

type SearchInput = {
  searchIds: number[]; clientId: number[]; clientSaid: string[]; dealIds: number[]; newSearch: boolean; useWords: string[]; kinds: string[]; towns: string[]; downtownTowns: string[];
  between: Array<{ from: string; to: string }>; bounds: Array<z.infer<typeof BOUND>>; moveIn: Array<z.infer<typeof MOVE_IN>>; namedNeeds: Array<z.infer<typeof NAMED_NEED>>;
  featureNeeds: Array<z.infer<typeof FEATURE_NEED>>; exclusions: string[]; placeRules: Array<z.infer<typeof PLACE>>; representatives: Array<z.infer<typeof REP>>;
  dropped: string[];
};

/**
 * S2'S TYPED LISTS AS THE SEARCH'S OWN FACTS (searchOps.ts SAY_FORM and WHO_FORM), each by its typed slot and never by his words: a bound to
 * its fact by need and bound, a per-year figure to its month (a twelfth), each need's class under the need it is, each fact passed named in
 * stated (his words are with it). A part that does not fit its slot is named back and the rest is kept. Pure.
 */
export function searchPatchOf(input: SearchInput): { patch: Record<string, unknown>; named: string[] } {
  const p: Record<string, unknown> = {};
  const needs: Array<Record<string, unknown>> = [];
  const stated = new Set<string>();
  const named: string[] = [];
  const said: string[] = [];
  const put = (fact: string, value: unknown) => { p[fact] = value; stated.add(fact); };
  if (input.clientId[0] != null) p.clientId = input.clientId[0];
  if (input.dealIds.length) p.dealId = input.dealIds[0];
  if (input.dealIds.length > 1) named.push(`a search is for one deal: ${input.dealIds.slice(1).map((d) => `#${d}`).join(", ")} not taken`);
  if (input.newSearch) p.newSearch = true;
  if (input.useWords.length) p.uses = input.useWords;
  if (input.kinds.length) p.kinds = input.kinds;
  const towns = [...input.towns, ...input.between.flatMap((b) => [b.from, b.to]).filter((t) => input.towns.indexOf(t) < 0)];
  if (towns.length) put("areas", towns);
  if (input.downtownTowns.length) p.downtownAreas = input.downtownTowns;
  if (input.between.length) p.areasBetween = true;
  // Bounds: a price's most said twice, the flexible one is how far it stretches.
  const priceMosts = input.bounds.filter((b) => b.need === "price" && b.bound === "at_most");
  for (const b of input.bounds) {
    said.push(b.words);
    if (UNITS_OF[b.need].indexOf(b.unit) < 0) { named.push(`${b.need} "${b.words}": ${b.unit} is not a unit of ${b.need}`); continue; }
    const monthly = b.unit === "usd_per_sf_year" || b.unit === "usd_per_year" ? b.figure / 12 : b.figure;
    const give = b.givePct[0];
    // FLEXIBLE, AS SAID (the desk's rulings 2 and 3): a size said about, a rent said around, a budget that can stretch, each kept by its typed
    // fact from the bound's typed class; his words stay on the bound.
    if (b.need === "size" || b.need === "contiguous") {
      put(b.bound === "at_least" ? "sizeMinSf" : "sizeMaxSf", b.figure);
      if (b.class === "flexible") p.sizeAbout = true;
      if (give != null) put("sizeTolerancePct", give);
      needs.push({ need: "size", class: b.class });
    } else if (b.need === "rent") {
      if (b.bound !== "at_most") { named.push(`rent "${b.words}": a least rent is no need the search keeps`); continue; }
      put("rentValue", monthly);
      if (b.class === "flexible") p.rentAround = true;
      if (give != null) put("rentTolerancePct", give);
      if (b.basis !== "none") { p.basis = b.basis; stated.add("basis"); }
      needs.push({ need: "rent", class: b.class });
    } else if (b.need === "budget") {
      if (b.bound !== "at_most") { named.push(`budget "${b.words}": a least budget is no need the search keeps`); continue; }
      put("budgetValue", monthly);
      if (b.class === "flexible") p.budgetStretch = true;
      if (b.allIn) p.budgetAllIn = true;
      if (b.basis !== "none") { p.basis = b.basis; stated.add("basis"); }
      needs.push({ need: "budget", class: b.class });
    } else {
      if (b.bound === "at_least") put("priceMin", b.figure);
      else if (priceMosts.length > 1 && b.class === "flexible") put("priceStretchTo", b.figure);
      else put("priceValue", b.figure);
      needs.push({ need: "price", class: b.class });
    }
  }
  const [m, ...moreMoveIn] = input.moveIn;
  if (m) {
    if (!isIsoDay(m.day)) named.push(`move-in "${m.words}": "${m.day}" is no day (YYYY-MM-DD)`);
    else {
      // The search's form takes the typed period (datePrecision.ts PERIOD_INPUT): made from the day and its precision.
      put("moveInBy", periodInputOf(m.day, m.precision as never));
      p.moveInBySaid = m.words;
      needs.push({ need: "move-in", class: m.class });
    }
  }
  if (moreMoveIn.length) named.push("a search keeps one move-in: the first is kept");
  for (const n of input.namedNeeds) {
    const vals = [...n.valueNumber, ...n.valueText, ...n.valueYesNo];
    if (vals.length > 1) { named.push(`"${n.words}": one value only`); continue; }
    needs.push({ need: n.words, class: n.class, field: n.field, test: n.test, ...(vals.length ? { value: vals[0] } : {}), ...(n.preferNumber.length ? { prefer: n.preferNumber[0] } : {}) });
  }
  for (const f of input.featureNeeds) needs.push({ need: f.words, class: f.class, ...(f.key !== "other" ? { key: f.key } : {}), inNoField: true });
  if (needs.length) p.needs = needs;
  if (input.dropped.length) p.dropNeeds = input.dropped;
  if (input.exclusions.length) p.exclusions = input.exclusions;
  if (input.placeRules.length) p.placeRules = input.placeRules.map((r) => ({ rule: r.rule, of: r.of, ...(r.rule === "within" && r.miles.length ? { miles: r.miles[0] } : {}) }));
  if (input.representatives.length) p.representatives = input.representatives.map((r) => ({ contactId: r.contactId, name: "", role: r.words, roleKind: r.role }));
  p.stated = Array.from(stated);
  return { patch: p, named };
}

/**
 * THE FIELDS A NAMED NEED CAN TIE TO, FOR THIS ACCOUNT (the desk's ruling Q1 (a)): the listing's own, the account's custom fields and its
 * other facts' keys, as marketListing.ts tieFields names them; read each request.
 */
export async function searchFieldEnum(businessId: number): Promise<string[]> {
  const { MARKET_LISTING, tieFields } = await import("../entities/marketListing");
  const { extraKeysForTies } = await import("../entities/searchOps");
  const { fieldsOf } = await import("../../../entities/customFields");
  return tieFields(await fieldsOf(businessId, MARKET_LISTING.name), await extraKeysForTies(businessId)).map((f) => f.name);
}

/** The search's strict tool. */
export const SEARCH_TOOL_CAPABILITIES = [SAVE_SEARCH];
