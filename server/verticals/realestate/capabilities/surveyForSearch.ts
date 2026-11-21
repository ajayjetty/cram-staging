/**
 * A SURVEY, ITS OWN STRICT TOOL (the owner's plan 11-02, step 7; ORDER S8 as the desk ruled it 11-02, hard rule 1: nothing he asks for
 * is cut): the client's search (a list of 0 or 1), the places he named (a list, in his order) and the name it prints, all required.
 * The places he names are the survey, in his order; one match() calls not a fit is kept and labeled with match()'s verdict, never dropped.
 * With none named, the places are match()'s fits in its order, which needs a search; with neither, it asks which client or which places
 * in the same turn and writes nothing (surveyWork.ts execSurvey). A survey standing on the search becomes the new one's earlier version.
 * A change to a survey made (a preferred or backup mark) is edit_survey's.
 */
import { z } from "zod";
import { defineCapability, type Capability } from "../../../capabilities/define";
import { brokerageRun } from "./call";

export const SURVEY_FOR_SEARCH = "survey_for_search";

const SURVEY_FOR_SEARCH_CAPABILITY = defineCapability({
  name: SURVEY_FOR_SEARCH,
  label: "Making the survey",
  module: "realestate",
  catalog: "Use when the owner wants an availability survey made for a client.",
  input: {
    searchIds: z.array(z.number().int()),
    placeIds: z.array(z.number().int()),
    printedName: z.string(),
    dealIds: z.array(z.number().int()),
  },
  tier: "draft",
  why: "A survey made from his records for him to read first; nothing is sent",
  slow: {},
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => (await import("../surveyWork")).execSurvey(biz, { searchIds: input.searchIds, placeIds: input.placeIds, printedName: String(input.printedName), dealIds: input.dealIds }, ctx.said)),
});

export const SURVEY_FOR_SEARCH_CAPABILITIES: Capability[] = [SURVEY_FOR_SEARCH_CAPABILITY];
