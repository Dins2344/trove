import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { openDatabase } from '../src/core/db/database'
import { fetchPendingChunks, setChunkEmbeddings } from '../src/core/db/repository'
import { Embedder } from '../src/core/embedder'
import { indexFolder } from '../src/core/indexer'
import { FlatVectorIndex, search } from '../src/core/search'

/**
 * Regression net for ranking quality: the real model, the real pipeline, and
 * queries whose right answer is known. Unit tests cannot catch a ranking that
 * is well-formed but bad.
 *
 * Separate from `npm test` because the first run downloads the model.
 */
const queries = JSON.parse(readFileSync(join(__dirname, 'queries.json'), 'utf8')) as {
  query: string
  expect: string
}[]

it('ranks the expected document near the top for known queries', async () => {
  const db = openDatabase(':memory:')
  await indexFolder(db, join(__dirname, 'docs'))

  const embedder = await Embedder.create({
    cacheDir:
      process.env.TROVE_MODEL_CACHE ?? join(__dirname, '../node_modules/.cache/trove-models')
  })
  const pending = fetchPendingChunks(db, 1000)
  const vectors = await embedder.embed(pending.map((chunk) => chunk.text))
  setChunkEmbeddings(
    db,
    pending.map((chunk, i) => ({ id: chunk.id, embedding: vectors[i] }))
  )
  const index = FlatVectorIndex.load(db)

  const ranks: { query: string; rank: number }[] = []
  for (const { query, expect: expected } of queries) {
    const hits = await search(db, index, async (text) => (await embedder.embed([text]))[0], query)
    ranks.push({ query, rank: hits.findIndex((hit) => hit.fileName === expected) + 1 })
  }

  await embedder.dispose()
  db.close()

  const misses = ranks.filter(({ rank }) => rank === 0 || rank > 3)
  const mrr = ranks.reduce((sum, { rank }) => sum + (rank ? 1 / rank : 0), 0) / ranks.length
  const report = `MRR ${mrr.toFixed(3)}, outside top 3: ${JSON.stringify(misses)}`
  console.log(report)

  // One miss of slack: quantised inference differs slightly between CPUs, which
  // can swap two near-equal results.
  expect(misses.length, report).toBeLessThanOrEqual(1)
  expect(mrr, report).toBeGreaterThan(0.78)
}, 120_000)
