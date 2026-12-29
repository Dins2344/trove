import type { Database } from '../db/database'
import { buildFtsQuery, ftsTerms } from './fts-query'
import { reciprocalRankFusion, DEFAULT_RRF_K, type RankedItem } from './rrf'
import type { VectorIndex } from './vector-index'

export { buildFtsQuery } from './fts-query'
export { reciprocalRankFusion, DEFAULT_RRF_K } from './rrf'
export { FlatVectorIndex, type VectorIndex } from './vector-index'

export interface SearchResult {
  chunkId: number
  filePath: string
  fileName: string
  headingPath: string | null
  startLine: number
  endLine: number
  text: string
  /** Fused RRF score. Comparable within one result set, not across queries. */
  score: number
  matchedKeyword: boolean
  matchedSemantic: boolean
}

export interface SearchOptions {
  /** Results returned to the caller. */
  limit?: number
  /** Candidates pulled from each leg before fusion. */
  candidatesPerLeg?: number
  rrfK?: number
  /**
   * Caps how many passages one file may contribute.
   *
   * Without it a single long document that matches well floods the entire
   * result list, which is useless for the "which file was that in?" question
   * this app exists to answer.
   */
  maxPerFile?: number
}

const DEFAULTS = {
  limit: 20,
  candidatesPerLeg: 100,
  rrfK: DEFAULT_RRF_K,
  maxPerFile: 2
} as const

export type EmbedQuery = (text: string) => Promise<Float32Array>

interface ChunkRow {
  id: number
  text: string
  start_line: number
  end_line: number
  heading_path: string | null
  path: string
}

/**
 * Share of the query each candidate matched, 0-1, with rare terms counting for
 * more than common ones (IDF).
 *
 * The keyword query is an OR, so a chunk containing only the word "service"
 * matches "restart a stuck service". Giving that the same vote as a full match
 * let hundreds of such chunks outrank the document that answered the question.
 *
 * Squared so partial matches fall off quickly. Measured: linear still let them
 * win in small folders, cubed made exact-term queries worse.
 */
function matchWeights(
  db: Database,
  terms: readonly string[],
  ids: readonly number[]
): Map<number, number> {
  const weights = new Map(ids.map((id) => [id, 0]))
  const { n: total } = db.prepare('SELECT count(*) AS n FROM chunks').get() as { n: number }

  const countMatches = db.prepare('SELECT count(*) AS n FROM chunks_fts WHERE chunks_fts MATCH ?')
  const matchedIds = db.prepare(
    `SELECT rowid AS id FROM chunks_fts
     WHERE chunks_fts MATCH ? AND rowid IN (${ids.map(() => '?').join(',')})`
  )

  let idfTotal = 0
  for (const term of terms) {
    const { n } = countMatches.get(term) as { n: number }
    const idf = Math.log(1 + (total - n + 0.5) / (n + 0.5))
    idfTotal += idf
    for (const { id } of matchedIds.all(term, ...ids) as unknown as { id: number }[]) {
      weights.set(id, (weights.get(id) ?? 0) + idf)
    }
  }

  for (const [id, sum] of weights) weights.set(id, (sum / idfTotal) ** 2)
  return weights
}

/** BM25 leg. Returns chunk ids best-first, weighted by how much they matched. */
function keywordCandidates(db: Database, query: string, limit: number): RankedItem[] {
  const match = buildFtsQuery(query)
  if (match === null) return []

  try {
    const rows = db
      .prepare(
        `SELECT rowid AS id
         FROM chunks_fts
         WHERE chunks_fts MATCH ?
         ORDER BY bm25(chunks_fts)
         LIMIT ?`
      )
      .all(match, limit) as unknown as { id: number }[]
    if (rows.length === 0) return []

    const ids = rows.map((row) => row.id)
    const weights = matchWeights(db, ftsTerms(query), ids)
    return ids.map((id) => ({ id, weight: weights.get(id) }))
  } catch {
    // A MATCH expression the tokenizer still could not digest should degrade to
    // semantic-only, never take the whole search down.
    return []
  }
}

/**
 * Hybrid search: BM25 and vector similarity, fused with RRF.
 *
 * Both legs are needed because each fails where the other works. Pure semantic
 * search is poor at exact tokens -- error codes, function names, `ENOENT` --
 * because they carry little meaning to embed. Pure keyword search cannot match
 * "how do I get paid" to a document titled "Invoicing Procedure" at all.
 */
export async function search(
  db: Database,
  index: VectorIndex,
  embedQuery: EmbedQuery,
  query: string,
  options: SearchOptions = {}
): Promise<SearchResult[]> {
  const { limit, candidatesPerLeg, rrfK, maxPerFile } = { ...DEFAULTS, ...options }

  const trimmed = query.trim()
  if (trimmed.length === 0) return []

  const keyword = keywordCandidates(db, trimmed, candidatesPerLeg)

  let semantic: RankedItem[] = []
  if (index.size > 0) {
    const vector = await embedQuery(trimmed)
    semantic = index.search(vector, candidatesPerLeg).map((hit) => ({ id: hit.id }))
  }

  if (keyword.length === 0 && semantic.length === 0) return []

  const keywordIds = new Set(keyword.map((item) => item.id))
  const semanticIds = new Set(semantic.map((item) => item.id))
  const fused = reciprocalRankFusion([keyword, semantic], rrfK)

  // Hydrate only what might survive the per-file cap, not every candidate.
  const hydrateCount = Math.min(fused.length, limit * Math.max(2, maxPerFile) + limit)
  const shortlist = fused.slice(0, hydrateCount)
  if (shortlist.length === 0) return []

  const placeholders = shortlist.map(() => '?').join(',')
  const rows = db
    .prepare(
      `SELECT c.id, c.text, c.start_line, c.end_line, c.heading_path, f.path
       FROM chunks c
       JOIN files f ON f.id = c.file_id
       WHERE c.id IN (${placeholders})`
    )
    .all(...shortlist.map((item) => item.id)) as unknown as ChunkRow[]

  const byId = new Map(rows.map((row) => [row.id, row]))

  const results: SearchResult[] = []
  const perFile = new Map<string, number>()

  for (const item of shortlist) {
    if (results.length >= limit) break

    const row = byId.get(item.id)
    // A chunk deleted between ranking and hydration is simply gone.
    if (!row) continue

    const used = perFile.get(row.path) ?? 0
    if (used >= maxPerFile) continue
    perFile.set(row.path, used + 1)

    results.push({
      chunkId: row.id,
      filePath: row.path,
      fileName: row.path.split(/[\\/]/).pop() ?? row.path,
      headingPath: row.heading_path,
      startLine: row.start_line,
      endLine: row.end_line,
      text: row.text,
      score: item.score,
      matchedKeyword: keywordIds.has(row.id),
      matchedSemantic: semanticIds.has(row.id)
    })
  }

  return results
}
