/**
 * THE BROKERAGE'S CAPABILITIES (step 4, 10-18): its real work, each declared once (server/capabilities/define.ts), handed
 * to shared code on the module object (index.ts `capabilities`) and nowhere else. A group moved onto the definition is one
 * file here and one line below.
 */
import { z } from "zod";
import type { Capability } from "../../../capabilities/define";
import { ref } from "../../../capabilities/define";
import type { Widening } from "../../../capabilities/registry";
import { DOCUMENT_CAPABILITIES } from "./documents";
import { MARKET_CAPABILITIES } from "./market";
import { NEGOTIATION_CAPABILITIES } from "./negotiation";
import { PROPERTY_MANAGEMENT_CAPABILITIES } from "./propertyManagement";
import { CALCULATE_CAPABILITIES } from "./calculate";
import { FILL_DOCUMENT_CAPABILITIES } from "./fillDocument";
import { EMAIL_LETTER_CAPABILITIES } from "./emailLetter";
import { FILL_LETTER_CAPABILITIES } from "./fillLetter";
import { SURVEY_FOR_SEARCH_CAPABILITIES } from "./surveyForSearch";
import { MATCH_CAPABILITIES } from "./match";
import { CLIENT_WORK_CAPABILITIES } from "./clientWork";
import { DEAL_SCORE_CAPABILITIES } from "./dealScore";
import { FIND_DOCUMENT_CAPABILITIES } from "./findDocument";
import { EDIT_SURVEY_CAPABILITIES } from "./editSurvey";
import { ROUND_TOOL_CAPABILITIES } from "./roundTools";
import { SAVE_LISTING_CAPABILITIES } from "./saveListing";
import { SEARCH_TOOL_CAPABILITIES } from "./searchTools";

export const REAL_ESTATE_CAPABILITIES: Capability[] = [...DEAL_SCORE_CAPABILITIES, ...DOCUMENT_CAPABILITIES, ...MARKET_CAPABILITIES, ...NEGOTIATION_CAPABILITIES, ...PROPERTY_MANAGEMENT_CAPABILITIES, ...CALCULATE_CAPABILITIES, ...FILL_DOCUMENT_CAPABILITIES, ...EMAIL_LETTER_CAPABILITIES, ...FILL_LETTER_CAPABILITIES, ...SURVEY_FOR_SEARCH_CAPABILITIES, ...MATCH_CAPABILITIES, ...CLIENT_WORK_CAPABILITIES, ...FIND_DOCUMENT_CAPABILITIES, ...EDIT_SURVEY_CAPABILITIES, ...ROUND_TOOL_CAPABILITIES, ...SAVE_LISTING_CAPABILITIES, ...SEARCH_TOOL_CAPABILITIES];

/**
 * A BROKERAGE'S FLYER PRINTS ITS DEAL (make_flyer is every business's; the module's makeFlyer hook makes it from the deal, or
 * from a file's facts as Claude read them). The inputs only a brokerage's flyer has, kept from the old form.
 */
export const REAL_ESTATE_WIDENS: Widening[] = [{
  capability: "make_flyer",
  input: {
    note: z.string().optional(),
    dealId: ref("deal?"),
    mediaIds: z.array(ref("media")).optional(),
    facts: z.object({
      fileId: ref("upload?"),
      name: z.string().optional(),
      propertyName: z.string().optional(),
      address: z.string().optional(),
      purpose: z.string().optional(),
      price: z.string().optional(),
      size: z.string().optional(),
      type: z.string().optional(),
      features: z.array(z.string()).optional(),
    }).optional(),
    look: z.string().optional(),
    leaveOff: z.array(z.string()).optional(),
  },
}, {
  // pass 2, N9: the email to a listing's broker for deal #399 was kept with no deal (task #691).
  capability: "email_person",
  input: { dealId: ref("deal").optional() },
}];
