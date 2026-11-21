/**
 * THE BROKERAGE'S NEGOTIATION WORK, AS CAPABILITIES (step 4, 10-19): two rounds of one deal side by side, the offers on one
 * listing side by side (and, on his words, a message to each company, held), the listing's activity report for its owner,
 * the listing's marketing package, which deals are at risk or to chase first, the other side's redline read (and recorded as
 * their round on his word), and a letter of intent already drafted, opened. Each calls the work it always did (bookWork.ts,
 * listingOffers.ts, listingReport.ts, listingPackage.ts, judgement.ts, redlineWork.ts, loiWork.ts), inside the trade's rules
 * (call.ts).
 *
 * Every deal, upload and document is named by its #id (ref); a word for a deal only narrowed the deals listed before, so it is
 * not taken. Every old name kept: each is the plainest name of its job.
 */
import { z } from "zod";
import { factSlot } from "../../../entities/factSlot";
import { defineControls } from "../../../entities/controls";
import { choice, defineCapability, ref } from "../../../capabilities/define";
import { TERM_KEYS, noFieldFor } from "../entities/termsRound";
import { brokerageRun } from "./call";

/** compare_offers' own controls, from the registry's tool controls (entities/controls.ts). */
const COMPARE_OFFERS_CONTROLS = defineControls("compare_offers", {
  ask: { label: "what to ask", type: "choice", choices: ["best_and_final"], spellings: true, describe: "What is asked of every bidder: best_and_final." },
  by: { label: "by", type: "text", describe: "When the answers are due, as he said it." },
  deadline: { label: "deadline", type: "text", describe: "The deadline's day, YYYY-MM-DD, when he gave one." },
  say: { label: "his words", type: "words", describe: "Anything he asked to say to the bidders, in his words." },
});

const COMPARE_OFFERS = defineCapability({
  name: "compare_offers",
  answers: "strategy",
  label: "Comparing the offers",
  module: "realestate",
  catalog: "Use when the owner wants the offers on one listing compared, or each company on it written to.",
  input: {
    dealId: ref("deal?"),
    ask: factSlot(COMPARE_OFFERS_CONTROLS, "ask", "one", undefined, { untold: true }),
    by: factSlot(COMPARE_OFFERS_CONTROLS, "by", "optional", undefined, { untold: true }),
    deadline: factSlot(COMPARE_OFFERS_CONTROLS, "deadline", "optional", undefined, { untold: true }),
    say: factSlot(COMPARE_OFFERS_CONTROLS, "say", "optional", undefined, { untold: true }),
  },
  tier: "outbound",
  why: "Reads the offers on one listing; with his words, drafts a message to each company and HOLDS them. approve_send is what sends",
  approval: "prepares",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../listingOffers")).execCompareOffers(biz, input, ctx.said)),
});

const LISTING_REPORT = defineCapability({
  name: "listing_report",
  label: "Writing the listing report",
  module: "realestate",
  catalog: "Use when the owner wants a listing's activity report for the landlord or seller.",
  input: {
    dealId: ref("deal?"),
    since: z.string().optional(),
    days: z.union([z.number(), z.string()]).optional(),
    note: z.string().optional(),
  },
  tier: "draft",
  why: "A page from his own records of one listing, private until he publishes it",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../listingReport")).execListingReport(biz, input, ctx.said)),
});

const READ_REDLINE = defineCapability({
  name: "read_redline",
  label: "Reading the changes they made",
  module: "realestate",
  catalog: "Use when the owner wants a redlined letter or lease read.",
  input: {
    dealId: ref("deal?"),
    fileId: ref("upload?"),
    from: choice(["them", "us"]),
    terms: z.array(z.object({
      field: z.enum(TERM_KEYS, { error: (iss) => noFieldFor(String(iss.input ?? "")) }),
      value: z.union([z.string(), z.number()]).transform(String),
      change: z.union([z.string(), z.number()]).optional(),
    })).optional(),
  },
  tier: "record",
  why: "Reads the tracked changes in his upload; a round recorded from them is versioned like any other, nothing sent",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../redlineWork")).execReadRedline(biz, input, ctx.said)),
});

/** The negotiation group, in catalog order. */
export const NEGOTIATION_CAPABILITIES = [COMPARE_OFFERS, LISTING_REPORT, READ_REDLINE];
