/**
 * The brokerage book flattened for counting (query_records, Phase D).
 *
 * One fact per live deal, from the SAME figures the deal list uses (Claude's figures on the folded
 * rounds, termFigures.ts; the property row), so "what's my pipeline worth" and the list can never
 * disagree about a deal's figure. A term with no figure (words only) is null, and the query reports
 * it as missing rather than counting it as zero.
 */
import { isEndedStage, stageNow } from "../../../shared/dealStage";
import { isWonStage } from "../../../shared/dealStage";
import { dealSizeFrom } from "./listingDeals";
import type { Fact } from "../../records/types";
import { listDeals, listProperties } from "./deals";
import { foldRounds, versionsByDeal } from "./dealTerms";
import { dollars, ratePerSfMonth } from "./termFigures";

/** Sale and buy-side deals carry a price; the rest carry a rate. */
export const SALE_KINDS = new Set(["listing_sale", "buyer_rep"]);

export async function dealFacts(businessId: number): Promise<Fact[]> {
  const [deals, properties, roundsRead] = await Promise.all([
    listDeals(businessId),
    listProperties(businessId),
    versionsByDeal(businessId),
  ]);
  // The listing's own asking from its columns first (the listing slice, 10-17; listingDeals.ts shownRoundsByDeal).
  const rounds = await (await import("./listingDeals")).shownRoundsByDeal(businessId, deals, roundsRead);
  const place = new Map(properties.map((p) => [p.id, p] as const));
  return deals.map((d): Fact => {
    const p = d.propertyId ? place.get(d.propertyId) : undefined;
    const folded = foldRounds(rounds.get(d.id) ?? [], d.kind);
    const figs = folded.length ? folded[folded.length - 1].fullFigures : {};
    return {
      id: d.id,
      status: isWonStage(d.stage) ? "won" : isEndedStage(d.stage) ? "lost" : "open",
      stage: stageNow(d.kind, d.stage),
      kind: d.kind,
      city: p?.city ?? null,
      propertyType: p?.propertyType ?? null,
      openedAt: d.openedAt, // its own opened day only, never its creation time (Rule 4)
      closedAt: (d.closedAt ?? null) as Date | null,
      price: dollars(figs.purchasePrice),
      rate: ratePerSfMonth(figs.baseRate),
      sizeSf: dealSizeFrom(d, p?.buildingSf),
    };
  });
}
