/**
 * THE HORIZONTAL CAPABILITIES: real work every business has, whatever its trade (the new system's Part 9). Each is declared
 * once with defineCapability; a trade that keeps more of what one prints adds its inputs on its own module (`widens`) and
 * does its part through its module's own hook, so nothing here names a trade.
 */
import { z } from "zod";
import { defineCapability, type Capability } from "./define";
import { CAMPAIGN_CAPABILITIES } from "./horizontal/campaigns";
import { GROWTH_CAPABILITIES } from "./horizontal/growth";
import { WEB_CAPABILITIES } from "./horizontal/web";
import { FILE_CAPABILITIES } from "./horizontal/files";
import { ANSWER_CAPABILITIES } from "./horizontal/answers";
import { DRAFT_CAPABILITIES } from "./horizontal/drafts";
import { KNOWLEDGE_CAPABILITIES } from "./horizontal/knowledge";
import { RECORD_TOOL_CAPABILITIES } from "./horizontal/recordTools";

/**
 * MAKE A FLYER (moved from the shared switch's make_flyer, its form in horizontalForms.ts and its catalog line, 10-18).
 * A trade that keeps the facts a flyer prints makes it from them (its module's makeFlyer hook); anyone else's, or a trade's
 * flyer with nothing on file that he could mean (Bug 371), is designed from the business and his words in the Design Studio.
 */
const MAKE_FLYER = defineCapability({
  name: "make_flyer",
  label: "Making the flyer",
  module: "horizontal",
  crew: "maya",
  catalog: "Use when the owner wants a flyer.",
  input: {
    about: z.string().optional(),
  },
  tier: "draft",
  why: "A flyer made and filed on the deal to read; nothing leaves",
  run: async (ctx, input) => {
    const { makeFlyerFor } = await import("../verticalModule");
    // The trade's own flyer, from its records, with every input the trade added (widens); null: nothing of them to print.
    const made = await makeFlyerFor(ctx.biz, input as never, ctx.said);
    if (made != null) return made;
    const { execCreateDesign } = await import("../routers");
    // rule4-ok: the signed-in login id from the request context
    return execCreateDesign(ctx.biz as never, ctx.userId ?? 0, { assetType: "flyer", topic: String(input.about ?? ctx.said ?? "").trim() || "our business" }, ctx.brief ?? "");
  },
});

/** Every horizontal capability, in catalog order. */
export const HORIZONTAL_CAPABILITIES: Capability[] = [MAKE_FLYER, ...CAMPAIGN_CAPABILITIES, ...GROWTH_CAPABILITIES, ...WEB_CAPABILITIES, ...FILE_CAPABILITIES, ...ANSWER_CAPABILITIES, ...DRAFT_CAPABILITIES, ...KNOWLEDGE_CAPABILITIES, ...RECORD_TOOL_CAPABILITIES];
