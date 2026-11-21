/**
 * THE AUDIENCE KEYWORDS (Improvement 34), defined once: routers.ts resolveAudience and the G3.15 copy read the same table.
 * Pure.
 */
import type { SegmentCriteria } from "./segments";

/**
 * The audience keywords Claude may pass, each a saved audience with its criteria: an exact
 * table, never a pattern (Improvement 34). Personas, not a bare visit count: {minVisits:3} made
 * "just my regulars" include a 15-visit customer not seen since spring (server/segments.ts).
 */
export const AUDIENCE_KEYWORDS: Record<string, { name: string; criteria: SegmentCriteria }> = {
  regulars: { name: "Regulars", criteria: { personas: ["regular"] } },
  // LAPSED, ONE RULE (the test lane's night #26, 10-12): past his lapse window (Settings) with at least one visit, or
  // marked lapsed by him; never someone who never came (segments.ts personaOf). They are "never visited", their own.
  lapsed: { name: "Lapsed customers", criteria: { lapsed: true } },
  never_visited: { name: "Never visited", criteria: { neverVisited: true } },
  lost: { name: "Long-lost customers", criteria: { notVisitedForDays: 90 } },
  new: { name: "New customers", criteria: { personas: ["new"] } },
  occasional: { name: "Occasional customers", criteria: { personas: ["occasional"] } },
};
