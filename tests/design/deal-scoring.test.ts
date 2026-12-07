/**
 * DEAL SCORING LEARNS ONLY FROM WHAT WAS KNOWN AT THE TIME (server/dealScoring.ts).
 *
 * Made-up deals carry a real signal known early (showings in the first two weeks) and a leak known only at the end (a
 * flurry of rounds and a "won" stage after the snapshot moment). The leak must not reach the model, the real signal
 * must, and with too little or no signal no deal is scored.
 */
import { describe, expect, it } from "vitest";
import { auc, factsAt, scoreDeals, type DealHistory } from "../../server/dealScoring";

const DAY = 86_400_000;
const start = new Date("2025-01-01T00:00:00Z").getTime();
/** A seeded random number, so the test is the same every run. */
function rng(seed: number) { return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31); }

function deals(n: number, signal: boolean, seed = 7): DealHistory[] {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const openedAt = new Date(start + i * 3 * DAY);
    const early = Math.floor(r() * 4);
    const won = signal ? r() < 0.15 + early * 0.22 : r() < 0.5;
    const endedAt = new Date(openedAt.getTime() + (30 + Math.floor(r() * 40)) * DAY);
    const showings = Array.from({ length: early }, (_, k) => new Date(openedAt.getTime() + (2 + k * 3) * DAY));
    // The leak: after the snapshot, a won deal gets a burst of rounds and a won stage; a lost one does not.
    const late = won ? Array.from({ length: 5 }, (_, k) => new Date(endedAt.getTime() - (k + 1) * DAY)) : [];
    return {
      id: i + 1, title: `Deal ${i + 1}`, openedAt, endedAt, won, kind: "lease", side: "tenant", source: null,
      stageMoves: [{ stage: "touring", at: new Date(openedAt.getTime() + DAY) }, ...(won ? [{ stage: "won", at: endedAt }] : [])],
      showings, parties: [{ at: openedAt, removedAt: null }], rounds: late,
    };
  });
}
const openDeal = (id: number, showings: number): DealHistory => {
  const openedAt = new Date(start + 400 * DAY);
  return { id, title: `Open ${id}`, openedAt, endedAt: null, won: null, kind: "lease", side: "tenant", source: null,
    stageMoves: [{ stage: "touring", at: new Date(openedAt.getTime() + DAY) }], parties: [{ at: openedAt, removedAt: null }], rounds: [],
    showings: Array.from({ length: showings }, (_, k) => new Date(openedAt.getTime() + (2 + k) * DAY)) };
};

describe("deal scoring", () => {
  it("reads a deal only as it stood at the moment: later records change nothing", () => {
    const [h] = deals(1, true);
    const at = new Date(h.openedAt.getTime() + 14 * DAY);
    const before = factsAt(h, at);
    const later = { ...h, rounds: [...h.rounds, new Date(at.getTime() + DAY)], showings: [...h.showings, new Date(at.getTime() + DAY)],
      stageMoves: [...h.stageMoves, { stage: "won", at: new Date(at.getTime() + 2 * DAY) }] };
    expect(factsAt(later, at)).toEqual(before);
  });

  it("learns the early signal, not the late leak, and ranks open deals by it", () => {
    const out = scoreDeals([...deals(200, true), openDeal(901, 3), openDeal(902, 0)], { now: new Date(start + 420 * DAY) });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    // A model that saw the leak would rank perfectly; the early signal alone is real but imperfect.
    expect(out.evidence.auc!).toBeGreaterThan(0.6);
    expect(out.evidence.aucLow!).toBeGreaterThan(0.5);
    expect(out.evidence.auc!).toBeLessThan(0.97);
    expect(out.evidence.brier!).toBeLessThan(out.evidence.baseBrier!);
    expect(out.scored.map((s) => s.id)).toEqual([901, 902]);
    expect(out.scored[0].drivers.join(" ")).toContain("showings");
    expect(out.scored[0].drivers.join(" ")).not.toContain("rounds raises");
  });

  it("scores nothing when there is no signal to find, across many random histories", () => {
    let scoredAnyway = 0;
    for (let seed = 1; seed <= 20; seed++) if (scoreDeals([...deals(200, false, seed), openDeal(901, 3)]).ok) scoredAnyway++;
    // At most one in twenty by chance, as the test of luck is set at about 95%.
    expect(scoredAnyway).toBeLessThanOrEqual(1);
  });
  it("finds the real signal in most random histories", () => {
    let found = 0;
    for (let seed = 1; seed <= 10; seed++) if (scoreDeals([...deals(200, true, seed), openDeal(901, 3)]).ok) found++;
    expect(found).toBeGreaterThanOrEqual(8);
  });

  it("scores nothing with too few finished deals, and says how many it needs", () => {
    const out = scoreDeals([...deals(20, true), openDeal(901, 3)]);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.why).toContain("Not enough finished deals (won or lost)");
  });

  it("measures ranking as the chance a won deal outranks a lost one", () => {
    expect(auc([0.9, 0.8, 0.2, 0.1], [1, 1, 0, 0])).toBe(1);
    expect(auc([0.1, 0.2, 0.8, 0.9], [1, 1, 0, 0])).toBe(0);
    expect(auc([0.5, 0.5], [1, 0])).toBe(0.5);
  });
});
