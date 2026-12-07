/**
 * WHICH OPEN DEALS ARE LIKELY TO CLOSE, FROM WHAT WAS KNOWN AT THE TIME.
 *
 * The trap in deal scoring is data filled in after the outcome: a stage set to "won", a last round, a closing showing.
 * A model that sees those learns the answer, looks perfect, and is useless on a deal still open. So:
 *
 *  - every feature is read AS OF a moment: only stage moves, showings, parties and rounds dated at or before it count;
 *  - a closed deal is learned from at one moment, `snapshotDays` after it opened, and only if it was still open then;
 *  - the outcome, the closing date and anything dated after the moment are never inputs;
 *  - the model is fitted on the older deals and judged on the newer ones it never saw, against the plain base rate;
 *  - when it does not beat the base rate on enough deals, no deal gets a score: the answer says why.
 *
 * Pure: the caller loads the history (dealScoringData.ts). The numbers are computed here, never by a model.
 */

export type DealHistory = {
  id: number;
  title: string;
  openedAt: Date;
  /** When the deal ended (won, lost, withdrawn), or null while open. */
  endedAt: Date | null;
  /** true won, false lost or withdrawn, null still open. */
  won: boolean | null;
  kind: string | null;
  side: string | null;
  source: string | null;
  /** Each stage it was moved to, with when. */
  stageMoves: Array<{ stage: string; at: Date }>;
  showings: Date[];
  parties: Array<{ at: Date; removedAt: Date | null }>;
  rounds: Date[];
};

export type Options = { snapshotDays?: number; minTrain?: number; minTest?: number; minAuc?: number; now?: Date };

/** The stage ladder, earliest first. A stage not on it counts as the first. */
const LADDER = ["prospect", "touring", "proposal", "negotiating", "loi", "lease_draft", "signed", "won", "closed"];
const DAY = 86_400_000;

/** The facts of a deal as they stood at `at`, from records dated at or before it. Pure. */
export function factsAt(h: DealHistory, at: Date): Record<string, number | string> {
  const t = at.getTime();
  const seen = <T extends { getTime(): number }>(d: T) => d.getTime() <= t;
  const moves = h.stageMoves.filter((m) => seen(m.at)).sort((a, b) => a.at.getTime() - b.at.getTime());
  // rule4-ok: a deal with no stage move yet is on the ladder's first step, as its own column says; only ranked, never shown
  const stage = moves.length ? moves[moves.length - 1].stage : "prospect";
  const shown = h.showings.filter(seen);
  const rounds = h.rounds.filter(seen);
  const parties = h.parties.filter((p) => seen(p.at) && !(p.removedAt && p.removedAt.getTime() <= t));
  const last = Math.max(h.openedAt.getTime(), ...moves.map((m) => m.at.getTime()), ...shown.map((d) => d.getTime()), ...rounds.map((d) => d.getTime()), ...parties.map((p) => p.at.getTime()));
  return {
    daysOpen: Math.max(0, (t - h.openedAt.getTime()) / DAY),
    stageStep: Math.max(0, LADDER.indexOf(stage)),
    stageMoves: moves.length,
    showings: shown.length,
    rounds: rounds.length,
    parties: parties.length,
    daysSinceActivity: Math.max(0, (t - last) / DAY),
    // rule4-ok: a blank kind, side or source is its own category to the model, said as not stated; never shown as a value
    kind: h.kind ?? "not stated",
    // rule4-ok: a blank is its own category, said as not stated
    side: h.side ?? "not stated",
    // rule4-ok: a blank is its own category, said as not stated
    source: h.source ?? "not stated",
  };
}

type Row = { x: number[]; y: number };
type Encoder = { names: string[]; encode: (f: Record<string, number | string>) => number[] };

/** Numbers as they are, and each category seen in training as its own 0 or 1. Pure. */
function encoderFor(facts: Array<Record<string, number | string>>): Encoder {
  const numeric = Object.keys(facts[0] ?? {}).filter((k) => typeof facts[0][k] === "number");
  const categorical = Object.keys(facts[0] ?? {}).filter((k) => typeof facts[0][k] === "string");
  const levels = categorical.flatMap((k) => Array.from(new Set(facts.map((f) => String(f[k])))).sort().map((v) => [k, v] as const));
  return {
    names: [...numeric, ...levels.map(([k, v]) => `${k}: ${v}`)],
    encode: (f) => [...numeric.map((k) => Number(f[k])), ...levels.map(([k, v]) => (String(f[k]) === v ? 1 : 0))],
  };
}

type Model = { w: number[]; b: number; mean: number[]; sd: number[] };
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** Logistic regression on standardized inputs, with a small L2 penalty, by gradient descent. Pure. */
function fit(rows: Row[], steps = 3000, rate = 0.1, l2 = 0.01): Model {
  const n = rows.length, d = rows[0].x.length;
  const mean = Array.from({ length: d }, (_, j) => rows.reduce((a, r) => a + r.x[j], 0) / n);
  const sd = Array.from({ length: d }, (_, j) => Math.sqrt(rows.reduce((a, r) => a + (r.x[j] - mean[j]) ** 2, 0) / n) || 1);
  const z = rows.map((r) => r.x.map((v, j) => (v - mean[j]) / sd[j]));
  const w = new Array(d).fill(0);
  let b = 0;
  for (let s = 0; s < steps; s++) {
    const gw = new Array(d).fill(0); let gb = 0;
    for (let i = 0; i < n; i++) {
      const err = sigmoid(b + z[i].reduce((a, v, j) => a + v * w[j], 0)) - rows[i].y;
      for (let j = 0; j < d; j++) gw[j] += err * z[i][j];
      gb += err;
    }
    for (let j = 0; j < d; j++) w[j] -= rate * (gw[j] / n + l2 * w[j]);
    b -= rate * (gb / n);
  }
  return { w, b, mean, sd };
}
const predict = (m: Model, x: number[]) => sigmoid(m.b + x.reduce((a, v, j) => a + ((v - m.mean[j]) / m.sd[j]) * m.w[j], 0));

/** The chance a random won deal scores above a random lost one (0.5 is a coin). Pure. */
export function auc(scores: number[], ys: number[]): number {
  let pairs = 0, good = 0;
  for (let i = 0; i < scores.length; i++) for (let j = 0; j < scores.length; j++) {
    if (ys[i] === 1 && ys[j] === 0) { pairs++; good += scores[i] > scores[j] ? 1 : scores[i] === scores[j] ? 0.5 : 0; }
  }
  return pairs ? good / pairs : 0.5;
}
/** How far off the ranking measure could be by chance, for this many won and lost deals (Hanley and McNeil, 1982). Pure. */
function aucSpread(a: number, won: number, lost: number): number {
  const q1 = a / (2 - a), q2 = (2 * a * a) / (1 + a);
  return Math.sqrt(Math.max(0, (a * (1 - a) + (won - 1) * (q1 - a * a) + (lost - 1) * (q2 - a * a)) / Math.max(1, won * lost)));
}
const brier = (p: number[], y: number[]) => p.reduce((a, v, i) => a + (v - y[i]) ** 2, 0) / (p.length || 1);

export type Scored = { id: number; title: string; chance: number; drivers: string[] };
export type ScoreResult =
  | { ok: true; scored: Scored[]; evidence: Evidence }
  | { ok: false; why: string; evidence: Evidence };
export type Evidence = {
  snapshotDays: number; learnedFrom: number; judgedOn: number; wonShare: number;
  auc: number | null; aucLow: number | null; brier: number | null; baseBrier: number | null; open: number;
};

/** Learn from closed deals as they stood `snapshotDays` after opening, check on the newest, and score the open ones now. Pure. */
export function scoreDeals(history: DealHistory[], o: Options = {}): ScoreResult {
  return scoreHistories(history, factsAt, o, { finished: "finished deal (won or lost)", finishedPlural: "finished deals (won or lost)", outcomes: "won and lost", item: "deal" });
}

/** What every scored thing has: when it started, when it ended if it has, and how. Its facts come from the caller's `facts`. */
export type Scorable = { id: number; title: string; openedAt: Date; endedAt: Date | null; won: boolean | null };

/**
 * The one learner, for deals and leads alike: each finished item read by `facts` as it stood `snapshotDays` after it started,
 * and only if it had not ended by then; fitted on the older, judged on the newer, open ones scored only when it beats chance. Pure.
 */
export function scoreHistories<H extends Scorable>(history: H[], facts: (h: H, at: Date) => Record<string, number | string>, o: Options, words: { finished: string; finishedPlural: string; /** Both outcomes, as the owner says them ("won and lost"). */ outcomes: string; /** What is scored ("deal", "lead"). */ item: string }): ScoreResult {
  const factsAt = facts;
  const snapshotDays = o.snapshotDays ?? 14, minTrain = o.minTrain ?? 30, minTest = o.minTest ?? 10, minAuc = o.minAuc ?? 0.6;
  const now = o.now ?? new Date();
  // A closed deal counts only if it was still open at its moment; its label is its outcome.
  const examples = history
    .filter((h) => h.won !== null && h.endedAt && h.endedAt.getTime() > h.openedAt.getTime() + snapshotDays * DAY)
    .map((h) => ({ h, at: new Date(h.openedAt.getTime() + snapshotDays * DAY), y: h.won ? 1 : 0 }))
    .sort((a, b) => a.h.openedAt.getTime() - b.h.openedAt.getTime());
  const open = history.filter((h) => h.won === null);
  const cut = Math.floor(examples.length * 0.75);
  const train = examples.slice(0, cut), test = examples.slice(cut);
  const wonShare = examples.length ? examples.reduce((a, e) => a + e.y, 0) / examples.length : 0;
  const base: Evidence = { snapshotDays, learnedFrom: train.length, judgedOn: test.length, wonShare, auc: null, aucLow: null, brier: null, baseBrier: null, open: open.length };
  const bothKinds = (xs: typeof examples) => xs.some((e) => e.y === 1) && xs.some((e) => e.y === 0);
  if (train.length < minTrain || test.length < minTest || !bothKinds(train) || !bothKinds(test)) {
    return { ok: false, evidence: base, why: `Not enough ${words.finishedPlural} to learn from: ${examples.length} ${examples.length === 1 ? words.finished : words.finishedPlural} were still open ${snapshotDays} days in, and at least ${minTrain + minTest} with both ${words.outcomes} among them are needed.` };
  }
  const enc = encoderFor(train.map((e) => factsAt(e.h, e.at)));
  const model = fit(train.map((e) => ({ x: enc.encode(factsAt(e.h, e.at)), y: e.y })));
  const trainRate = train.reduce((a, e) => a + e.y, 0) / train.length;
  const p = test.map((e) => predict(model, enc.encode(factsAt(e.h, e.at))));
  const ys = test.map((e) => e.y);
  const a = auc(p, ys), won = ys.filter((y) => y === 1).length;
  // Beating a coin only counts when it could not be luck: the ranking, less about two of its spreads, must still be above 0.5.
  const evidence: Evidence = { ...base, auc: a, aucLow: a - 1.96 * aucSpread(a, won, ys.length - won), brier: brier(p, ys), baseBrier: brier(ys.map(() => trainRate), ys) };
  if (evidence.auc! < minAuc || evidence.aucLow! <= 0.5 || evidence.brier! >= evidence.baseBrier!) {
    return { ok: false, evidence, why: `The model did not beat the plain base rate on the ${test.length} newest ${words.finishedPlural} (ranking ${evidence.auc!.toFixed(2)}, at worst ${evidence.aucLow!.toFixed(2)} by chance, where 0.5 is a coin), so no ${words.item} is scored.` };
  }
  const scored = open.map((h) => {
    const x = enc.encode(factsAt(h, now));
    const pull = x.map((v, j) => ({ name: enc.names[j], by: ((v - model.mean[j]) / model.sd[j]) * model.w[j] }))
      .filter((c) => Math.abs(c.by) > 0.05).sort((a, b) => Math.abs(b.by) - Math.abs(a.by)).slice(0, 3);
    return { id: h.id, title: h.title, chance: predict(model, x), drivers: pull.map((c) => `${c.name} ${c.by > 0 ? "raises" : "lowers"} it`) };
  }).sort((a, b) => b.chance - a.chance);
  return { ok: true, scored, evidence };
}
