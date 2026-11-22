/**
 * THE DEAL'S STRICT WRITE TOOLS (the plan 11-02, step 3; the testing lane's ORDER.md S1, S4, S5): a new client, a deal opened for a client,
 * and a round of terms saved. Each input is required and none is nullable (0 optional fields, 0 unions), so Claude's strict mode holds
 * every call to its shape: a thing he did not say is an item left out of a list, never a null and never a made-up value (rule 3). Code
 * writes each typed item to its own typed column (rule 14) through the record's own op (dealOps.ts roundFromTool, dealFromTool); a part
 * that does not fit is named back and never stops the rest (the plan, step 2). change_record no longer takes op propose on a round or op
 * open_deal on a deal from the chat: it refuses it (the op is marked this tool's own, OpSpec.tool).
 *   new_client (S1)   name, kind (company or person; step 4), company (a list of 0 or 1)
 *   open_deal (S5)    clientId, kind, listingIds (a list of 0 or 1). A deal's side is its kind's own (deal.ts derive), so it is not asked.
 *   save_round (S4)   dealId, side, figures, wordTerms, dates, dropped
 */
import { resultLine } from "../../../sendResult";
import { z } from "zod";
import { clientRef, defineCapability, ref } from "../../../capabilities/define";
import { brokerageRun } from "./call";
import { factSlot, type SlotContract } from "../../../entities/factSlot";
import { CONTACT } from "../../../entities/horizontal/contact";
import { currentToolCallId } from "../../../_core/toolCallScope";
import { BASIS_TERMS, COUNT_TERMS, DAY_TERMS, FIGURE_TERMS, STORED_UNITS, TERM_KEYS, TERM_LABELS, TERMS_ROUND, type TermKey } from "../entities/termsRound";
import { LEASE_BASES } from "../entities/vocabularies";
import { DEAL, INCREASE_CAP_UNITS } from "../entities/deal";
import { PROPERTY } from "../entities/property";
import { OPEN_DEAL_SPEC } from "../entities/dealOps";
import { opFormOf } from "../../../records/doors";
import { DATE_PAIR } from "../../../entities/datePrecision";
import { isIsoDay } from "../../../entities/facts";

const WORDS = z.string().describe("His words for it, VERBATIM.");
const asEnum = (xs: readonly string[]) => z.enum(xs as unknown as [string, ...string[]]);

/** S4's lists, each item typed. */
const FIGURE_ITEM = z.object({
  term: asEnum(FIGURE_TERMS as readonly string[]).describe("The term the figure is of."),
  words: WORDS,
  figure: z.number().describe("The figure's number, as he said it."),
  unit: asEnum(STORED_UNITS).describe("Its unit. A deposit counted in months is months_of_rent; a span of time is days, months or years."),
  basis: asEnum([...LEASE_BASES, "none"]).describe("A rent's lease basis (base rate, option rate) when he said one; none for every other figure and for a rent said with none."),
  plain: z.array(z.boolean()).describe("[true] when his words say nothing beyond the figure (\"$4.40\"); [false] when they say more (\"$4.40, first year only\"), so his words are printed; empty when not judged."),
  count: z.array(z.number().int()).describe("For an option period, how many (\"two 5-year options\" is [2]); empty for every other term and when not said."),
});
const WORD_ITEM = z.object({
  term: asEnum(TERM_KEYS as readonly string[]).describe("A term said in words with no figure (a use, a lessor's work), or a figure term he gave no figure for."),
  words: WORDS,
});
const DATE_ITEM = z.object({
  term: asEnum(DAY_TERMS as readonly string[]).describe("The term the day is of: the offer's expiry, rent commencement, delivery, the closing."),
  words: WORDS,
  ...DATE_PAIR,
});

/** A day fact of the open, as one typed slot: save_round's date item without its term. */
const DAY_SLOT = DATE_ITEM.omit({ term: true });

const SAVE_ROUND = defineCapability({
  name: "save_round",
  label: "Saving the terms",
  module: "realestate",
  catalog: "Use when the owner gives terms on a deal: an offer, a counter, a change to the terms, a term dropped.",
  input: {
    dealId: ref("deal"),
    side: z.enum(["ours", "theirs"]),
    figures: z.array(FIGURE_ITEM),
    wordTerms: z.array(WORD_ITEM),
    dates: z.array(DATE_ITEM),
    dropped: z.array(asEnum(TERM_KEYS as readonly string[])),
    // THE CLIENT'S CAP ON YEARLY INCREASES IS A DEAL TERM ON THIS ONE PATH (the plan 11-02, step 4; the desk's ruling 5): kept typed on the
    // deal (deals.clientIncreaseCapValue and Unit, dealClientNeeds.ts), where each round's increase is read against it.
    note: factSlot(TERMS_ROUND, "note", "list"),
    status: z.array(z.enum(["draft", "sent", "countered"])),
    ourCommission: z.array(z.string()),
    companyIds: z.array(z.number().int()),
    then: z.array(z.enum(["letter", "signed", "addendum"])),
    increaseCap: z.array(z.object({
      figure: z.number(),
      unit: asEnum(INCREASE_CAP_UNITS),
      words: WORDS,
    })),
  },
  tier: "record",
  why: "Saves the terms he gave on his deal; sends nothing",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => {
    const { roundFromTool } = await import("../entities/dealOps");
    const [cap] = input.increaseCap;
    const capLines = cap ? await (await import("../entities/dealClientNeeds")).keepClientNeeds(biz.id, input.dealId as number, { needsBy: null, needsByPrecision: null, increaseCap: { value: cap.figure, unit: cap.unit as never } }, ctx.said) : [];
    // A cap alone is no round of terms: nothing else is written.
    if (!input.figures.length && !input.wordTerms.length && !input.dates.length && !input.dropped.length && !input.note.length && !input.then.length) return capLines.length ? capLines.join("\n") : "Nothing was given to save.";
    const patch: Record<string, unknown> = { dealId: input.dealId, authoredBy: input.side === "ours" ? "us" : "them" };
    const named: string[] = [];
    for (const w of input.wordTerms) patch[w.term] = w.words;
    for (const f of input.figures) {
      patch[f.term] = f.words;
      patch[`${f.term}Value`] = f.figure;
      patch[`${f.term}Unit`] = f.unit;
      if (f.basis !== "none" && (BASIS_TERMS as readonly string[]).indexOf(f.term) >= 0) patch[`${f.term}Basis`] = f.basis;
      if (f.plain.length) patch[`${f.term}Plain`] = f.plain[0];
      if (f.count.length && (COUNT_TERMS as readonly string[]).indexOf(f.term) >= 0) patch[`${f.term}Count`] = f.count[0];
      else if (f.count.length) named.push(`a count is kept on an option period only: ${TERM_LABELS[f.term as TermKey]}'s ${f.count[0]} not kept`);
    }
    for (const d of input.dates) {
      patch[d.term] = d.words;
      // A day that is no day (YYYY-MM-DD) keeps his words, named back; the rest is saved.
      if (!isIsoDay(d.day)) { named.push(`${TERM_LABELS[d.term as TermKey]}'s day "${d.day}" is no day (YYYY-MM-DD): kept as his words only`); continue; }
      patch[`${d.term}On`] = d.day;
      if (d.precision !== "day") patch[`${d.term}OnPrecision`] = d.precision;
    }
    if (input.dropped.length) patch.drop = input.dropped;
    // The round's own facts, each as he said it (the desk's field sweep, 11-02).
    if (input.note.length) patch.note = input.note[0];
    if (input.status.length) patch.status = input.status[0];
    if (input.ourCommission.length) patch.ourCommission = input.ourCommission[0];
    if (input.companyIds.length) patch.companyId = input.companyIds[0];
    if (input.then.length) patch.then = input.then[0];
    const out = await roundFromTool(biz.id, patch, ctx.said, currentToolCallId());
    // A FIGURE TERM SAID IN WORDS ONLY IS ASKED FOR (the plan 11-02, step 2: the round saves; the missing figure is named back and asked): by
    // the terms' typed lists, never his words.
    const noFigure = input.wordTerms.filter((w) => (FIGURE_TERMS as readonly string[]).indexOf(w.term) >= 0 && !input.figures.some((f) => f.term === w.term) && !input.dates.some((d) => d.term === w.term));
    // As data (2.10): the terms kept with no figure, and save_round as the next step once he gives them.
    const ask = out.ok && noFigure.length ? resultLine({ noFigure: noFigure.map((w) => w.term) }, [{ job: "save_round" }]) : "";
    return [...capLines, out.words, ...(named.length ? [`Not kept as a day: ${named.join("; ")}.`] : []), ...(ask ? [ask] : [])].join("\n\n");
  }),
});

/**
 * EVERY FACT THE OLD OPEN TOOK, ONE SLOT EACH (the desk's standing rule, 11-02: every field a broker can set today gets a slot, a required list
 * of 0 or 1): made from the deal's own open form (dealOps.ts OPEN_DEAL_FORM through opFormOf), so a fact the form gains is a slot here. Left
 * out, each for its reason: kind, clientId and the listing are this tool's own inputs; stated and inferred are replaced by his words (a slot
 * filled is a fact said); the cap on yearly increases is save_round's (ruling 5); the opening terms are save_round's after the open; a client
 * company is new_client's; a precision whose day the open does not take is code's.
 */
const OPEN_DEAL_LEFT = new Set(["kind", "clientId", "clientSaid", "marketListingId", "stated", "inferred", "clientIncreaseCapValue", "clientIncreaseCapUnit", "opening", "clientCompany",
  "offMarketOnPrecision", "spaceGoneOnPrecision", "clientNeedsBySaidOnPrecision"]);
/** A slot named for what it holds where the form's own name says less. */
const OPEN_DEAL_RENAMED: Record<string, string> = { buildingIds: "propertyId", searchIds: "searchId" };
const OPEN_DEAL_FACTS = (() => {
  const form = opFormOf(DEAL as never, OPEN_DEAL_SPEC).shape as Record<string, z.ZodTypeAny>;
  const back = Object.fromEntries(Object.entries(OPEN_DEAL_RENAMED).map(([a, b]) => [b, a]));
  const inner = (t: z.ZodTypeAny): z.ZodTypeAny => ((t as { unwrap?: () => z.ZodTypeAny }).unwrap ? inner((t as unknown as { unwrap: () => z.ZodTypeAny }).unwrap()) : t);
  // A DAY IS ONE TYPED SLOT, {day, precision, words}, as save_round's dates (0 unions): the form's day (a day or a period, seven shapes) and its
  // precision field fold into it, and the needs-by's words with it.
  const days = Object.keys(form).filter((k) => `${k}Precision` in form);
  const folded = new Set([...days.map((k) => `${k}Precision`), "clientNeedsBySaid"]);
  const slot = (k: string) => (days.indexOf(k) >= 0 ? DAY_SLOT : inner(form[k]));
  return z.object(Object.fromEntries(Object.keys(form).filter((k) => !OPEN_DEAL_LEFT.has(k) && !folded.has(k))
    // Tied to its contract fact by key (item 2.11): the deal's own, or the building's (OPEN_BASE's building fields, dealOps.ts, are the
    // property's facts); its description generated from the fact's describe; none without a fact.
    .map((k) => [back[k] ?? k, k in DEAL.facts ? factSlot(DEAL as SlotContract, k, "list", DAY_SLOT) : k in PROPERTY.facts ? factSlot(PROPERTY as SlotContract, k, "list", DAY_SLOT) : z.array(slot(k))])));
})();
/** Every fact slot of open_deal, by name, in its order: a call says each one, empty when not said. */
export const OPEN_DEAL_FACT_NAMES = Object.keys(OPEN_DEAL_FACTS.shape);
/** The day slots of the open (each folded from a day and its precision). */
const OPEN_DEAL_DAYS = ["clientNeedsBy", "leaseStartsOn", "consentedOn"];

const OPEN_DEAL = defineCapability({
  name: "open_deal",
  // It reads the spaces a report's reading writes: it waits for the reading of a report sent with this message (2.7, 1eg-f).
  afterReports: true,
  label: "Opening the deal",
  module: "realestate",
  catalog: "Use when the owner starts a tenant rep, buyer rep or management deal for a client.",
  input: {
    ...clientRef(),
    kind: z.enum(["tenant_rep", "buyer_rep", "management"]),
    listingIds: z.array(z.number().int()),
    facts: OPEN_DEAL_FACTS,
  },
  tier: "record",
  why: "Opens a deal on his book; sends nothing",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => {
    const { dealFromTool } = await import("../entities/dealOps");
    // A deal is on one space: the first listing is taken, any other named back.
    const [first, ...more] = input.listingIds;
    // Each fact said, its one value, on the open's own fields (the desk's field sweep, 11-02); a fact not said is left out, never a default.
    const facts: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input.facts as Record<string, unknown[]>)) {
      if (!v.length) continue;
      if (OPEN_DEAL_DAYS.indexOf(k) < 0) { facts[OPEN_DEAL_RENAMED[k] ?? k] = v[0]; continue; }
      // A day: the day itself, its precision when not a day, and for the needs-by his words.
      const d = v[0] as { day: string; precision: string; words: string };
      facts[k] = d.day;
      if (d.precision !== "day") facts[`${k}Precision`] = d.precision;
      if (k === "clientNeedsBy") facts.clientNeedsBySaid = d.words;
    }
    const out = await dealFromTool(biz.id, { clientId: (input.clientId as number[])[0], kind: input.kind, listingId: first ?? null, facts }, ctx.said, currentToolCallId());
    return [out.words, ...(more.length ? [`A deal is on one space: ${more.map((i) => `#${i}`).join(", ")} not taken.`] : [])].join("\n\n");
  }),
});

const NEW_CLIENT = defineCapability({
  name: "new_client",
  label: "Adding the client",
  module: "realestate",
  catalog: "Use when the owner names a new client to add. Do not use change_record for someone not on file. samePerson: [false] when no contact on file is this person, [true] when one is; leave it empty only if you have not seen the contacts, and the tool then shows them.",
  input: {
    name: factSlot(CONTACT, "name", "one"),
    kind: z.enum(["company", "person"]),
    company: factSlot(CONTACT, "company", "list"),
    // HIS WORD ON A NAME LIKE ONE ON FILE (DECISIONS 1bi): false when he says this is someone new; true when he says it is the one on file; empty: not said.
    samePerson: z.array(z.boolean()),
  },
  tier: "record",
  why: "Adds a contact to his book; sends nothing",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => {
    const { execChangeRecord } = await import("../../../records/change");
    const { recordsFor } = await import("../../../verticalModule");
    const company = input.company[0]?.trim();
    const out = await execChangeRecord(biz.id, { kind: "contact", op: "add", patch: { name: input.name, kind: input.kind, ...(company ? { company } : {}), stated: ["name", "kind", ...(company ? ["company"] : [])], ...(input.samePerson.length ? { samePerson: input.samePerson[0] } : {}) } } as never, ctx.said, await recordsFor(biz.id), { byTool: "new_client" });
    return "text" in out ? out.text : "";
  }),
});

/** The deal's strict write tools, in the order they are offered. */
export const ROUND_TOOL_CAPABILITIES = [NEW_CLIENT, OPEN_DEAL, SAVE_ROUND];
