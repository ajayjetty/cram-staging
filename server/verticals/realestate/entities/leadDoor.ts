/**
 * THE LEAD'S DOOR (the lead tool rebuilt on the descriptions, 10-18): opened, recorded on and given its agreement by its own
 * ops (leadOps.ts), each through the lead's stores with its task; its lists are its views (leadViews.ts). Nothing here
 * routes to a hand-built tool.
 */
import type { DoorOverlay } from "../../../records/doors";
import { turnActedOnDeal } from "../lastList";
import { LEAD } from "./lead";
import { LEAD_OPS } from "./leadOps";
import { LEAD_VIEWS } from "./leadViews";

export const LEAD_DOOR: DoorOverlay = {
  entities: [LEAD.name],
  synonyms: ["referral", "prospect client", "new business", "pipeline lead"],
  display: ["client", "company"],
  withhold: { update: "a lead is changed by op record (its step, notes, next step, source) and op agreement, which keep its lists and its place on his list" },
  ops: LEAD_OPS,
  views: LEAD_VIEWS,
  // A change to a lead is the turn's work on its deal (lastList.ts turnActedOnDeal), as the old lead tool's writes were.
  worked: (businessId, row, how) => turnActedOnDeal(businessId, Number(row.fields.dealId), how === "changed"),
  // A lead opened or recorded on opens its deal on the right, with its fields and its papers (the owner, 10-21).
  opens: (row) => { const id = Number(row.fields.dealId); return Number.isInteger(id) && id > 0 ? { deal: id } : null; },
};
