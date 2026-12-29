import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { IndexSummary } from '../../shared/settings'
import type { SearchHit, WorkerEvent } from '../../shared/worker-protocol'
import { Icon } from './Icon'
import { optionId, Results } from './Results'
import { StatusLine, toStatus, type Status } from './status'

/** Long enough to skip most intermediate keystrokes, short enough to feel live. */
const SEARCH_DEBOUNCE_MS = 120

interface Found {
  query: string
  hits: SearchHit[]
  icons: Record<string, string>
  /** The search itself broke, as opposed to finding nothing. */
  failed: boolean
}

export function App(): React.JSX.Element {
  const [query, setQuery] = useState('')
  /** Null until the first answer, so typing never flashes "no matches". */
  const [found, setFound] = useState<Found | null>(null)
  const [selected, setSelected] = useState(0)
  const [status, setStatus] = useState<Status | null>(null)
  const [indexed, setIndexed] = useState<IndexSummary | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  /** Guards against an earlier, slower search overwriting a later one. */
  const latestSearch = useRef(0)

  // The window is hidden rather than destroyed between invocations, so focus
  // has to be re-taken every time it is shown.
  useEffect(() => {
    const onShown = (): void => {
      inputRef.current?.focus()
      inputRef.current?.select()
    }

    onShown()
    return window.trove.overlay.onShown(onShown)
  }, [])

  const refreshStats = useCallback(async () => {
    try {
      setIndexed(await window.trove.index.stats())
    } catch {
      // Worker still starting; a later event will refresh this.
    }
  }, [])

  useEffect(() => {
    void refreshStats()
    return window.trove.index.onProgress((event: WorkerEvent) => {
      const next = toStatus(event)
      if (next) setStatus(next)
      if (event.type === 'done' || event.type === 'error' || event.type === 'model-ready') {
        void refreshStats()
      }
    })
  }, [refreshStats])

  // Debounced search-as-you-type.
  useEffect(() => {
    const trimmed = query.trim()
    const token = ++latestSearch.current

    if (trimmed.length === 0) {
      setFound(null)
      return
    }

    const timer = setTimeout(async () => {
      let next: Found
      try {
        const { hits, icons } = await window.trove.search.query(trimmed, 20)
        next = { query: trimmed, hits, icons, failed: false }
      } catch {
        next = { query: trimmed, hits: [], icons: {}, failed: true }
      }
      // A slower earlier request must not clobber a newer result set.
      if (token !== latestSearch.current) return
      setFound(next)
      setSelected(0)
    }, SEARCH_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [query])

  // Size the window to whatever the content actually is, rather than trying to
  // predict it from result counts and CSS.
  useLayoutEffect(() => {
    const element = contentRef.current
    if (!element) return

    const observer = new ResizeObserver(() => {
      window.trove.overlay.resize(element.offsetHeight)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const hits = found?.hits ?? []

  const activate = useCallback((hit: SearchHit | undefined, reveal: boolean) => {
    if (!hit) return
    void (reveal ? window.trove.search.reveal(hit.filePath) : window.trove.search.open(hit.filePath))
    window.trove.overlay.hide()
  }, [])

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    const control = event.ctrlKey || event.metaKey
    switch (event.key) {
      case 'ArrowDown':
        setSelected((current) => Math.min(current + 1, Math.max(0, hits.length - 1)))
        break
      case 'ArrowUp':
        setSelected((current) => Math.max(current - 1, 0))
        break
      case 'Enter':
        activate(hits[selected], control)
        break
      case 'o':
        if (!control) return
        void window.trove.index.chooseFolder()
        break
      default:
        return
    }
    event.preventDefault()
  }

  return (
    <div
      className="overlay"
      ref={contentRef}
      onKeyDown={(event) => {
        if (event.key === 'Escape') window.trove.overlay.hide()
      }}
    >
      <div className="search">
        <Icon name="search" size={20} />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label="Search your files"
          aria-expanded={hits.length > 0}
          aria-controls="results"
          aria-activedescendant={hits.length > 0 ? optionId(selected) : undefined}
          placeholder="Describe what you remember"
          value={query}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleKeyDown}
        />
        <button
          className="icon-button"
          type="button"
          title="Folders and settings"
          aria-label="Folders and settings"
          onClick={() => void window.trove.settings.open()}
        >
          <Icon name="settings" />
        </button>
      </div>

      {found && hits.length > 0 && (
        <Results
          hits={hits}
          icons={found.icons}
          query={found.query}
          selected={selected}
          onSelect={setSelected}
          onActivate={activate}
        />
      )}

      {found && hits.length === 0 && <Empty found={found} indexed={indexed} />}

      <footer className="overlay-foot">
        {status && <StatusLine status={status} />}
        {hits.length > 0 && (
          <div className="keys">
            <kbd>Enter</kbd> Open
            <kbd>Ctrl Enter</kbd> Show in folder
          </div>
        )}
      </footer>
    </div>
  )
}

/** Each way of finding nothing needs different advice. */
function Empty({
  found,
  indexed
}: {
  found: Found
  indexed: IndexSummary | null
}): React.JSX.Element {
  if (found.failed) {
    return (
      <div className="empty">
        <p>Search has stopped working.</p>
        <p className="dim">Quit Trove from the tray icon, then open it again.</p>
      </div>
    )
  }

  if ((indexed?.chunks ?? 0) === 0) {
    return (
      <div className="empty">
        <p>There are no files to search yet.</p>
        <button
          className="button"
          type="button"
          onClick={() => void window.trove.index.chooseFolder()}
        >
          <Icon name="add" /> Add folder
        </button>
      </div>
    )
  }

  const learning = indexed !== null && indexed.embeddedChunks < indexed.chunks
  return (
    <div className="empty">
      <p>Nothing matches “{found.query}”.</p>
      <p className="dim">
        {learning
          ? 'Trove is still learning your files, so this may turn up shortly.'
          : 'Try describing it another way, or check that its folder is indexed.'}
      </p>
    </div>
  )
}
