/**
 * Reciprocal rank fusion.
 *
 * Two searches return two rankings with scores that cannot be compared: a Postgres
 * ts_rank of 0.08 and a cosine distance of 0.31 are not on the same scale, and
 * normalising them is guesswork that changes with every corpus.
 *
 * RRF sidesteps the whole problem by throwing the scores away and keeping only the
 * POSITIONS. A passage ranked third by one search and first by the other beats a passage
 * ranked first by one and nowhere by the other. That is the behaviour we want: agreement
 * between two different methods is the strongest signal either of them can give.
 *
 *   score(d) = Σ 1 / (K + rank(d))
 *
 * K = 60 is the constant from the original Cormack paper and it is not arbitrary: it
 * flattens the difference between rank 1 and rank 2 so a single confident-but-wrong list
 * cannot dominate, while still decaying fast enough that rank 40 contributes almost
 * nothing.
 */
export const RRF_K = 60;

export type FusionInput = { id: number; rank: number };

export type Fused = { id: number; score: number; ranks: Record<string, number> };

/**
 * `lists` is keyed by the name of the search that produced it, which is kept on the way
 * out so a result can explain itself: "lexical 2, semantic 5" is debuggable, a bare
 * score is not.
 */
export function reciprocalRankFusion(
  lists: Record<string, FusionInput[]>,
  opts: { k?: number; weights?: Record<string, number> } = {},
): Fused[] {
  const k = opts.k ?? RRF_K;
  const acc = new Map<number, Fused>();

  for (const [name, list] of Object.entries(lists)) {
    const weight = opts.weights?.[name] ?? 1;
    for (const item of list) {
      const cur = acc.get(item.id) ?? { id: item.id, score: 0, ranks: {} };
      cur.score += weight * (1 / (k + item.rank));
      cur.ranks[name] = item.rank;
      acc.set(item.id, cur);
    }
  }

  return Array.from(acc.values()).sort((a, b) => b.score - a.score || a.id - b.id);
}

/** Turn an ordered list of ids into {id, rank} pairs. Ranks are 1-based. */
export function ranked(ids: number[]): FusionInput[] {
  return ids.map((id, i) => ({ id, rank: i + 1 }));
}
