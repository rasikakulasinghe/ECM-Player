import { useEffect, useMemo, useState } from 'react'
import { flattenRecordings, refreshAfterMissing, useAppStore } from '../../state/store'
import { cleanIpcError } from '../../lib/ipcError'
import { useModalDialog } from '../../lib/useModalDialog'
import type { Recording } from '@shared/types'
import Masked from '../Masked'
import { maskForDisplay } from '../../lib/usePatientMask'
import { afterPartialAdd, idsToAdd } from '../../lib/playlistAdd'

interface Props {
  playlistId: number
  parentGroupId: number | null
  onClose: () => void
}

interface PatientGroup {
  id: string
  name: string
  recordings: Recording[]
}

/**
 * Guide §11 "Adding single recordings": find recordings by patient name, ID or
 * title, or open a patient with ▸; tick recordings (tick a patient to take all
 * of theirs); ones already in the playlist are greyed out. "Browse files on
 * disk…" adds files that aren't in the app yet.
 */
export default function AddVideosModal({ playlistId, parentGroupId, onClose }: Props): JSX.Element {
  const patients = useAppStore((s) => s.patients)
  const refreshActivePlaylist = useAppStore((s) => s.refreshActivePlaylist)
  const loadPlaylists = useAppStore((s) => s.loadPlaylists)
  const loadPatients = useAppStore((s) => s.loadPatients)
  const showToast = useAppStore((s) => s.showToast)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [inPlaylist, setInPlaylist] = useState<Set<number>>(new Set())
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialog = useModalDialog({ onClose, busy: adding, focusPanelOnOpen: false })

  // Recordings already in this playlist (anywhere in it) are shown but can't be ticked.
  const [contentsError, setContentsError] = useState(false)
  async function loadPlaylistContents(): Promise<Set<number>> {
    const detail = await window.api.playlists.getTree(playlistId)
    const ids = new Set(flattenRecordings(detail.items).map((r) => r.id))
    setInPlaylist(ids)
    setContentsError(false)
    return ids
  }
  useEffect(() => {
    loadPlaylistContents().catch(() => setContentsError(true))
  }, [playlistId])

  const groups = useMemo<PatientGroup[]>(
    () =>
      patients
        .map((p) => ({ id: p.id, name: p.name, recordings: p.assessments.flatMap((a) => a.recordings) }))
        .filter((g) => g.recordings.length > 0),
    [patients]
  )

  // Search by patient name or ID (whole patient) or by recording title.
  const q = query.trim().toLowerCase()
  const visible = useMemo<PatientGroup[]>(() => {
    if (!q) return groups
    return groups
      .map((g) => {
        if (g.name.toLowerCase().includes(q) || g.id.toLowerCase().includes(q)) return g
        return { ...g, recordings: g.recordings.filter((r) => r.fileName.toLowerCase().includes(q)) }
      })
      .filter((g) => g.recordings.length > 0)
  }, [groups, q])

  const allById = useMemo(() => new Map(groups.flatMap((g) => g.recordings.map((r) => [r.id, r] as const))), [groups])

  function toggle(id: number): void {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  /** Ticks (or unticks) every addable recording of a patient that's visible. */
  function togglePatient(g: PatientGroup): void {
    const addable = g.recordings.filter((r) => !inPlaylist.has(r.id)).map((r) => r.id)
    const allTicked = addable.length > 0 && addable.every((id) => selected.has(id))
    setSelected((prev) => {
      const next = new Set(prev)
      for (const id of addable) {
        if (allTicked) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }

  function toggleExpanded(id: string): void {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function refreshAfterAdd(): Promise<void> {
    try {
      if (useAppStore.getState().activePlaylistId === playlistId) await refreshActivePlaylist()
      else await loadPlaylists()
    } catch {
      // The inserts already succeeded; a stale view is better than reporting them as failed.
    }
  }

  async function handleAdd(): Promise<void> {
    setAdding(true)
    setError(null)
    // F85: what's in the playlist right now -- rows ticked before its contents loaded (or after
    // they failed to) must not go in twice. Without that answer nothing is added.
    const present = await loadPlaylistContents().catch(() => null)
    if (!present) {
      setAdding(false)
      setContentsError(true)
      setError('Could not check what is already in this playlist, so nothing was added. Try again.')
      return
    }
    // Insert every ticked video (one failure doesn't stop the rest), then refresh once.
    // Only rows that actually inserted get unticked, so a retry can't duplicate them.
    const { add, already } = idsToAdd(selected, present)
    const added = new Set<number>(already)
    const failures: string[] = []
    for (const id of add) {
      try {
        await window.api.playlists.addRecording(playlistId, id, parentGroupId)
        added.add(id)
      } catch (err) {
        const name = maskForDisplay(allById.get(id)?.fileName ?? `Video ${id}`)
        failures.push(`${name}: ${cleanIpcError(err) || 'unknown error'}`)
      }
    }
    await refreshAfterAdd()
    setAdding(false)
    if (failures.length === 0) {
      onClose()
      return
    }
    const next = afterPartialAdd(selected, inPlaylist, added)
    setSelected(next.selected)
    setInPlaylist(next.inPlaylist)
    const inserted = added.size - already.length
    const head = inserted > 0 ? `Added ${inserted} of ${inserted + failures.length}. ` : ''
    setError(`${head}Could not add ${failures.length === 1 ? 'this video' : `these ${failures.length} videos`} — ${failures.join('; ')}`)
  }

  /** "Browse files on disk…": pick files (Ctrl/Shift for several); they join the library and this playlist. */
  async function handleBrowse(): Promise<void> {
    setAdding(true)
    setError(null)
    try {
      const { recordings, skipped } = await window.api.library.importFiles()
      if (recordings.length === 0 && skipped.length === 0) return // dialog cancelled
      // Fresh: what's in the playlist right now (an earlier partial attempt may have added some).
      const present = await loadPlaylistContents().catch(() => inPlaylist)
      let addedCount = 0
      let alreadyCount = 0
      const failures: string[] = [...skipped]
      for (const r of recordings) {
        if (present.has(r.id)) {
          alreadyCount++
          continue
        }
        try {
          await window.api.playlists.addRecording(playlistId, r.id, parentGroupId)
          addedCount++
        } catch (err) {
          failures.push(`${maskForDisplay(r.fileName)}: ${cleanIpcError(err) || 'unknown error'}`)
        }
      }
      await Promise.allSettled([refreshAfterAdd(), loadPatients(), loadPlaylistContents()])
      // An added file may be one that was missing: its bookmark and notes show again.
      void refreshAfterMissing()
      const already = alreadyCount ? `${alreadyCount} already in this playlist` : ''
      if (failures.length === 0 && addedCount > 0) {
        showToast(`Added ${addedCount} file${addedCount === 1 ? '' : 's'} from disk${already ? ` (${already})` : ''}.`)
        onClose()
        return
      }
      setError([addedCount ? `Added ${addedCount}.` : '', already ? `${already[0].toUpperCase()}${already.slice(1)}.` : '', failures.length ? `Not added — ${failures.join('; ')}` : ''].filter(Boolean).join(' '))
    } catch (err) {
      setError(`Could not add files: ${cleanIpcError(err) || 'unknown error'}`)
    } finally {
      setAdding(false)
    }
  }

  const addCount = selected.size

  return (
    <div {...dialog.backdropProps} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 40 }}>
      <div
        {...dialog.panelProps}
        aria-busy={adding}
        style={{ outline: 'none', width: 560, maxHeight: '80%', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
          <h2 id={dialog.titleId} style={{ flex: 1, margin: 0, fontSize: 17, fontWeight: 600 }}>
            Add videos
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} disabled={adding} aria-label="Close">
            &#10005;
          </button>
        </div>
        <div style={{ padding: '12px 16px' }}>
          <input
            autoFocus
            value={query}
            disabled={adding}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Patient name, ID or title…"
            aria-label="Find recordings"
            style={{ width: '100%', boxSizing: 'border-box', height: 40, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 14, outline: 'none' }}
          />
        </div>
        <div style={{ flex: 1, overflow: 'auto', padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 2 }}>
          {visible.length === 0 ? (
            <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)', fontSize: 14 }}>No recordings found.</div>
          ) : (
            visible.map((g) => {
              const open = !!q || expanded.has(g.id)
              const addable = g.recordings.filter((r) => !inPlaylist.has(r.id))
              const tickedCount = addable.filter((r) => selected.has(r.id)).length
              return (
                <div key={g.id}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 6px', borderRadius: 6 }}>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-expanded={open}
                      aria-label={`${open ? 'Close' : 'Open'} ${maskForDisplay(g.name)}`}
                      onClick={() => toggleExpanded(g.id)}
                      disabled={!!q}
                      style={{ width: 24, height: 24, fontSize: 12 }}
                    >
                      {open ? '▾' : '▸'}
                    </button>
                    <input
                      type="checkbox"
                      aria-label={`Tick all of ${maskForDisplay(g.name)}`}
                      checked={addable.length > 0 && tickedCount === addable.length}
                      ref={(el) => {
                        if (el) el.indeterminate = tickedCount > 0 && tickedCount < addable.length
                      }}
                      disabled={adding || addable.length === 0}
                      onChange={() => togglePatient(g)}
                    />
                    <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{g.name}</span>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {g.recordings.length} recording{g.recordings.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  {open
                    ? g.recordings.map((recording) => {
                        const already = inPlaylist.has(recording.id)
                        return (
                          <label
                            key={recording.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 10,
                              padding: '6px 10px 6px 40px',
                              borderRadius: 6,
                              cursor: already ? 'default' : 'pointer',
                              opacity: already ? 0.5 : 1,
                              background: selected.has(recording.id) ? 'rgba(47,163,191,.14)' : 'transparent'
                            }}
                          >
                            <input type="checkbox" checked={already || selected.has(recording.id)} disabled={adding || already} onChange={() => toggle(recording.id)} />
                            <div style={{ minWidth: 0, flex: 1, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              <Masked text={recording.fileName} />
                            </div>
                            {already ? <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Already in playlist</span> : null}
                          </label>
                        )
                      })
                    : null}
                </div>
              )
            })
          )}
        </div>
        {contentsError ? (
          <div role="alert" style={{ padding: '10px 16px', color: 'var(--danger-text)', fontSize: 13, borderTop: '1px solid var(--border)' }}>
            Couldn&rsquo;t read this playlist, so recordings already in it aren&rsquo;t marked.
          </div>
        ) : null}
        {error ? (
          <div role="alert" style={{ padding: '10px 16px', color: 'var(--danger-text)', fontSize: 13, borderTop: '1px solid var(--border)' }}>
            {maskForDisplay(error)}
          </div>
        ) : null}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 14, borderTop: '1px solid var(--border)' }}>
          <button type="button" className="btn" onClick={() => void handleBrowse()} disabled={adding}>
            Browse files on disk…
          </button>
          <div style={{ flex: 1 }} />
          <button type="button" className="btn" onClick={onClose} disabled={adding}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={addCount === 0 || adding} onClick={() => void handleAdd()}>
            {adding ? 'Adding…' : `Add ${addCount || ''} video${addCount === 1 ? '' : 's'}`.trim()}
          </button>
        </div>
      </div>
    </div>
  )
}
