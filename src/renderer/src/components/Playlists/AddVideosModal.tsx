import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../../state/store'
import { trapTabKey } from '../../lib/trapTabKey'
import { useKeepFocusWhileBusy } from '../../lib/useKeepFocusWhileBusy'
import type { Recording } from '@shared/types'

interface Props {
  playlistId: number
  parentGroupId: number | null
  onClose: () => void
}

export default function AddVideosModal({ playlistId, parentGroupId, onClose }: Props): JSX.Element {
  const patients = useAppStore((s) => s.patients)
  const refreshActivePlaylist = useAppStore((s) => s.refreshActivePlaylist)
  const loadPlaylists = useAppStore((s) => s.loadPlaylists)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  useKeepFocusWhileBusy(dialogRef, adding)

  // Restore focus to whatever had it before this dialog opened (a keyboard
  // or screen-reader user otherwise loses focus to a removed node on close).
  // Captured during the first render: an `autoFocus` child takes focus during
  // commit, before any effect could read the original element.
  const [previouslyFocused] = useState(() => document.activeElement as HTMLElement | null)
  useEffect(() => {
    return () => previouslyFocused?.focus()
  }, [])

  const allRecordings = useMemo(() => {
    const out: { recording: Recording; patientName: string }[] = []
    for (const p of patients) {
      for (const a of p.assessments) {
        for (const r of a.recordings) out.push({ recording: r, patientName: p.name })
      }
    }
    return out
  }, [patients])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allRecordings
    return allRecordings.filter((r) => r.recording.fileName.toLowerCase().includes(q) || r.patientName.toLowerCase().includes(q))
  }, [allRecordings, query])

  function toggle(id: number): void {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function handleAdd(): Promise<void> {
    setAdding(true)
    setError(null)
    // Insert every ticked video (one failure doesn't stop the rest), then refresh once.
    // Only rows that actually inserted get unticked, so a retry can't duplicate them.
    const added = new Set<number>()
    const failures: string[] = []
    for (const id of selected) {
      try {
        await window.api.playlists.addRecording(playlistId, id, parentGroupId)
        added.add(id)
      } catch (err) {
        const name = allRecordings.find((r) => r.recording.id === id)?.recording.fileName ?? `Video ${id}`
        failures.push(`${name}: ${cleanIpcError(err)}`)
      }
    }
    try {
      if (useAppStore.getState().activePlaylistId === playlistId) await refreshActivePlaylist()
      else await loadPlaylists()
    } catch {
      // The inserts above already succeeded; a stale view is better than reporting them as failed.
    }
    setAdding(false)
    if (failures.length === 0) {
      onClose()
      return
    }
    setSelected((prev) => new Set([...prev].filter((id) => !added.has(id))))
    const head = added.size > 0 ? `Added ${added.size} of ${added.size + failures.length}. ` : ''
    setError(`${head}Could not add ${failures.length === 1 ? 'this video' : `these ${failures.length} videos`} — ${failures.join('; ')}`)
  }


  return (
    <div
      onMouseDown={(e) => {
        // A press on the backdrop itself keeps focus in the dialog (otherwise it lands on <body>).
        if (e.target === e.currentTarget) e.preventDefault()
      }}
      onClick={() => !adding && onClose()}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 40 }}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={adding}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          trapTabKey(e)
          if (e.key !== 'Escape') return
          // Keep App.tsx's window-level Escape handler from also acting on this press.
          e.stopPropagation()
          if (!adding) onClose()
        }}
        style={{ outline: 'none', width: 520, maxHeight: '80%', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
          <h2 id={titleId} style={{ flex: 1, margin: 0, fontSize: 17, fontWeight: 600 }}>Add videos</h2>
          <button className="icon-btn" onClick={onClose} disabled={adding} aria-label="Close">
            &#10005;
          </button>
        </div>
        <div style={{ padding: '12px 16px' }}>
          <input
            autoFocus
            value={query}
            disabled={adding}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by file or patient name…"
            style={{ width: '100%', boxSizing: 'border-box', height: 40, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 14, outline: 'none' }}
          />
        </div>
        <div style={{ flex: 1, overflow: 'auto', padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 14 }}>No recordings found.</div>
          ) : (
            filtered.map(({ recording, patientName }) => (
              <label
                key={recording.id}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 6, cursor: 'pointer', background: selected.has(recording.id) ? 'rgba(47,163,191,.14)' : 'transparent' }}
              >
                <input type="checkbox" checked={selected.has(recording.id)} disabled={adding} onChange={() => toggle(recording.id)} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{recording.fileName}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{patientName}</div>
                </div>
              </label>
            ))
          )}
        </div>
        {error ? (
          <div role="alert" style={{ padding: '10px 16px', color: 'var(--danger-text)', fontSize: 13, borderTop: '1px solid var(--border)' }}>
            {error}
          </div>
        ) : null}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: 14, borderTop: '1px solid var(--border)' }}>
          <button className="btn" onClick={onClose} disabled={adding}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={selected.size === 0 || adding} onClick={() => void handleAdd()}>
            {adding ? 'Adding…' : `Add ${selected.size || ''} video${selected.size === 1 ? '' : 's'}`.trim()}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Electron wraps main-process errors as "Error invoking remote method 'x': Error: msg" -- keep just "msg". */
function cleanIpcError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err)
  return raw.replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/, '') || 'unknown error'
}
