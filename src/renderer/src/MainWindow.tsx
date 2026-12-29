import { useCallback, useEffect, useRef, useState } from 'react'
import {
  HOTKEY_CHOICES,
  type FolderSummary,
  type IndexSummary,
  type Settings
} from '../../shared/settings'
import type { WorkerEvent } from '../../shared/worker-protocol'
import { Icon, type IconName } from './Icon'
import { StatusLine, toStatus, type Status } from './status'

type View = 'folders' | 'settings'

const VIEWS: { id: View; label: string; icon: IconName }[] = [
  { id: 'folders', label: 'Folders', icon: 'folder' },
  { id: 'settings', label: 'Settings', icon: 'settings' }
]

/** Counts are re-read this often during a run; progress events are far denser. */
const REFRESH_INTERVAL_MS = 1000

/** "Control+Alt+Space" is Electron's spelling, not what is printed on the key. */
const keyLabel = (accelerator: string): string =>
  accelerator.replace('Control', 'Ctrl').replaceAll('+', ' + ')

export function MainWindow(): React.JSX.Element {
  const [view, setView] = useState<View>('folders')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [summary, setSummary] = useState<IndexSummary | null>(null)
  const [status, setStatus] = useState<Status | null>(null)
  const [version, setVersion] = useState('')
  const lastRefresh = useRef(0)

  const refresh = useCallback(async () => {
    lastRefresh.current = Date.now()
    setSettings(await window.trove.settings.get())
    try {
      setSummary(await window.trove.index.stats())
    } catch {
      // The worker may still be starting; the next event will refresh this.
    }
  }, [])

  useEffect(() => {
    void refresh()
    void window.trove.app.getVersion().then(setVersion)

    return window.trove.index.onProgress((event: WorkerEvent) => {
      // Our own refresh answers with this; reacting to it would loop.
      if (event.type === 'stats') return

      const next = toStatus(event)
      if (next) setStatus(next)
      if (event.type !== 'progress' || Date.now() - lastRefresh.current > REFRESH_INTERVAL_MS) {
        void refresh()
      }
    })
  }, [refresh])

  // Opened from the tray, this window has missed every event so far. Counts
  // arriving means the worker is up; a run in progress reports itself at once.
  const current: Status =
    status ??
    (summary
      ? { text: 'Ready', tone: 'normal', busy: false }
      : { text: 'Starting', tone: 'normal', busy: true })

  const update = async (patch: Partial<Settings>): Promise<void> => {
    setSettings(await window.trove.settings.update(patch))
  }

  const addFolder = async (): Promise<void> => {
    if (await window.trove.index.chooseFolder()) await refresh()
  }

  const removeFolder = async (folder: string): Promise<void> => {
    await window.trove.index.removeFolder(folder)
    await refresh()
  }

  return (
    <div className="window">
      <header className="titlebar">
        <Mark />
        <span className="wordmark">Trove</span>
        <div className="status-pill">
          <StatusLine status={current} />
        </div>
      </header>

      <nav className="rail" aria-label="Sections">
        {VIEWS.map(({ id, label, icon }) => (
          <button
            key={id}
            type="button"
            aria-current={view === id ? 'page' : undefined}
            onClick={() => setView(id)}
          >
            <Icon name={icon} size={22} />
            {label}
          </button>
        ))}
        <span className="rail-foot dim">{version && `Version ${version}`}</span>
      </nav>

      <main>
        {settings && view === 'folders' && (
          <Folders
            settings={settings}
            summary={summary}
            busy={current.busy}
            onAdd={() => void addFolder()}
            onRemove={(folder) => void removeFolder(folder)}
            onFinish={() => void update({ onboarded: true })}
          />
        )}
        {settings && view === 'settings' && (
          <Preferences
            settings={settings}
            busy={current.busy}
            onUpdate={(patch) => void update(patch)}
          />
        )}
      </main>
    </div>
  )
}

interface FoldersProps {
  settings: Settings
  summary: IndexSummary | null
  busy: boolean
  onAdd: () => void
  onRemove: (folder: string) => void
  onFinish: () => void
}

function Folders({
  settings,
  summary,
  busy,
  onAdd,
  onRemove,
  onFinish
}: FoldersProps): React.JSX.Element {
  const hasFolders = settings.folders.length > 0
  const searchable = (summary?.embeddedChunks ?? 0) > 0

  return (
    <>
      <div className="toolbar">
        <h1>Folders</h1>
        {hasFolders && (
          <>
            <button
              className="icon-button"
              type="button"
              title="Scan for changes"
              aria-label="Scan for changes"
              disabled={busy}
              onClick={() => void window.trove.index.start()}
            >
              <Icon name="refresh" />
            </button>
            <button className="button" type="button" onClick={onAdd}>
              <Icon name="add" /> Add folder
            </button>
            <button
              className="button button--primary"
              type="button"
              onClick={() => window.trove.overlay.show()}
            >
              <Icon name="search" /> Search
            </button>
          </>
        )}
      </div>

      {!settings.onboarded && hasFolders && (searchable || busy) && (
        <div className="notice">
          <p>
            {searchable ? (
              <>
                You’re set. Press <kbd>{keyLabel(settings.hotkey)}</kbd> in any app to search.
              </>
            ) : (
              'Trove is learning your files. You can close this window and it will carry on.'
            )}
          </p>
          {searchable && (
            <button className="button" type="button" onClick={onFinish}>
              Got it
            </button>
          )}
        </div>
      )}

      {hasFolders ? (
        <table className="folders">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col" className="number">
                Files
              </th>
              <th scope="col" className="number">
                Passages
              </th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {settings.folders.map((path) => (
              <FolderRow
                key={path}
                path={path}
                stats={summary?.folders.find((folder) => folder.path === path)}
                busy={busy}
                onRemove={() => onRemove(path)}
              />
            ))}
          </tbody>
        </table>
      ) : (
        <div className="welcome">
          <Icon name="folder" size={44} />
          <h2>Choose a folder to search</h2>
          <p>
            Trove reads the documents, notes and code inside it, then finds passages by what they
            mean. Everything stays on this computer.
          </p>
          <button className="button button--primary" type="button" onClick={onAdd}>
            <Icon name="add" /> Add folder
          </button>
          <p className="dim">The first run downloads a 22 MB language model, once.</p>
        </div>
      )}
    </>
  )
}

function FolderRow({
  path,
  stats,
  busy,
  onRemove
}: {
  path: string
  stats: FolderSummary | undefined
  busy: boolean
  onRemove: () => void
}): React.JSX.Element {
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path

  return (
    <tr>
      <td>
        <div className="folder">
          <Icon name="folder" size={20} />
          <div>
            <div className="folder-name">{name}</div>
            <div className="dim path" title={path}>
              <bdi>{path}</bdi>
            </div>
          </div>
        </div>
      </td>
      <td className="number">{stats?.files.toLocaleString() ?? '–'}</td>
      <td className="number">{stats?.chunks.toLocaleString() ?? '–'}</td>
      <td>
        <FolderStatus stats={stats} busy={busy} />
      </td>
      <td className="actions">
        <button
          className="icon-button"
          type="button"
          title="Open in File Explorer"
          aria-label={`Open ${name} in File Explorer`}
          onClick={() => void window.trove.index.openFolder(path)}
        >
          <Icon name="openFolder" />
        </button>
        <button
          className="icon-button"
          type="button"
          title="Stop searching this folder"
          aria-label={`Stop searching ${name}`}
          onClick={onRemove}
        >
          <Icon name="remove" />
        </button>
      </td>
    </tr>
  )
}

function FolderStatus({
  stats,
  busy
}: {
  stats: FolderSummary | undefined
  busy: boolean
}): React.JSX.Element {
  if (!stats) return <span className="dim">Checking</span>

  if (!stats.available) {
    return (
      <span className="warn" title="Its files stay searchable from the last time it was available.">
        <Icon name="warning" size={14} /> Not connected
      </span>
    )
  }

  if (stats.embeddedChunks < stats.chunks) {
    const fraction = stats.embeddedChunks / stats.chunks
    return busy ? (
      <span className="learning">
        <progress aria-label="Learning this folder" value={fraction} />
        {Math.floor(fraction * 100)}%
      </span>
    ) : (
      <span className="dim">Paused at {Math.floor(fraction * 100)}%</span>
    )
  }

  if (stats.files === 0) return <span className="dim">{busy ? 'Waiting' : 'No readable files'}</span>

  return stats.failedFiles > 0 ? (
    <span title="Usually password-protected or damaged files.">
      Ready, {stats.failedFiles.toLocaleString()} unreadable
    </span>
  ) : (
    <span>Ready</span>
  )
}

function Preferences({
  settings,
  busy,
  onUpdate
}: {
  settings: Settings
  busy: boolean
  onUpdate: (patch: Partial<Settings>) => void
}): React.JSX.Element {
  return (
    <>
      <div className="toolbar">
        <h1>Settings</h1>
      </div>

      <div className="setting">
        <div>
          <label htmlFor="hotkey">Search shortcut</label>
          <p className="dim">
            Opens search from any app. If another app already uses it, Trove picks the next free one
            and shows it in the tray menu.
          </p>
        </div>
        <select
          id="hotkey"
          value={settings.hotkey}
          onChange={(event) => onUpdate({ hotkey: event.target.value })}
        >
          {HOTKEY_CHOICES.map((choice) => (
            <option key={choice} value={choice}>
              {keyLabel(choice)}
            </option>
          ))}
        </select>
      </div>

      <div className="setting">
        <div>
          <h2>Rebuild the index</h2>
          <p className="dim">
            Trove picks up changes on its own. Rebuild only if results look wrong. Search by wording
            keeps working while it runs.
          </p>
        </div>
        <button
          className="button"
          type="button"
          disabled={busy || settings.folders.length === 0}
          onClick={() => void window.trove.index.rebuild()}
        >
          Rebuild
        </button>
      </div>
    </>
  )
}

/** The app icon's magnifier, without its tile. */
function Mark(): React.JSX.Element {
  return (
    <svg className="mark" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <circle cx="9" cy="9" r="6.5" fill="none" stroke="currentColor" strokeWidth="2.5" />
      <path d="m14 14 5.5 5.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}
