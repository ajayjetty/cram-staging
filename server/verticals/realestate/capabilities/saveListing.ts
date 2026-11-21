/**
 * A LISTING HE STATES IN CHAT, SAVED WITH EVERY PART TYPED (plan 11-02 S3, the testing lane's ORDER.md section 1, desk-approved): its
 * building by #id, its suite, the kinds of space, each size by what it measures, each rent with its unit and basis, and when it is
 * free with how exact. Every field is required and none is nullable: a part he did not say is an item left out of its list, never
 * a null and never a made-up value (rule 3). Code reads the typed items and writes each to its own column (rule 14) through the one
 * write path of his listings (marketOps.ts saveStatedListing); change_record's listing ops point here.
 */
import { z } from "zod";
import { defineCapability, ref } from "../../../capabilities/define";
import { brokerageRun } from "./call";
import { factSlot, type SlotContract } from "../../../entities/factSlot";
import { USE_KINDS, READ_BASES } from "../entities/vocabularies";
import { RENT_UNITS, type RentUnit } from "../uploadV2/handback";
import { STRICT_PERIOD, periodOfInput, periodOfStrict, type StrictPeriod } from "../../../entities/datePrecision";
import { LISTING_VALUE_FACTS, MARKET_LISTING, SAID_SOURCES } from "../entities/marketListing";

/**
 * EVERY OTHER FACT OF A LISTING HE CAN STATE (the field sweep, 11-02: change_record's listing update took every fact of the listing's
 * contract, LISTING_VALUE_FACTS; 0 of them are dropped): the ones S3's own parts do not hold, each a list of none or one of the fact's own
 * type, from the contract (a day as the strict period). The building's address, town and ZIP are the building's; the suite, kinds, sizes,
 * rent, basis and availability day are S3's own parts.
 */
const S3_OWN = new Set(["address", "town", "zip", "space", "spaceUseKinds", "sfMin", "sfMax", "divisible", "rentMonthMin", "rentMonthMax", "leaseBasis", "availableBy"]);
export const LISTING_FACT_NAMES = LISTING_VALUE_FACTS.filter((k) => !S3_OWN.has(k));
type ListingFact = { kind: string; label: string; describe?: string; schema: z.ZodTypeAny };
const listingFact = (k: string) => (MARKET_LISTING.facts as unknown as Record<string, ListingFact>)[k];
// Each generated from its contract fact (entries: factSlot), its description from the fact's describe (router/describe.ts).
const FACTS = z.object(Object.fromEntries(LISTING_FACT_NAMES.map((k) => [k, factSlot(MARKET_LISTING as SlotContract, k, "upToOne", STRICT_PERIOD)])));

/** The listing's own identity: its building's address, town and ZIP, and its suite. Never a fact he saved. */
const IDENTITY = new Set(["address", "town", "zip", "space"]);
/**
 * WHAT THE SAVE DID, FROM THE ROWS WRITTEN (the desk 11-02: "0 rows written is said as nothing saved, with why"): made; saved, each fact
 * it changed by its label; or nothing saved, and why (no fact given beyond the building and suite, or each one already on file). Pure.
 */
export function listingSaid(out: { id: number; label: string; made: boolean; changed: string[] }, given: string[]): string {
  const at = `listing #${out.id} (${out.label})`;
  if (out.made) return `Made ${at}.`;
  const changed = out.changed.filter((k) => !IDENTITY.has(k));
  if (changed.length) return `Saved on ${at}: ${changed.map((k) => listingFact(k)?.label ?? k).join(", ")}.`;
  const facts = given.filter((k) => !IDENTITY.has(k));
  return facts.length ? `Nothing was saved on ${at}: each value given (${facts.map((k) => listingFact(k)?.label ?? k).join(", ")}) is what is on file already.`
    : `Nothing was saved on ${at}: no fact of it was given beyond its building and suite.`;
}

/** What a size he states measures: the space, the largest contiguous part of it, or the smallest it can be divided to. */
const MEASURES = ["size", "largest_contiguous", "divisible_to"] as const;

const SAVE_LISTING = defineCapability({
  name: "save_listing",
  // It reads the spaces a report's reading writes: it waits for the reading of a report sent with this message (2.7, 1eg-f).
  afterReports: true,
  label: "Saving the listing",
  module: "realestate",
  catalog: "Use when the owner states a listing on the market or a fact of one, to make it or change it.",
  input: {
    listingIds: z.array(ref("market_listing")).max(1),
    buildingIds: z.array(ref("property")).max(1),
    suite: z.array(z.string().trim().min(1).max(60)).max(1),
    kinds: z.array(z.enum(USE_KINDS)),
    sizes: z.array(z.object({
      measure: z.enum(MEASURES),
      figure: z.number().positive(),
    })),
    rent: z.array(z.object({
      figure: z.number().positive(),
      unit: z.enum(RENT_UNITS),
      basis: z.array(z.enum(READ_BASES)).max(1),
    })).max(2),
    available: z.array(STRICT_PERIOD).max(1),
    availableNow: z.boolean(),
    source: z.array(z.enum(SAID_SOURCES)).max(1),
    relayedBy: z.array(ref("contact")).max(1),
    facts: FACTS,
  },
  tier: "record",
  why: "Makes or changes one of his listings from what he states",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => {
    const { PROPERTY_STORE } = await import("../entities");
    const { saveStatedListing } = await import("../entities/marketOps");
    const { rentToSfMonth } = await import("../uploadV2/normalize");
    const { daySaidOf } = await import("../../../entities/hisDay");
    const { changeKeyFor, RefusedWrite } = await import("../../../entities/store");
    // THE SPACE: a listing on file by its #id (its own building, address and suite, read from its record: nothing restated, nothing
    // guessed), or a building on file and the suite he names (the desk 11-02).
    const listingId = (input.listingIds as number[])[0], buildingId = (input.buildingIds as number[])[0];
    if ((listingId == null) === (buildingId == null)) return "Nothing was saved: name the listing by its #id, or its building by #id, one of the two.";
    let place: { address: unknown; town: unknown; zip: unknown; space: unknown; propertyId: number | null; key?: string };
    if (listingId != null) {
      const { MARKET_LISTING_STORE } = await import("../entities");
      const l = await MARKET_LISTING_STORE.get(biz.id, listingId);
      if (!l) return `There is no listing #${listingId} on file. Nothing was saved.`;
      const f = l.facts as Record<string, unknown>;
      const said = (input.suite as string[])[0];
      if (said && f.space != null && String(f.space) !== said) return `Listing #${listingId} is suite ${String(f.space)}, not ${said}. Nothing was saved: name the listing that is suite ${said}.`;
      place = { address: f.address, town: f.town, zip: f.zip, space: f.space ?? said, propertyId: typeof f.propertyId === "number" ? f.propertyId : null, key: typeof f.propertyKey === "string" ? f.propertyKey : undefined };
    } else {
      const building = await PROPERTY_STORE.get(biz.id, buildingId!);
      if (!building) return `There is no building #${buildingId} on file. Nothing was saved.`;
      place = { address: building.facts.address, town: building.facts.city, zip: building.facts.postalCode, space: (input.suite as string[])[0], propertyId: buildingId! };
    }
    const sizes = input.sizes as Array<{ measure: (typeof MEASURES)[number]; figure: number }>;
    const rents = input.rent as Array<{ figure: number; unit: RentUnit; basis: Array<(typeof READ_BASES)[number]> }>;
    const given = (input.available as StrictPeriod[])[0];
    const at = given ? periodOfStrict(given) : undefined;
    // Each size by what it measures: the space's (one figure is both ends of its range), the largest contiguous, the smallest divided to.
    const of = (m: (typeof MEASURES)[number]) => sizes.filter((s) => s.measure === m).map((s) => Math.round(s.figure)).sort((a, b) => a - b);
    const size = of("size"), contig = of("largest_contiguous"), divTo = of("divisible_to");
    const sfMax = size.length ? size[size.length - 1] : null;
    const sfMin = divTo.length ? divTo[0] : size.length ? size[0] : null;
    // The rent as quoted, and per SF a month where its unit and the size let it be worked out.
    const units = Array.from(new Set(rents.map((r) => r.unit)));
    if (units.length > 1) return `The two rents are in different units (${units.join(" and ")}). Nothing was saved: say the range in one unit.`;
    const lo = rents.length ? rents.reduce((a, b) => (b.figure < a.figure ? b : a)) : null;
    const hi = rents.length ? rents.reduce((a, b) => (b.figure > a.figure ? b : a)) : null;
    const basis = rents.flatMap((r) => r.basis)[0] ?? null;
    if (at && input.availableNow) return "It was said both as free now and free from a later day. Nothing was saved: say which.";
    let free: { day: string; precision: string; words?: string } | null = null;
    // Available now is today in his time zone; with none on file the words are kept and the day stays empty, named once (hisDay.ts).
    if (input.availableNow) { const day = await daySaidOf(biz.id); free = day ? { day, precision: "day", words: "Available now" } : { day: "", precision: "day", words: "Available now" }; }
    else if (at) {
      const p = periodOfInput(at);
      if ("wrong" in p) return `That day is not one: ${p.wrong}. Nothing was saved.`;
      free = { day: p.day, precision: p.precision };
    }
    const stated: Record<string, unknown> = Object.fromEntries(Object.entries({
      address: place.address, town: place.town, zip: place.zip,
      space: place.space,
      spaceUseKinds: (input.kinds as string[]).length ? input.kinds : null,
      sfMin, sfMax,
      maxContigSf: contig.length ? contig[contig.length - 1] : null, maxContigSfOf: contig.length ? "suite" : null,
      divisible: divTo.length ? true : null,
      rentMin: lo?.figure ?? null, rentMax: hi?.figure ?? null, rentQuoteUnit: lo?.unit ?? null,
      rentUnit: lo?.unit === "usd_per_sf_per_month" ? "month" : lo?.unit === "usd_per_sf_per_year" ? "year" : null,
      rentMonthMin: lo ? rentToSfMonth(lo.figure, lo.unit, sfMin ?? sfMax) : null, rentMonthMax: hi ? rentToSfMonth(hi.figure, hi.unit, sfMax ?? sfMin) : null,
      leaseBasis: basis, leaseStructure: basis,
      // The period as he said it (the store keeps its first day and its precision); today, a day, for available now.
      availableBy: input.availableNow ? free!.day || null : at ?? null, availability: free?.words ?? null,
    }).filter(([, v]) => v != null && v !== ""));
    // Each other fact he stated, as its own column (a day as its period, kept with its precision).
    for (const [k, v] of Object.entries(input.facts as Record<string, unknown[]>)) {
      if (!v.length) continue;
      stated[k] = listingFact(k).kind === "date" ? periodOfStrict(v[0] as StrictPeriod) : v[0];
    }
    try {
      const out = await saveStatedListing(biz.id, stated, {
        said: ctx.said, changeKey: changeKeyFor(null),
        saidSource: (input.source as Array<(typeof SAID_SOURCES)[number]>)[0] ?? null, saidVia: (input.relayedBy as number[])[0] ?? null,
        propertyId: place.propertyId, ...(listingId != null ? { listingId, ...(place.key ? { key: place.key } : {}) } : {}),
      });
      return listingSaid(out, Object.keys(stated));
    } catch (e) {
      if (e instanceof RefusedWrite) return e.message;
      throw e;
    }
  }),
});

/** Saving a listing he states. */
export const SAVE_LISTING_CAPABILITIES = [SAVE_LISTING];
