/**
 * MATCH AND COMPARE, AS CAPABILITIES (m-1030 M4 and M5, the owner's order 10-30): "which spaces fit" and "put these side by side" each
 * go through the one path in code (match.ts), never through the model judging rows itself. Claude names the search, the uploads and
 * the listings by their #ids; code judges each need from typed columns and works out each cost (spaceCosts.ts). Match keeps its fits
 * group as the client's shortlist (the owner's FIX2 rule 1, 10-31); compare reads only.
 * Declared here; which turns offer them is the chat's own list (another lane's), not this file's.
 */
import { printedResult, printSaid } from "../../../records/renderRecords";
import { todayInZone } from "../../../entities/hisDay";
import { z } from "zod";
import { defineCapability, ref } from "../../../capabilities/define";
import { brokerageRun } from "./call";
import { addTurnCard } from "../../../_core/turnPayload";
import { forClaude } from "../../../whichOne";

/** The day in the business's own zone, for a card's download name. */
const dayOf = (tz: string) => todayInZone(tz);

const MATCH = defineCapability({
  name: "match",
  // It reads the spaces a report's reading writes: it waits for the reading of a report sent with this message (2.7, 1eg-f).
  afterReports: true,
  label: "Matching the spaces to the search",
  module: "realestate",
  catalog: "Use when the owner asks which spaces fit a client's search.",
  input: {
    searchId: ref("client_search"),
    inFiles: z.array(ref("upload")).min(1).optional(),
  },
  tier: "record",
  why: "Reads his listings and the search, and keeps the spaces that fit as the client's shortlist",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => {
    const { match, matchCardOf, matchCountsLine, matchOwnerLines } = await import("../match");
    const out = await match(biz.id, { searchId: input.searchId as number, inFiles: input.inFiles as number[] | undefined });
    if ("refused" in out) return out.refused;
    // EVERY LISTING JUDGED IS ON THE CARD UNDER THE REPLY (rule 9); the model is sent the groups and the not-fits as counts.
    addTurnCard(matchCardOf(out, dayOf(biz.timezone)) as never, `match:${out.searchId}`);
    // THE COUNTS, ONE CODE-BUILT LINE (R1 P1 9, N2): printed under the reply, and first in what Claude reads, so its words say the same.
    const counts = matchCountsLine(out);
    printSaid("match_counts", matchOwnerLines(out).join("\n"));
    return printedResult("match", [counts, ...out.lines].join("\n"), [out.searchId], "claude_only");
  }),
});

const COMPARE = defineCapability({
  name: "compare",
  answers: "strategy",
  label: "Comparing the spaces",
  module: "realestate",
  catalog: "Use when the owner wants spaces compared side by side, cost and fit.",
  input: {
    listingIds: z.array(ref("market_listing")).min(1),
    searchId: ref("client_search?"),
  },
  tier: "record",
  reads: "the spaces side by side",
  insideOnly: true,
  why: "Reads his listings and works out their costs; changes nothing",
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => {
    const { compare, compareCardOf } = await import("../match");
    const out = await compare(biz.id, { listingIds: input.listingIds as number[], searchId: input.searchId as number | undefined });
    if ("refused" in out) return out.refused;
    // EVERY SPACE COMPARED, PRICED, IS ON THE CARD UNDER THE REPLY (rule 9).
    if (out.costs.length) addTurnCard(compareCardOf(out, dayOf(biz.timezone)) as never, "compare");
    return printedResult("compare", out.lines.join("\n"), input.listingIds as number[], "claude_only");
  }),
});

/** The match group: which spaces fit, and the spaces side by side. */
export const MATCH_CAPABILITIES = [MATCH, COMPARE];
