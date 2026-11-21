/**
 * WHAT A DEAL'S CLIENT NEEDS, KEPT TYPED ON THE DEAL, THE ONE WRITER (Flow 11, the owner's run 10-23: Halcyon's "need the space by
 * December 1" and "a 3% cap on annual increases" went onto its client search only, so deals.clientNeedsBy and the cap stayed empty and the
 * Dec 1 against the space's Jan 2027 was never said). Every path that saves a client's needs calls this one function with the typed
 * values Claude passed: the client search's ops (open, add; searchOps.ts), the client talk's record op (clientTalkOps.ts) and
 * the deal's own update (dealOps.ts correct, which writes the columns itself and asks only for the lines).
 *  - The day the client needs the space by is deals.clientNeedsBy (0141); the most they take on a yearly increase is
 *    deals.clientIncreaseCapValue and Unit (0142). Written through the deal's own store, in the call's change set (one undo).
 *  - Then the risk check is run in SQL and its lines are handed back for the same turn's result: the day against the day the deal's
 *    space is available (dealViews.ts needsByOf), the cap against the round agreed or on the table (dealViews.ts increaseCapOf).
 * Nothing here reads a word; the values are Claude's typed reading. A value already on the deal is not written again.
 */
import { z } from "zod";
import { RefusedWrite } from "../../../entities/store";
import { INCREASE_CAP_UNITS } from "./deal";

export type ClientNeeds = {
  /** The day the client needs the space by, YYYY-MM-DD: a period's first day when he said a period (L65). */
  needsBy?: string | null;
  /** How exact he said it (datePrecision.ts): month, season, quarter or year; none or day for a day he gave. */
  needsByPrecision?: string | null;
  /** His words for it, as he said them (0182). */
  needsBySaid?: string | null;
  /** The most the client will take on a yearly rent increase, its figure and unit. */
  increaseCap?: { value: number; unit: (typeof INCREASE_CAP_UNITS)[number] } | null;
};

/** The risk lines of a deal's client needs, each without its list mark, for the result of the call that saved them. */
export async function clientNeedsLines(businessId: number, dealId: number, which: { needsBy: boolean; increaseCap: boolean }): Promise<string[]> {
  const { needsByOf, increaseCapOf } = await import("./dealViews");
  return [
    ...(which.needsBy ? await needsByOf(businessId, dealId) : []),
    ...(which.increaseCap ? await increaseCapOf(businessId, dealId) : []),
  ].map((l) => (l.startsWith("- ") ? l.slice(2) : l));
}

/**
 * THE CLIENT'S NEEDS ON THEIR DEAL: the typed values written on the deal (only those that differ from what it holds), then the risk
 * lines for both. Returns the lines (empty when nothing was passed). A refusal of the deal's store is thrown in its words.
 */
export async function keepClientNeeds(businessId: number, dealId: number, needs: ClientNeeds, said: string): Promise<string[]> {
  // A period passed as such (2027-06) is its first day with its precision (L148).
  { const p = (await import("../../../entities/datePrecision")).asPeriod(needs.needsBy); if (p && p.precision !== "day") { needs = { ...needs, needsBy: p.day, needsByPrecision: p.precision }; } }
  const passedDay = typeof needs.needsBy === "string" && needs.needsBy.length === 10;
  const passedCap = !!needs.increaseCap && typeof needs.increaseCap.value === "number";
  if (!passedDay && !passedCap) return [];
  const { dealRec, writeDeal } = await import("./dealWrites");
  const d = await dealRec(businessId, dealId);
  if (!d) throw new RefusedWrite(`There is no deal #${dealId} on file, so the client's needs were not kept on a deal.`);
  const had = d as unknown as { clientNeedsBy?: string | Date | null; clientIncreaseCapValue?: string | number | null; clientIncreaseCapUnit?: string | null };
  const dayHeld = had.clientNeedsBy == null ? null : String(had.clientNeedsBy instanceof Date ? had.clientNeedsBy.toISOString() : had.clientNeedsBy).slice(0, 10);
  const patch: Record<string, unknown> = {};
  const precHeld = (had as { clientNeedsByPrecision?: string | null }).clientNeedsByPrecision ?? null;
  const precGiven = needs.needsByPrecision && needs.needsByPrecision !== "day" ? needs.needsByPrecision : null;
  if (passedDay && (dayHeld !== needs.needsBy || precHeld !== precGiven)) { patch.clientNeedsBy = needs.needsBy; if (precGiven) patch.clientNeedsByPrecision = precGiven; if (needs.needsBySaid) patch.clientNeedsBySaid = needs.needsBySaid; }
  if (passedCap && (had.clientIncreaseCapValue == null || Number(had.clientIncreaseCapValue) !== needs.increaseCap!.value || had.clientIncreaseCapUnit !== needs.increaseCap!.unit)) {
    patch.clientIncreaseCapValue = needs.increaseCap!.value;
    patch.clientIncreaseCapUnit = needs.increaseCap!.unit;
  }
  if (Object.keys(patch).length) {
    // The cap's one door (save_round, batch A): the deal's update form forbids it to every other writer, so this write is the domain's own.
    await writeDeal(businessId, d, patch, "update", { undo: "none", domain: true, said });
  }
  return clientNeedsLines(businessId, d.id, { needsBy: passedDay, increaseCap: passedCap });
}

/** The cap's typed form, for every op that takes a client's needs (the deal's own fact's units). */
export const INCREASE_CAP_FORM = z.object({
  value: z.number().min(0).describe("The cap, a number: \"a 3% cap on annual increases\" is 3."),
  unit: z.enum(INCREASE_CAP_UNITS).describe("percent for a percentage; usd_per_sf, usd_per_sf_month or usd_per_sf_year for a dollar step per square foot."),
});
