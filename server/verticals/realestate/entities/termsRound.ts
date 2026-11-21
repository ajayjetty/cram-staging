/**
 * A ROUND OF TERMS, ONE CONTRACT (G3.10, 10-17; ENTITY-CONTRACT-DESIGN.md 2.4; the owner's rule 14).
 *
 * A negotiation is kept as rounds (dealTerms), each round the terms as they stood after it. A term was a key in an any-key
 * map of his words, with its figure in a second map beside it, and anything with no field went under "other". Now each term
 * the lease and purchase letters negotiate is declared here once, with its columns on the round's own row:
 *  - his words for it, VERBATIM (`<term>`);
 *  - for a term that may be a day: the day, a real date (`<term>On`);
 *  - for a term that is a figure: its number (`<term>Value`), its unit (`<term>Unit`, one of STORED_UNITS), a rent's basis
 *    (`<term>Basis`, one of LEASE_BASES, the base rate and the option rate only) and Claude's reading that his words say
 *    nothing beyond that figure (`<term>Plain`).
 * The list is the letters' own (the lease letter's fields and the purchase letter's, dealTerms.ts before G3.10), less what
 * belongs to the listing (a listing's premises, use, rent commencement, agreement days and asking stay refused on a listing
 * by LISTING.termKeys, and are read from the listing) and less "other": a term nobody has a field for is not kept as
 * words anywhere; it is refused by name ("no field for parking ratio yet") until typed custom fields exist (G3.12).
 *
 * The round's own facts beside its terms: the deal it is on, its number, its status (a later round marks it superseded,
 * never deletes it; op withdraw marks it withdrawn), who moved, the day both sides accepted, the status an undo puts back,
 * and his note. Written only through TERMS_STORE (entities/index.ts), from dealTerms.ts; read through its projection
 * (dealTerms.ts roundOf). Pure: no database here.
 */
import { z } from "zod";
import { dealTermChanges, dealTerms } from "../../../../drizzle/schema";
import { defineEntity, type EntityContract, type Facts } from "../../../entities/defineEntity";
import { fact, isIsoDay, openWord, type BooleanFact, type MoneyFact, type TextFact } from "../../../entities/facts";
import { DATE_PRECISIONS, PERIOD_DAY_RULE, PERIOD_FORMS, PERIOD_INPUT, asPeriod, periodSaid } from "../../../entities/datePrecision";
import { FIELD_DEF_FORM } from "../../../entities/customFields";
import { FIGURE_UNITS, sayFigure } from "../termFigures";
import { LEASE_BASES, LEASE_BASIS_WORDS, ROUND_PARTY, type LeaseBasis } from "./vocabularies";
import { sql } from "drizzle-orm";

/**
 * The terms a lease round negotiates (the lease letter's fields), in the order a round says them. THE DAY THE OFFER LAPSES IS A LEASE
 * LETTER'S TOO (bug 11-02 b: "the offer expires November 16" on a tenant's deal was refused as a purchase term, and a lease form's
 * "accepted in writing by ____" blank, placed on it, stopped every draft): every lease letter form on file has that line.
 */
export const LEASE_TERMS = [
  "premises", "use", "term", "optionPeriod", "baseRate", "operatingExpenses", "securityDeposit", "optionRate", "rentalCommencement",
  "deliveryOfPremises", "lessorWork", "conditionOfPremises", "commissions", "freeRent", "tiAllowance", "annualIncrease",
  "commissionPaidBy", "assignment", "equipment", "offerExpires",
] as const;
/** The terms a purchase round negotiates (the purchase letter's fields). */
export const PURCHASE_TERMS = [
  "purchasePrice", "inspectionDays", "titleAndSurvey", "closingCost", "earnestMoney", "earnestMoneyIncreased", "closingDays",
  "titleCompany", "exclusivityDays", "commission", "offerExpires", "commissionPaidBy",
] as const;
/** Every term a round can carry, each once. */
export const TERM_KEYS = Array.from(new Set<string>([...LEASE_TERMS, ...PURCHASE_TERMS])) as unknown as readonly [TermKey, ...TermKey[]];
export type TermKey = (typeof LEASE_TERMS)[number] | (typeof PURCHASE_TERMS)[number];

/** The terms that are words only: a name, a description, who pays. No number is kept for them. */
export const WORD_TERMS: readonly TermKey[] = ["use", "lessorWork", "conditionOfPremises", "commissionPaidBy", "assignment", "equipment", "titleCompany"];
/** The terms that are a figure (a number with its unit) beside his words. */
export const FIGURE_TERMS = TERM_KEYS.filter((k) => WORD_TERMS.indexOf(k) < 0) as TermKey[];
/**
 * THE TERMS THAT MAY BE A DAY (rule 14: a real date, never a number): rent commencement, delivery of the premises, the
 * closing and the day an offer lapses. Each also has `<term>On`, a date column; a figure given in days or months stays a figure.
 */
export const DAY_TERMS: readonly TermKey[] = ["rentalCommencement", "deliveryOfPremises", "closingDays", "offerExpires"];
/**
 * THE TERMS WHOSE FIGURE IN DAYS, MONTHS OR YEARS IS A SPAN OF TIME (bug 11-02 b: a deposit of "one month's base rent", typed 1 month,
 * printed "Security Deposit: 1 month" on the letter, words nobody said): the lease's length, its free rent and option, and the days or
 * months to a day of the deal. A letter prints such a figure in place of his words; any other term in those units (a deposit counted
 * in months of rent) prints his words (generate.ts termsForLetter). Typed keys; no word read.
 */
export const SPAN_TERMS: readonly TermKey[] = ["term", "optionPeriod", "freeRent", "rentalCommencement", "deliveryOfPremises", "inspectionDays", "titleAndSurvey", "closingDays", "exclusivityDays", "offerExpires"];
/** The terms that are a rent, and so may carry a lease basis. */
export const BASIS_TERMS: readonly TermKey[] = ["baseRate", "optionRate"];
/**
 * THE TERMS THAT MAY COME MORE THAN ONCE (rule 14, 10-20; migration 0075): "two 5-year options" is the option period's figure
 * (5 years) and how many of it (2), `<term>Count`, a count of its own column. Until then the 2 lived only in his words.
 */
export const COUNT_TERMS: readonly TermKey[] = ["optionPeriod"];

/** What he calls each term, from the letters' own lines. */
export const TERM_LABELS: Record<TermKey, string> = {
  premises: "Premises", use: "Use", term: "Term", optionPeriod: "Option period", baseRate: "Base rate", operatingExpenses: "Operating expenses",
  securityDeposit: "Security deposit", optionRate: "Option rate", rentalCommencement: "Rental commencement", deliveryOfPremises: "Delivery of premises",
  lessorWork: "Lessor work", conditionOfPremises: "Condition of premises", commissions: "Commissions", freeRent: "Free rent", tiAllowance: "TI allowance",
  annualIncrease: "Annual increase", commissionPaidBy: "Commission paid by", assignment: "Assignment and subletting", equipment: "Equipment",
  purchasePrice: "Purchase price", inspectionDays: "Inspection period", titleAndSurvey: "Title and survey", closingCost: "Closing cost",
  earnestMoney: "Earnest money deposit", earnestMoneyIncreased: "Increased deposit", closingDays: "Closing", titleCompany: "Title company",
  exclusivityDays: "Exclusivity period", commission: "Commission", offerExpires: "Offer expires",
};

/** A round's status. withdrawn is op withdraw's alone (dealTerms.ts removeVersion), never passed in. */
export const TERM_STATUSES = ["draft", "sent", "countered", "accepted", "superseded", "declined", "amendment"] as const;
export const ROUND_STATUSES = [...TERM_STATUSES, "withdrawn"] as const;
export const ROUND_SIDES = ["us", "them"] as const;

/** A lease basis said as he reads it ("NNN", "full service"), from its typed value (vocabularies.ts, defined once). */
export const BASIS_WORDS = LEASE_BASIS_WORDS;
/**
 * A basis as the rounds' figures say it (BASIS_WORDS, or the value itself), back to its typed value; null when it is none of
 * them. Our own vocabulary compared whole, case and the space or underscore between its words aside; never his sentence. Pure.
 */
export function basisValueOf(said: string | null | undefined): LeaseBasis | null {
  // parse-only: our own vocabulary's spellings, compared whole
  const t = String(said ?? "").trim().toLowerCase().split(" ").join("_");
  if (!t) return null;
  return (LEASE_BASES as readonly string[]).indexOf(t) >= 0 ? (t as LeaseBasis) : null;
}

/** HIS WORDS FOR A TERM: one schema, the same object on every term's field and on the tools' terms forms. No length is put on them (rule 1). */
export const TERM_WORDS = z.string().trim().min(1).describe("His words for the term, VERBATIM.");
/** A figure's number, its unit, a rent's basis and the plain mark: one schema each, the same objects on every term. */
export const FIGURE_VALUE = z.number().min(0).describe("The figure's number.");
/** A figure's unit as its column keeps it: every unit but "date" (a day is a date column, `<term>On`). */
export const STORED_UNITS = FIGURE_UNITS.filter((u) => u !== "date") as unknown as readonly [string, ...string[]];

/**
 * EACH TERM'S OWN UNITS, ONE TABLE (the desk's rulings 11-02): a term's figure is kept only in a unit its term takes. A security deposit is
 * dollars or months of rent, and on a deposit the typed unit "months" IS months of rent (a deposit counted in months has no other meaning);
 * months of rent is a deposit's unit only. Every other term takes every stored unit but months of rent. Typed values only; no word read.
 */
const DEPOSIT_UNITS = ["usd", "months_of_rent"] as const;
const UNIT_SAME_AS: Partial<Record<TermKey, Partial<Record<string, string>>>> = { securityDeposit: { months: "months_of_rent" } };
export function unitsOfTerm(term: TermKey): readonly string[] {
  return term === "securityDeposit" ? DEPOSIT_UNITS : STORED_UNITS.filter((u) => u !== "months_of_rent");
}
/** The unit a term's figure is kept in, as its table takes it ("months" on a deposit is months of rent); null when the term takes no such unit. Pure. */
export function unitForTerm(term: TermKey, unit: string | null | undefined): string | null {
  const u = String(unit ?? "");
  const same = UNIT_SAME_AS[term]?.[u] ?? u;
  return unitsOfTerm(term).indexOf(same) >= 0 ? same : null;
}
export const FIGURE_UNIT = z.enum(STORED_UNITS).describe("Its unit.");
/** The unit as the tools take it: a stored unit, or "date" for a day (kept in `<term>On`, on a term that may be a day). */
const FORM_UNIT = z.enum(FIGURE_UNITS).describe("Its unit; date for a day or a period (the typed period in value).");
export const FIGURE_BASIS = openWord(LEASE_BASES, "A rent's basis (base rate, option rate only).");
export const FIGURE_PLAIN = z.boolean().describe("true unless his words say more than the number, its unit, a rent's basis and the term's name.");
const WHOLE = Number.MAX_SAFE_INTEGER;

function wordsFact(key: TermKey): TextFact {
  return { kind: "text", label: labelLower(TERM_LABELS[key]), describe: TERM_WORDS.description ?? "", column: (dealTerms as never)[key], maxLength: WHOLE, schema: TERM_WORDS };
}
function figureFact(key: TermKey): MoneyFact {
  const col = (s: string) => (dealTerms as unknown as Record<string, never>)[`${key}${s}`];
  const basis = BASIS_TERMS.indexOf(key) >= 0;
  return {
    kind: "money", label: labelLower(TERM_LABELS[key]), describe: TERM_WORDS.description ?? "",
    columns: { value: col("Value"), unit: col("Unit"), ...(basis ? { basis: col("Basis") } : {}), words: (dealTerms as never)[key] },
    units: STORED_UNITS as never, ...(basis ? { bases: LEASE_BASES as never, basesOpen: "lease_basis" } : {}), wordsAlone: true, wordsMax: WHOLE,
    schemas: { value: FIGURE_VALUE, unit: FIGURE_UNIT as never, ...(basis ? { basis: FIGURE_BASIS as never } : {}), words: TERM_WORDS },
  };
}
function plainFact(key: TermKey): BooleanFact {
  return { kind: "boolean", label: `${labelLower(TERM_LABELS[key])} said as the figure alone`, describe: FIGURE_PLAIN.description ?? "", column: (dealTerms as unknown as Record<string, never>)[`${key}Plain`], schema: FIGURE_PLAIN };
}
/** A label inside a sentence: lower case, a word in capitals kept ("TI allowance"). Pure. */
function labelLower(label: string): string {
  return label.split(" ").map((w) => (w.length > 1 && w === w.toUpperCase() ? w : w.toLowerCase())).join(" ");
}

function countFact(key: TermKey) {
  return fact.integer({ label: `how many ${labelLower(TERM_LABELS[key])}s`, column: (dealTerms as unknown as Record<string, never>)[`${key}Count`], unit: "count", min: 1,
    describe: `How many of the ${labelLower(TERM_LABELS[key])} his words give, a number ("two 5-year options" is 2), with its figure.` });
}

function dayFact(key: TermKey) {
  return fact.date({ ahead: true, label: `${labelLower(TERM_LABELS[key])} day`, column: (dealTerms as unknown as Record<string, never>)[`${key}On`], precision: (dealTerms as unknown as Record<string, never>)[`${key}OnPrecision`], describe: `The ${labelLower(TERM_LABELS[key])}'s day or period, as he said it: ${PERIOD_DAY_RULE}` });
}
/** How exact a day term was said, and whether it is still to be made a day (0182): kept by the record with the day. */
function dayPrecisionFact(key: TermKey) {
  return fact.enum({ label: `${labelLower(TERM_LABELS[key])} day, exact to`, column: (dealTerms as unknown as Record<string, never>)[`${key}OnPrecision`], vocabulary: DATE_PRECISIONS, describe: `How exact the ${labelLower(TERM_LABELS[key])} day was said: day, month, season, quarter, half, third or year.` });
}
function dayConfirmFact(key: TermKey) {
  return fact.boolean({ label: `${labelLower(TERM_LABELS[key])} day, to confirm`, column: (dealTerms as unknown as Record<string, never>)[`${key}OnConfirm`], describe: `True while the ${labelLower(TERM_LABELS[key])} day is a period still to be made a day: kept by the record.` });
}

const termFacts: Facts = {};
for (const k of TERM_KEYS) {
  if (WORD_TERMS.indexOf(k) >= 0) { termFacts[k] = wordsFact(k); continue; }
  termFacts[k] = figureFact(k);
  termFacts[`${k}Plain`] = plainFact(k);
  if (DAY_TERMS.indexOf(k) >= 0) { termFacts[`${k}On`] = dayFact(k); termFacts[`${k}OnPrecision`] = dayPrecisionFact(k); termFacts[`${k}OnConfirm`] = dayConfirmFact(k); }
  if (COUNT_TERMS.indexOf(k) >= 0) termFacts[`${k}Count`] = countFact(k);
}

const NOT_SEARCHED = "Claude's reading of his words when it recorded them, not a fact to search by";
/** A day term's confirm flag is kept by the record with the day, never passed (0182). */
const DAY_CONFIRM_KEPT = Object.fromEntries(DAY_TERMS.map((k) => [`${k}OnConfirm`, "kept by the record with the day"])) as Record<string, string>;

export const TERMS_ROUND = defineEntity({
  name: "termsRound",
  label: "round of terms",
  plural: "rounds of terms",
  owner: "realestate",
  table: dealTerms,
  // Kept on file and read by nothing (BUILD-1031 rule 1B, declared): asFirstStored, and the old JSON terms, figures and changes
  // (moved to the typed term columns and dealTermChanges, migration 0050; never read).
  unread: [dealTerms.asFirstStored, dealTerms.terms, dealTerms.figures, dealTerms.changes],
  // WHICH PARTY THE ROUND IS (Flow 11, 10-23; vocabularies.ts ROUND_PARTY, the one rule): read from its deal's kind and its typed author by
  // the deal's #id, so a read of rounds says "tenant" beside "us" on a tenant rep deal (the client's counter is ours). Never written.
  reads: { party: { label: "party", describe: "Whose round by party: tenant, landlord, buyer or seller, from the deal's kind and whose round (us or them). On a tenant rep deal our side is the tenant: the client's counter is our round.", sql: sql.raw(`(select case d."kind" ${Object.entries(ROUND_PARTY).map(([k, p]) => `when '${k}' then (case when "dealTerms"."authoredBy" = 'them' then '${p.them}' else '${p.us}' end)`).join(" ")} end from "deals" d where d."id" = "dealTerms"."dealId" and d."businessId" = "dealTerms"."businessId")`) } },
  idColumn: dealTerms.id,
  tenantColumn: dealTerms.businessId,
  changeKind: "terms_round_facts",
  labelField: "version", identity: [],
  // A round is named "Round 2", never a bare number on a card (#99).
  labelSaid: (v) => (v ? `Round ${v}` : "A round"),
  facts: {
    dealId: fact.ref({ label: "deal", column: dealTerms.dealId, to: "deal", describe: "The deal's #id." }),
    version: fact.integer({ label: "round", column: dealTerms.version, unit: "count", min: 1, describe: "The round's number on its deal." }),
    status: fact.enum({ label: "status", column: dealTerms.status, vocabulary: ROUND_STATUSES, describe: "draft, sent, countered, accepted, superseded, declined, amendment or withdrawn." }),
    authoredBy: fact.enum({ label: "whose round", column: dealTerms.authoredBy, vocabulary: ROUND_SIDES, describe: "us (our side) or them (the other side).",
      // On a card, by the typed value, in his words (L110: "whose round: them" on the owner's screen, 10-23).
      said: { us: "our offer", them: "their offer" } }),
    acceptedOn: fact.date({ label: "accepted on", column: dealTerms.acceptedOn, precision: dealTerms.acceptedOnPrecision, describe: "The day both sides accepted this round, YYYY-MM-DD, when the agreement or his words give it; not given, the day the agreement was recorded." }),
    overtookStatus: fact.enum({ label: "where the round before stood", column: dealTerms.overtookStatus, vocabulary: TERM_STATUSES, describe: "The status the round before had when this one overtook it." }),
    askedInTurn: fact.text({ label: "the chat turn that saved it", column: dealTerms.askedInTurn, maxLength: 64, describe: "The run id of the chat turn that saved this round (set by the op, 2.8b)." }),
    // His note on the round, and our own marks on it (the listing's asking, his listing agreement, a withdrawal). No length (rule 1).
    note: { ...fact.words({ label: "note", column: dealTerms.note, maxLength: WHOLE, notFor: [...TERM_KEYS], describe: "A note on the round, in his words: never a term." }), ownOf: "its own record's fact (round of terms: A note on the round, in his words: never a term)" },
    ...termFacts,
  },
  create: { required: ["dealId", "version"], forbidden: DAY_CONFIRM_KEPT },
  update: {
    forbidden: {
      ...DAY_CONFIRM_KEPT,
      dealId: "a round stays on its deal; change_record op merge on the deal moves a deal's rounds",
      version: "a round keeps its number",
      status: "a round's status moves by a later round (save_round), op settle, the Accept button or op withdraw",
      authoredBy: "whose round it is changes by change_record op set_side",
      overtookStatus: "kept by the round that overtook another, for its undo",
      askedInTurn: "the turn that saved a round stays the turn that saved it",
    },
  },
  // OUR OWN MARKS ON A ROUND, NEVER ON HIS SCREEN (L110, the owner's screen 10-23, rule 9: a round's card listed "base rate said as
  // the figure alone" for every term): each term's plain mark is Claude's reading of his words, and the status an undo puts back
  // is the store's. Claude still reads and writes them (query_records reads the contract's fields, not this list).
  display: {
    hide: {
      overtookStatus: "the status an undo puts back, kept for the undo",
      askedInTurn: "the chat turn's run id, kept so a repeated save in that turn writes no second round",
      ...Object.fromEntries(FIGURE_TERMS.map((k) => [`${k}Plain`, "Claude's reading that his words say nothing beyond the figure, kept for Claude"])),
    },
  },
  search: {
    exclude: {
      overtookStatus: "the status an undo puts back, not a fact of the negotiation",
      askedInTurn: "the chat turn's run id, not a fact of the negotiation",
      ...Object.fromEntries(FIGURE_TERMS.map((k) => [`${k}Plain`, NOT_SEARCHED])),
    },
  },
  rules: [
    // A figure is its number and its unit together, with his words beside it; a basis and the plain mark go with a number.
    (f, c) => {
      for (const k of FIGURE_TERMS) {
        if (!c.touched(k, `${k}Value`, `${k}Unit`, `${k}Basis`, `${k}Plain`, `${k}On`, `${k}Count`)) continue;
        const label = labelLower(TERM_LABELS[k]);
        const value = f[`${k}Value`], unit = f[`${k}Unit`];
        if ((value == null) !== (unit == null)) return `the ${label}'s figure needs its number and its unit together.`;
        if (value != null && (f[k] == null || String(f[k]).trim() === "")) return `the ${label}'s figure needs his words for it beside it.`;
        if (value == null && f[`${k}Basis`] != null) return `the ${label}'s basis goes with its figure.`;
        if (value == null && f[`${k}Count`] != null) return `how many ${label}s goes with its figure.`;
        const on = f[`${k}On`];
        if (on != null && value != null) return `the ${label} is a day or a figure, not both.`;
        if (on != null && (f[k] == null || String(f[k]).trim() === "")) return `the ${label}'s day needs his words for it beside it.`;
      }
      return null;
    },
  ],
}) as unknown as EntityContract;

/**
 * WHAT MOVED IN A ROUND, ONE LINE PER TERM (step 6, 10-19; migration 0050): the round's own record of what changed since the
 * round before, computed when the round is written (dealTerms.ts addVersion), each line typed: the term, its label, what it
 * said before and after, and whether he said to drop it (a flagged removal is how a term leaves the rounds when they are
 * folded). Was the JSON list `dealTerms.changes`. Written and read by dealTerms.ts only, in the round's change set; a line a
 * rewrite of the round no longer has is marked (`removedAt`), never deleted.
 */
export const TERMS_ROUND_CHANGE = defineEntity({
  name: "termsRoundChange",
  label: "change in a round", plural: "changes in a round",
  owner: "realestate",
  table: dealTermChanges,
  idColumn: dealTermChanges.id,
  tenantColumn: dealTermChanges.businessId,
  changeKind: "terms_round_change",
  labelField: "field", identity: ["field"],
  parent: { fact: "roundId", to: () => TERMS_ROUND as unknown as EntityContract, read: "whole" },
  facts: {
    roundId: fact.ref({ label: "round", column: dealTermChanges.dealTermId, to: "termsRound", describe: "The round's #id." }),
    position: fact.integer({ label: "place", column: dealTermChanges.position, unit: "count", min: 0, describe: "Its place in the round's list, from 0." }),
    field: fact.text({ label: "term", column: dealTermChanges.field, maxLength: WHOLE, describe: "The term's key." }),
    label: fact.text({ label: "term's name", column: dealTermChanges.label, maxLength: WHOLE, describe: "The term's label when it moved." }),
    from: fact.words({ label: "before", column: dealTermChanges.fromWords, maxLength: WHOLE, notFor: [], describe: "What the term said in the round before, as said." }),
    to: fact.words({ label: "after", column: dealTermChanges.toWords, maxLength: WHOLE, notFor: [], describe: "What the term says in this round, as said." }),
    removed: fact.boolean({ label: "dropped", column: dealTermChanges.removed, describe: "true when he said to drop the term in this round." }),
  },
  create: { required: ["roundId", "position", "field"] },
  update: { forbidden: { roundId: "a line stays on its round", position: "a line keeps its place" } },
  // TAKEN OFF, NEVER DELETED (rule 5; 2.10 B): its store marks it, and an undo of its add takes it off (kept).
  removable: { column: dealTermChanges.removedAt as never, why: "a rewrite of the round no longer has it, or its add was undone: kept, marked taken off" },
}) as unknown as EntityContract;

/** The fields of one term on the round: his words, then its figure's parts. Pure. */
export function termFields(key: TermKey): string[] {
  if (WORD_TERMS.indexOf(key) >= 0) return [key];
  return [key, `${key}Value`, `${key}Unit`, ...(BASIS_TERMS.indexOf(key) >= 0 ? [`${key}Basis`] : []), `${key}Plain`, ...(DAY_TERMS.indexOf(key) >= 0 ? [`${key}On`, `${key}OnPrecision`] : []),
    ...(COUNT_TERMS.indexOf(key) >= 0 ? [`${key}Count`] : [])];
}

/** Whether a name is one of the round's terms. Pure. */
export const isTermKey = (k: string): k is TermKey => (TERM_KEYS as readonly string[]).indexOf(k) >= 0;

/** A key Claude typed, said as words ("parkingRatio" is "parking ratio"): our own key's letters, never his sentence. Pure. */
export function keyWords(key: string): string {
  let out = "";
  for (const ch of String(key ?? "").trim()) {
    if (ch === "_" || ch === "-") { out += " "; continue; }
    out += ch !== ch.toLowerCase() && out && !out.endsWith(" ") ? ` ${ch.toLowerCase()}` : ch.toLowerCase();
  }
  return out.split(" ").filter(Boolean).join(" ");
}

/**
 * A TERM NOBODY HAS A FIELD FOR (G3.10; design 2.5): refused by name, never parked in words. The words Claude is handed
 * with the refusal, for him: what it is, that nothing was kept, and that it waits for a field of its own.
 */
export const noFieldFor = (keys: string | string[]): string => {
  const all = (Array.isArray(keys) ? keys : [keys]).filter((k) => String(k ?? "").trim());
  const said = all.map((k) => keyWords(k) || "that term");
  const list = said.length > 1 ? `${said.slice(0, -1).join(", ")} or ${said[said.length - 1]}` : said[0] ?? "that term";
  const one = all.length <= 1;
  // G3.12: such a term becomes a field he adds on the round, typed, in the same call (addFields), its value in custom.
  return `no field for ${list} yet (${all.map((k) => `"${k}"`).join(", ")}), so nothing of this call was recorded. Call again with ${one ? "it" : "each"} in addFields (typed: its type, and a figure's unit, a money figure's unit and bases) and ${one ? "its value" : "their values"} in custom, of that type; words only for a fact that is no figure, day, choice or yes/no. A value that cannot be typed is not kept: tell him so`;
};
const refuseUnknown = (iss: { code?: string; input?: unknown }) => (iss.code === "invalid_key" ? noFieldFor(String(iss.input ?? "")) : undefined);

/** A day, as a figure of unit "date" may be given (YYYY-MM-DD; kept as its YYYYMMDD number, termFigures.ts). */
const FIGURE_DAY = z.string().length(10).refine(isIsoDay, { message: "a day, YYYY-MM-DD" }).describe("A day, YYYY-MM-DD, with unit date.");

/**
 * THE TOOLS' TERMS, FROM THE CONTRACT (G3.10): his words by term, the term one of TERM_KEYS (no other key is taken: it is
 * refused by name, noFieldFor), the words the contract's own TERM_WORDS. The same object on every tool that records terms.
 */
export const TERMS_FORM = z.partialRecord(z.enum(TERM_KEYS), TERM_WORDS, { error: refuseUnknown })
  .describe("{\"<term>\":\"<his words VERBATIM>\"}: the term one of the round's fields; a term with no field is refused by name.");
/** One term's figure: the contract's own value, unit, basis and plain schemas. */
export const FIGURE_COUNT = z.number().int().min(1).describe(`How many of it his words give, when more than one: "two 5-year options" is value 5, unit years, count 2 (${COUNT_TERMS.join(", ")} only).`);
// A DAY TERM'S DAY OR PERIOD, TYPED (F3, BUILD-1030): {year, month, precision}; a day of the month only with precision day.
export const FIGURE_FORM = z.strictObject({ value: z.union([FIGURE_VALUE, PERIOD_INPUT.describe(`With unit date: the day or period he said. ${PERIOD_FORMS}`), FIGURE_DAY]), unit: FORM_UNIT, basis: FIGURE_BASIS.optional(), plain: FIGURE_PLAIN.optional(), count: FIGURE_COUNT.optional() });
/** The tools' figures, by term (a term that is a figure: FIGURE_TERMS). */
export const FIGURES_FORM = z.partialRecord(z.enum(FIGURE_TERMS as unknown as [string, ...string[]]), FIGURE_FORM, { error: refuseUnknown })
  .describe("{\"<term>\":{\"value\":<number, or YYYY-MM-DD with unit date>,\"unit\":\"<unit>\",\"basis\":\"<a rent's basis>\",\"plain\":<true unless his words say more than number, unit (a foot), basis (NNN), term name>,\"count\":<how many, the option period only>}} (\"$1.80 NNN\" {\"value\":1.8,\"unit\":\"usd_per_sf_month\",\"basis\":\"nnn\"}, \"five years\" {\"value\":5,\"unit\":\"years\"}, \"60 months\" {\"value\":60,\"unit\":\"months\"}, \"two 5-year options\" {\"value\":5,\"unit\":\"years\",\"count\":2}: the unit he said)");


/**
 * EACH TERM GIVEN, READ BACK FROM THE ROUND AS STORED (the owner's lifecycle rule 5, 10-20: "10-year term, 9 months free rent,
 * $200,000 TI, two 5-year options, 3% annual escalations: if one term fails, say so; never 'saved' because the header
 * exists"). `given`: the round's fields this call passed (his words, each figure's parts); `stored`: the same fields as the
 * database returned them for the round written (its row read again by its #id). A term is saved when every part given is the
 * part stored, compared as typed values (a number as a number, a mark as a mark, words whole); each other term is named with
 * the part that is not on file as given. A figure term given as words with no figure is named too: it is kept, as words only,
 * and nothing can count, compare or sum it. Pure.
 */
export type TermReadBack = {
  saved: Array<{ term: TermKey; said: string }>;
  notSaved: Array<{ term: TermKey; parts: string[] }>;
  wordsOnly: TermKey[];
};
export function termsReadBack(given: Record<string, unknown>, stored: Record<string, unknown>): TermReadBack {
  const out: TermReadBack = { saved: [], notSaved: [], wordsOnly: [] };
  const same = (a: unknown, b: unknown): boolean => {
    if (a == null || b == null) return a == null && b == null;
    if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
    if (typeof a === "boolean" || typeof b === "boolean") return a === b;
    return String(a).trim() === String(b).trim();
  };
  // A DAY TERM'S DAY AS GIVEN IS THE TYPED PERIOD THE MODEL PASSES (F3): compared as the day it is kept as, never as its object's text
  // (bug 11-02 b: "offer expires November 16, 2026", kept as 2026-11-16, was read back "NOT saved as given").
  const asKept = (f: string, v: unknown): unknown => (f.endsWith("On") && DAY_TERMS.indexOf(f.slice(0, -2) as TermKey) >= 0 && v != null ? asPeriod(v)?.day ?? v : v);
  for (const k of TERM_KEYS) {
    const fields = termFields(k).filter((f) => given[f] !== undefined);
    if (!fields.length) continue;
    const off = fields.filter((f) => !same(asKept(f, given[f]), stored[f]));
    if (off.length) { out.notSaved.push({ term: k, parts: off }); continue; }
    const value = stored[`${k}Value`], unit = stored[`${k}Unit`], on = stored[`${k}On`];
    if (WORD_TERMS.indexOf(k) < 0 && value == null && on == null) out.wordsOnly.push(k);
    const basis = stored[`${k}Basis`], count = stored[`${k}Count`];
    const said = typeof on === "string" ? (typeof stored[`${k}OnPrecision`] === "string" && stored[`${k}OnPrecision`] !== "day" ? periodSaid(on, String(stored[`${k}OnPrecision`])) : on)
      : value != null && unit != null ? sayFigure({ value: Number(value), unit: unit as never, ...(basis ? { basis: BASIS_WORDS[basis as LeaseBasis] ?? String(basis) } : {}), ...(typeof count === "number" ? { count } : {}) })
      : String(stored[k] ?? "");
    out.saved.push({ term: k, said });
  }
  return out;
}

/** The read-back said for him, figures first, in plain words; "" when nothing was given. Pure. */
export function readBackSaid(back: TermReadBack): string {
  const label = (k: TermKey) => TERM_LABELS[k];
  const lines: string[] = [];
  if (back.saved.length) lines.push(`On file now: ${back.saved.map((s) => `${label(s.term)} ${s.said}`).join("; ")}.`);
  if (back.notSaved.length) lines.push(`NOT saved as given: ${back.notSaved.map((n) => label(n.term)).join(", ")}. Say ${back.notSaved.length === 1 ? "it" : "them"} again to keep ${back.notSaved.length === 1 ? "it" : "them"}.`);
  if (back.wordsOnly.length) lines.push(`Kept as words only, with no figure: ${back.wordsOnly.map(label).join(", ")}.`);
  return lines.join(" ");
}
