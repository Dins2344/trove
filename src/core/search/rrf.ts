/**
 * Reciprocal Rank Fusion.
 *
 * Combines several ranked lists into one. The trick is that it ignores the
 * legs' scores and uses only each item's *position* in each list:
 *
 *     score(d) = sum over lists of  weight(d) / (k + rank(d))
 *
 * `weight` defaults to 1, which is textbook RRF. The keyword leg lowers it for
 * chunks that matched only part of the query; see `keywordCandidates`.
 *
 * That matters here because the two retrieval legs produce numbers that cannot
 * be compared. BM25 is an unbounded relevance score where more negative is
 * better in SQLite; cosine similarity is bounded to [-1, 1]. Normalising them
 * onto a common scale means inventing a conversion factor and tuning it per
 * corpus. RRF sidesteps the question: rank 1 is rank 1 in any units.
 *
 * `k` damps the influence of top positions. The conventional k = 60 damps too
 * hard for two lists of 100: rank 1 in one leg (1/61) loses to rank 60 in both
 * (2/120), so a clear best match was buried under chunks neither leg rated.
 * k = 10 was picked by measurement; `npm run test:retrieval` guards it.
 */

export interface RankedItem {
  id: number
  /** How much this item's vote counts, 0-1. Defaults to a full vote. */
  weight?: number
}

export interface FusedResult {
  id: number
  score: number
  /** Which input lists contained this id, by their index. Useful for debugging. */
  sources: number[]
}

export const DEFAULT_RRF_K = 10

export function reciprocalRankFusion(
  lists: readonly (readonly RankedItem[])[],
  k: number = DEFAULT_RRF_K
): FusedResult[] {
  const scores = new Map<number, { score: number; sources: number[] }>()

  lists.forEach((list, listIndex) => {
    list.forEach((item, position) => {
      // Ranks are 1-based: at rank 0 the k term would be the only damping.
      const rank = position + 1
      const contribution = (item.weight ?? 1) / (k + rank)

      const existing = scores.get(item.id)
      if (existing) {
        existing.score += contribution
        existing.sources.push(listIndex)
      } else {
        scores.set(item.id, { score: contribution, sources: [listIndex] })
      }
    })
  })

  return [...scores.entries()]
    .map(([id, entry]) => ({ id, score: entry.score, sources: entry.sources }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      // Deterministic tie-break, so equal-scoring results do not reshuffle
      // between identical queries.
      return a.id - b.id
    })
}
