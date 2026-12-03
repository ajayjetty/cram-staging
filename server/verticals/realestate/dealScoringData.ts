/**
 * EACH DEAL'S HISTORY, AS DATED RECORDS, FOR DEAL SCORING (server/dealScoring.ts). Only rows with their own dates: stage moves,
 * showings, parties and rounds. A removed row keeps its date of removal, so a party who left is counted only while they were on.
 */
import { and, eq, inArray } from "drizzle-orm";
import { dealParties, deals, dealShowings, dealStageMoves, dealTerms } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { isWonStage } from "../../../shared/dealStage";
import { dealEnded } from "./entities/deal";
import type { DealHistory } from "../../dealScoring";

export async function dealHistories(businessId: number): Promise<DealHistory[]> {
  const db = await getDb();
  if (!db) throw new Error("The database is not available just now.");
  const rows = await db.select().from(deals).where(eq(deals.businessId, businessId));
  if (!rows.length) return [];
  const ids = rows.map((d) => d.id);
  const within = <T extends { dealId: number }>(xs: T[]) => (id: number) => xs.filter((x) => x.dealId === id);
  const [moves, shows, parties, rounds] = await Promise.all([
    db.select().from(dealStageMoves).where(and(eq(dealStageMoves.businessId, businessId), inArray(dealStageMoves.dealId, ids))),
    db.select().from(dealShowings).where(and(eq(dealShowings.businessId, businessId), inArray(dealShowings.dealId, ids))),
    db.select().from(dealParties).where(and(eq(dealParties.businessId, businessId), inArray(dealParties.dealId, ids))),
    db.select().from(dealTerms).where(and(eq(dealTerms.businessId, businessId), inArray(dealTerms.dealId, ids))),
  ]);
  const [m, s, p, r] = [within(moves), within(shows), within(parties), within(rounds)];
  // A deal that ended with no closing date has no moment to learn from and is not open: it is left out.
  return rows.filter((d) => !d.archivedAt).flatMap((d): DealHistory[] => {
    const ended = dealEnded(d) || !!d.outcome;
    if (ended && !d.closedAt) return [];
    return [{
      id: d.id, title: d.title, openedAt: d.openedAt,
      endedAt: ended ? d.closedAt : null,
      won: ended ? (d.outcome ? d.outcome === "won" : isWonStage(d.stage)) : null,
      kind: d.kind, side: d.side, source: d.sourceKind,
      stageMoves: m(d.id).filter((x) => !x.removedAt && x.at).map((x) => ({ stage: x.stage, at: x.at! })),
      showings: s(d.id).filter((x) => !x.removedAt).map((x) => x.at ?? new Date(`${x.recordedOn}T12:00:00Z`)),
      parties: p(d.id).map((x) => ({ at: x.createdAt, removedAt: x.removedAt ?? null })),
      rounds: r(d.id).map((x) => x.createdAt),
    }];
  });
}
