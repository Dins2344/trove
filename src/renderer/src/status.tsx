import { Icon } from './Icon'
import type { WorkerEvent } from '../../shared/worker-protocol'

export interface Status {
  text: string
  tone: 'normal' | 'error'
  busy: boolean
  /** 0-1 while the end is known; absent while busy means "still counting". */
  progress?: number
  /** Set while there is a run the user can cancel. */
  requestId?: string
}

/** Turns a worker event into a single line a person can read at a glance. */
export function toStatus(event: WorkerEvent): Status | null {
  switch (event.type) {
    case 'model-download':
      return {
        text: 'Downloading language model',
        tone: 'normal',
        busy: true,
        progress: event.percent === null ? undefined : event.percent / 100
      }

    case 'model-ready':
      return { text: 'Ready', tone: 'normal', busy: false }

    case 'progress': {
      const { counters, phase, requestId } = event
      const base = { tone: 'normal', busy: true, requestId } as const
      if (phase === 'embedding') {
        const total = counters.chunksEmbedded + counters.chunksPending
        return {
          ...base,
          text: `Learning ${counters.chunksEmbedded.toLocaleString()} of ${total.toLocaleString()} passages`,
          progress: total > 0 ? counters.chunksEmbedded / total : undefined
        }
      }
      if (phase === 'pruning') return { ...base, text: 'Removing deleted files' }
      return { ...base, text: `Scanning ${counters.filesSeen.toLocaleString()} files` }
    }

    case 'done': {
      if (event.cancelled) return { text: 'Indexing cancelled', tone: 'normal', busy: false }
      const changed = event.counters.filesIndexed
      return {
        text:
          changed === 0
            ? 'Up to date'
            : `Indexed ${changed.toLocaleString()} ${changed === 1 ? 'file' : 'files'} in ${(event.elapsedMs / 1000).toFixed(1)}s`,
        tone: 'normal',
        busy: false
      }
    }

    case 'error':
      return { text: event.message, tone: 'error', busy: false }

    default:
      return null
  }
}

export function StatusLine({ status }: { status: Status }): React.JSX.Element {
  return (
    <div className={`status ${status.tone === 'error' ? 'status--error' : ''}`}>
      {status.tone === 'error' && <Icon name="warning" size={14} />}
      <span className="status-text" role="status" title={status.text}>
        {status.text}
      </span>
      {status.busy && <progress aria-label={status.text} value={status.progress} />}
      {status.busy && status.requestId && (
        <button
          className="icon-button"
          type="button"
          title="Cancel indexing"
          aria-label="Cancel indexing"
          onClick={() => window.trove.index.cancel(status.requestId as string)}
        >
          <Icon name="cancel" size={12} />
        </button>
      )}
    </div>
  )
}
