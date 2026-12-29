import { useEffect, useMemo, useRef } from 'react'
import { queryWords } from '../../core/search/fts-query'
import type { SearchHit } from '../../shared/worker-protocol'
import { Icon } from './Icon'

interface ResultsProps {
  hits: SearchHit[]
  icons: Record<string, string>
  query: string
  selected: number
  onSelect: (index: number) => void
  onActivate: (hit: SearchHit, reveal: boolean) => void
}

export const optionId = (index: number): string => `result-${index}`

/** Matches on the left, the passage itself on the right. */
export function Results({
  hits,
  icons,
  query,
  selected,
  onSelect,
  onActivate
}: ResultsProps): React.JSX.Element {
  const selectedRef = useRef<HTMLLIElement>(null)
  const passageRef = useRef<HTMLDivElement>(null)
  const pattern = useMemo(() => wordPattern(query), [query])
  const hit = hits[selected] ?? hits[0]

  // Keyboard navigation has to drag the viewport along with it.
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest' })
    passageRef.current?.scrollTo(0, 0)
  }, [selected, hits])

  return (
    <div className="results">
      <ul id="results" className="result-list" role="listbox" aria-label="Matches">
        {hits.map((item, index) => (
          <li
            key={item.chunkId}
            id={optionId(index)}
            ref={index === selected ? selectedRef : undefined}
            role="option"
            aria-selected={index === selected}
            className="result"
            // Keeps focus in the search box, so typing carries on working.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onSelect(index)}
            onDoubleClick={() => onActivate(item, false)}
          >
            <FileIcon path={item.filePath} icons={icons} />
            <div className="result-body">
              <div className="result-name">{item.fileName}</div>
              <div className="result-snippet">{highlight(snippet(item.text, pattern), pattern)}</div>
            </div>
          </li>
        ))}
      </ul>

      <section className="passage" aria-label="Selected passage">
        <header>
          <h2 title={hit.filePath}>{hit.fileName}</h2>
          <p className="dim path" title={hit.filePath}>
            <bdi>{hit.filePath}</bdi>
          </p>
        </header>
        <div
          className={PROSE.test(hit.filePath) ? 'passage-text' : 'passage-text passage-text--code'}
          ref={passageRef}
          tabIndex={0}
        >
          {highlight(hit.text, pattern)}
        </div>
        <footer>
          <span className="dim">
            {hit.startLine === hit.endLine
              ? `Line ${hit.startLine}`
              : `Lines ${hit.startLine} to ${hit.endLine}`}
            , {matchReason(hit)}
          </span>
          <button className="button" type="button" onClick={() => onActivate(hit, true)}>
            Show in folder
          </button>
          <button
            className="button button--primary"
            type="button"
            onClick={() => onActivate(hit, false)}
          >
            Open
          </button>
        </footer>
      </section>
    </div>
  )
}

function FileIcon({
  path,
  icons
}: {
  path: string
  icons: Record<string, string>
}): React.JSX.Element {
  const source = icons[/\.[^.\\/]+$/.exec(path)?.[0].toLowerCase() ?? '']
  return source ? (
    <img className="file-icon" src={source} alt="" width={28} height={28} />
  ) : (
    <Icon name="page" size={24} />
  )
}

function matchReason(hit: SearchHit): string {
  if (hit.matchedKeyword && hit.matchedSemantic) return 'matched by wording and meaning'
  return hit.matchedKeyword ? 'matched by wording' : 'matched by meaning'
}

/** One line of the passage, starting just before the first matched word. */
function snippet(text: string, pattern: RegExp | null): string {
  // Markdown markers and line breaks are noise at this size.
  const line = text.replace(/^#+\s+/gm, '').replace(/\s+/g, ' ')
  const match = pattern ? line.search(pattern) : -1
  // A match this early is already in view.
  if (match < 24) return line
  return `…${line.slice(line.lastIndexOf(' ', match - 12) + 1)}`
}

const PROSE = /\.(txt|md|markdown|mdx|rst|org|adoc|tex|pdf|docx)$/i

/**
 * Matches any word starting with a query term, so "invoice" marks "invoices".
 *
 * Only words can be marked: a match by meaning has no literal overlap to point
 * at, which is precisely what makes it useful.
 */
function wordPattern(query: string): RegExp | null {
  // Words are only letters, digits and underscores, so need no escaping.
  const words = queryWords(query)
  return words.length === 0
    ? null
    : new RegExp(`(?<![\\p{L}\\p{N}_])((?:${words.join('|')})[\\p{L}\\p{N}_]*)`, 'giu')
}

function highlight(text: string, pattern: RegExp | null): React.ReactNode {
  if (!pattern) return text
  // split() with a capturing group puts the matches at the odd indices.
  return text
    .split(pattern)
    .map((part, index) => (index % 2 === 1 ? <mark key={index}>{part}</mark> : part))
}
