/**
 * A SURVEY CHANGED IN PLACE, AS A NEW VERSION (the owner's BUILD-1031, W4: "fix <client>'s existing survey" made a second survey with none
 * of his asks, because fill_document's survey input is only {listings, searchId}). The model passes the survey by #id and what changes, typed
 * from his words: which place is preferred or backup, and the places when he changes them. Code makes the new version through the survey's
 * own path (surveyWork.ts execMakeSurvey) on the survey's own search, deal and printed client, and marks the earlier one replaced by it.
 * What code reads, never the model: each place's rent ("Rent not listed" when none is on file), the day of the report its availability is
 * from, whether a held showing of it is on file, and the search's open tasks as its follow-ups. Nothing is sent.
 */
import { z } from "zod";
import { defineCapability, type Capability } from "../../../capabilities/define";
import { brokerageRun } from "./call";

const EDIT_SURVEY = defineCapability({
  name: "edit_survey", label: "Updating the survey", module: "realestate",
  tier: "draft", why: "A new version of his survey for him to read first; the earlier one is kept, marked replaced; nothing is sent",
  catalog: "Use when the owner wants a survey already made changed (labels, places, its follow-ups or dates brought up to date).",
  input: {
    surveyId: z.number().int().positive(),
    roles: z.array(z.object({
      listingId: z.number().int().positive(),
      role: z.enum(["preferred", "backup", "none"]),
    })).optional(),
    listings: z.array(z.number().int().positive()).optional(),
  },
  slowFor: () => ({}),
  run: async (ctx, input) => brokerageRun(ctx, input, async (biz) => {
    const { surveyStanding, currentSurveyOf, execMakeSurvey } = await import("../surveyWork");
    // The version changed is the current one of the survey the #id names, by code (Rule 6), and the answer names it.
    const current = await currentSurveyOf(biz.id, input.surveyId);
    if (!current) return "That survey is not among his surveys, so nothing was changed.";
    const was = await surveyStanding(biz.id, current.id);
    if (!was) return "That survey is not among his current surveys, so nothing was changed.";
    // The survey's places through the place row's own store (2.10 B, documents), in their order.
    const { deliverableSurveyRows } = await import("../../../../drizzle/schema");
    const { isNull } = await import("drizzle-orm");
    const { DOCUMENT_SURVEY_ROW } = await import("../entities/documentParts");
    const rows = (await (await import("../../../entities/store")).rowsOf<{ position: number; listingId: number | null; shortlistRole: string | null }>(DOCUMENT_SURVEY_ROW, biz.id, { deliverableId: [was.id] },
      { where: [isNull(deliverableSurveyRows.removedAt)] })).sort((a, b) => a.position - b.position).map((r) => ({ listingId: r.listingId, role: r.shortlistRole }));
    const listings = input.listings?.length ? input.listings : rows.map((r) => Number(r.listingId)).filter((n) => n > 0);
    if (!listings.length) return "That survey's places are not his listings on file, so a new version cannot be made from them. Make a new survey with fill_document.";
    // Its marks as they stand, then his changes over them; none takes one off.
    const roles = new Map<number, string>(rows.filter((r) => r.listingId != null && r.role).map((r) => [Number(r.listingId), String(r.role)] as const));
    for (const r of input.roles ?? []) { if (r.role === "none") roles.delete(r.listingId); else roles.set(r.listingId, r.role); }
    const made = await execMakeSurvey(biz, {
      listings: listings.map(String),
      ...(was.searchId != null ? { searchId: was.searchId } : {}),
      ...(was.dealId != null ? { dealId: was.dealId } : {}),
      ...(was.clientName ? { printedName: was.clientName } : {}),
      roles: Array.from(roles.entries()).map(([listingId, role]) => ({ listingId, role })),
      replaces: was.id,
    }, ctx.said);
    const from = current.id !== Number(input.surveyId) ? ` (#${Number(input.surveyId)} is an earlier version)` : "";
    return `From version ${current.version} of the survey, #${current.id}, its current one${from}.\n${made}`;
  }),
});

export const EDIT_SURVEY_CAPABILITIES: Capability[] = [EDIT_SURVEY];
