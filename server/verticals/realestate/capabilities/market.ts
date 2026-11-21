/**
 * THE BROKERAGE'S MARKET WORK, AS CAPABILITIES (step 4, 10-19): the tour, the listing brokers asked (held) and where those
 * checks stand, the market snapshot from his exports, and a seller's memorandum read and compared. Ranking listings against a
 * client and auditing a survey are Claude's, from query_records rows (step 6, the owner's order 10-21). Each calls the work it
 * always did (tourWork.ts, brokerCheck.ts, marketSnapshot.ts, buyWork.ts), inside the trade's rules (call.ts).
 *
 * Every record is named by its #id (ref): a client's search, a market listing, an upload, a deal, a survey. A word for a
 * client, a file or a memorandum only narrowed the lists shown before, so it is not taken (a survey keeps its printed name: the
 * name of someone with no search on file, printed on the survey). Old names kept: each is the plainest name of its job.
 * Split: check_listings' status branch is broker_check_status (a read; check_listings drafts the messages).
 */
import { z } from "zod";
import { defineCapability, factOf as tieFact, ref } from "../../../capabilities/define";
import { flag } from "../../../argFlag";
import { MARKET_LISTING } from "../entities/marketListing";
import { CHECK_AFTER, CHECK_HOW } from "../brokerCheckChoices";
import { OM_FIGURES } from "../omRead";
import { OM_CLAIM_FIGURES } from "../entities/documentParts";
import { brokerageRun } from "./call";

const SEARCH = (say: string) => ref("client_search?", say);
const LISTINGS = (say: string) => z.array(ref("market_listing")).optional().describe(say);
const COUNT = z.union([z.number(), z.string()]).optional();

/** One figure as the memorandum prints it: the number, and the words exactly as printed. */
const OM_FIGURE = z.object({ value: z.union([z.number(), z.string()]), as: z.string().optional() });
/** What a memorandum prints, as Claude read it: its title, what it markets it for, and each figure it states. */
export const OM_CLAIMS = z.object({
  title: z.string().optional().describe("the property's name as printed"),
  offeredFor: z.enum(["lease", "sale"]).optional().describe("what it markets it for"),
  ...Object.fromEntries(OM_FIGURES.map((k) => [k, OM_FIGURE.optional()])),
}).describe(`{"title":"<the property's name as printed>","offeredFor":"lease|sale","<figure>":{"value":<the number>,"as":"<the words exactly as printed>"}}; the figures: ${Object.entries(OM_CLAIM_FIGURES).map(([k, f]) => `${k} (${f.what}, ${f.unit === "usd" ? "dollars" : f.unit === "percent" ? "percent" : "SF"})`).join(", ")}`);

const PLAN_TOUR = defineCapability({
  name: "plan_tour",
  label: "Planning the tour",
  module: "realestate",
  catalog: "Use when the owner wants a tour of a client's properties planned.",
  input: {
    searchId: SEARCH("The client's search the tour is for"),
    when: z.string().optional(),
    times: z.array(z.string()).optional(),
    listings: LISTINGS("The listings to tour by their #ids, in order: from the survey or ranking (listing N)."),
    propertyIds: z.array(ref("property")).optional(),
    minutesPerStop: COUNT,
    keepOrder: flag.optional(),
  },
  tier: "record",
  why: "A plan and calls on his own list; nothing is sent to anyone",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../tourWork")).execPlanTour(biz, input, ctx.said)),
});

const CHECK_LISTINGS = defineCapability({
  name: "check_listings",
  label: "Asking the listing brokers",
  module: "realestate",
  catalog: "Use when the owner wants the listing brokers asked what is still available.",
  input: {
    searchId: SEARCH("The client's search whose shortlist is checked; without it nothing is drafted and the searches are listed"),
    listings: LISTINGS("The listings to ask about, by their #ids; without them nothing is drafted."),
    ask: z.array(z.string()).optional(),
  },
  tier: "outbound",
  why: "Drafts a message to each listing broker and HOLDS them. approve_send is what sends",
  approval: "prepares",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../brokerCheck")).execCheckListings(biz, input, ctx.said)),
});

const BROKER_CHECK_STATUS = defineCapability({
  name: "broker_check_status",
  label: "Reading where the broker checks stand",
  module: "realestate",
  catalog: "Use when the owner asks where the listing brokers' answers stand for a client.",
  input: {
    searchId: SEARCH("The client's search whose checks are read; without it the searches are listed"),
    listings: LISTINGS("Only these listings, by their #ids."),
  },
  tier: "record",
  reads: "the broker checks",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../brokerCheck")).execCheckListings(biz, { ...input, status: true }, ctx.said)),
});

/** The snapshot's own form (listingForms.ts SNAPSHOT_FORM): the listing contract's filters, the uploads it covers by #id, the scope. */
const MAKE_MARKET_SNAPSHOT = defineCapability({
  name: "make_market_snapshot",
  answers: "strategy",
  label: "Making the market snapshot",
  module: "realestate",
  catalog: "Use when the owner wants a one-page market snapshot from his exports.",
  input: {
    ...MARKET_LISTING.searchShape,
    // Its building filter tied to the listing's own fact (item 2.11): its description generated from that fact's describe.
    propertyId: tieFact("market_listing", "propertyId", MARKET_LISTING.searchShape.propertyId),
    inFiles: z.array(ref("upload")).min(1).optional(),
    inEveryFile: z.array(ref("upload")).min(1).optional(),
    scope: z.string().optional(),
  },
  tier: "draft",
  why: "A page from his own exports, private until he publishes it",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../marketSnapshot")).execMakeMarketSnapshot(biz, input)),
});

const READ_OM = defineCapability({
  name: "read_om",
  label: "Reading the memorandum",
  module: "realestate",
  catalog: "Use when the owner wants a seller's offering memorandum critiqued.",
  input: {
    memorandumId: ref("upload?"),
    claims: OM_CLAIMS.optional(),
  },
  tier: "record",
  why: "A critique of a memorandum the owner uploaded. Nobody sees it but them",
  slow: { again: true },
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../buyWork")).execReadOm(biz, input, ctx.said)),
});

const COMPARE_BUILDINGS = defineCapability({
  name: "compare_buildings",
  answers: "strategy",
  label: "Comparing the two buildings",
  module: "realestate",
  catalog: "Use when the owner wants two offering memoranda compared.",
  input: {
    memorandumIds: z.array(ref("upload")).optional(),
    claims: z.array(OM_CLAIMS).optional(),
  },
  tier: "record",
  why: "Two uploaded memoranda side by side. Arithmetic, nothing sent",
  slow: { again: true },
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../buyWork")).execCompareBuildings(biz, input, ctx.said)),
});

/** The market group, in catalog order. */
export const MARKET_CAPABILITIES = [PLAN_TOUR, CHECK_LISTINGS, BROKER_CHECK_STATUS, MAKE_MARKET_SNAPSHOT, READ_OM, COMPARE_BUILDINGS];
