/**
 * LEAD SCORING LEARNS ONLY FROM WHAT WAS KNOWN AT THE TIME (server/leadScoring.ts). Made-up leads carry a real early signal
 * (tasks in their first two weeks) and a leak (notes and an email filled in once they became a deal). The leak must not reach
 * the model, the outcome is set only from when a lead first went on a deal, and with no signal no lead is scored.
 */
import { describe, expect, it } from "vitest";
import { leadFactsAt, scoreLeads, withOutcome, type LeadHistory } from "../../server/leadScoring";

const DAY = 86_400_000;
const start = new Date("2025-01-01T00:00:00Z").getTime();
const now = new Date(start + 500 * DAY);
function rng(seed: number) { return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31); }

function leads(n: number, signal: boolean, seed = 5): LeadHistory[] {
  const r = rng(seed);
  return withOutcome(Array.from({ length: n }, (_, i) => {
    const openedAt = new Date(start + i * 2 * DAY);
    const early = Math.floor(r() * 4);
    const converts = signal ? r() < 0.12 + early * 0.24 : r() < 0.45;
    const firstDealAt = converts ? new Date(openedAt.getTime() + (20 + Math.floor(r() * 30)) * DAY) : null;
    const after = firstDealAt ? [new Date(firstDealAt.getTime() + DAY), new Date(firstDealAt.getTime() + 2 * DAY)] : [];
    return { id: i + 1, title: `Lead ${i + 1}`, openedAt, kind: "person", source: "manual", firstDealAt,
      tasks: Array.from({ length: early }, (_, k) => new Date(openedAt.getTime() + (1 + k * 3) * DAY)),
      notes: after, sends: [], edits: [{ at: openedAt, fields: ["name"] }, ...(firstDealAt ? [{ at: firstDealAt, fields: ["email"] }] : [])] };
  }), now, 60);
}
const open = (id: number, tasks: number): LeadHistory => {
  const openedAt = new Date(now.getTime() - 20 * DAY);
  return { id, title: `Open ${id}`, openedAt, endedAt: null, won: null, kind: "person", source: "manual", notes: [], sends: [],
    edits: [{ at: openedAt, fields: ["name"] }], tasks: Array.from({ length: tasks }, (_, k) => new Date(openedAt.getTime() + (1 + k) * DAY)) };
};

describe("lead scoring", () => {
  it("sets the outcome from the first deal only, within the window", () => {
    const [won, lost, young] = withOutcome([
      { id: 1, title: "a", openedAt: new Date(start), kind: null, source: null, edits: [], tasks: [], notes: [], sends: [], firstDealAt: new Date(start + 30 * DAY) },
      { id: 2, title: "b", openedAt: new Date(start), kind: null, source: null, edits: [], tasks: [], notes: [], sends: [], firstDealAt: new Date(start + 90 * DAY) },
      { id: 3, title: "c", openedAt: new Date(now.getTime() - 10 * DAY), kind: null, source: null, edits: [], tasks: [], notes: [], sends: [], firstDealAt: null },
    ], now, 60);
    expect([won.won, lost.won, young.won]).toEqual([true, false, null]);
  });

  it("reads a lead only as it stood at the moment: the email and notes added after it became a deal are not seen", () => {
    const h = leads(200, true).find((l) => l.won)!;
    const at = new Date(h.openedAt.getTime() + 14 * DAY);
    const f = leadFactsAt(h, at);
    expect(f.hasEmail).toBe(0);
    expect(f.notes).toBe(0);
  });

  it("learns the early signal, not the leak, and ranks open leads by it", () => {
    const out = scoreLeads([...leads(200, true), open(901, 3), open(902, 0)], { now });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.evidence.aucLow!).toBeGreaterThan(0.5);
    expect(out.evidence.auc!).toBeLessThan(0.97);
    const ids = out.scored.map((s) => s.id);
    // Other made-up leads younger than the window are open too; the one with early tasks ranks above the one without.
    expect(ids.indexOf(901)).toBeLessThan(ids.indexOf(902));
    expect(out.scored.find((s) => s.id === 901)!.chance).toBeGreaterThan(out.scored.find((s) => s.id === 902)!.chance);
    expect(out.scored.find((s) => s.id === 901)!.drivers.join(" ")).toContain("tasks");
  });

  it("scores nothing when there is no signal, across many random histories", () => {
    let scoredAnyway = 0;
    for (let seed = 1; seed <= 20; seed++) if (scoreLeads([...leads(200, false, seed), open(901, 3)], { now }).ok) scoredAnyway++;
    expect(scoredAnyway).toBeLessThanOrEqual(1);
  });
});
