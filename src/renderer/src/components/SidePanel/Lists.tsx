import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../../state/store'
import PlaylistTree from '../Playlists/PlaylistTree'
import AddVideosModal from '../Playlists/AddVideosModal'
import NewFromFolderDialog from '../Playlists/NewFromFolderDialog'
import { RECORDING_DRAG_TYPE } from '../../lib/dragTypes'
import { cleanIpcError } from '../../lib/ipcError'
import { reportFailure } from '../../lib/reportFailure'
import { maskForDisplay } from '../../lib/usePatientMask'
import Masked from '../Masked'
import { activateOnKey } from '../../lib/activateOnKey'
import { isTypingTarget } from '../../lib/isTypingTarget'
import { flattenRecordings } from '../../state/store'

const SELECTED = { border: '1px solid var(--accent)', color: 'var(--accent-light)' }

export default function Lists(): JSX.Element {
  const playlists = useAppStore((s) => s.playlists)
  const loadPlaylists = useAppStore((s) => s.loadPlaylists)
  const createPlaylist = useAppStore((s) => s.createPlaylist)
  const requestDeletePlaylist = useAppStore((s) => s.requestDeletePlaylist)
  const addRecordingToPlaylist = useAppStore((s) => s.addRecordingToPlaylist)
  const showToast = useAppStore((s) => s.showToast)
  const activePlaylistId = useAppStore((s) => s.activePlaylistId)
  const selectPlaylist = useAppStore((s) => s.selectPlaylist)
  const playlistDetail = useAppStore((s) => s.playlistDetail)
  const startPlayAll = useAppStore((s) => s.startPlayAll)
  const addCurrentRecordingToActivePlaylist = useAppStore((s) => s.addCurrentRecordingToActivePlaylist)
  const selectedRecording = useAppStore((s) => s.selectedRecording)

  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const createCancelledRef = useRef(false)
  function startCreating(): void {
    createCancelledRef.current = false
    setCreating(true)
  }
  // The group to add to (null: the playlist's root), or 'none' while the dialog is closed.
  const [addVideosTarget, setAddVideosTarget] = useState<number | null | 'none'>('none')
  const [newFromFolderPath, setNewFromFolderPath] = useState<string | null>(null)
  const [sort, setSort] = useState<'az' | 'newest'>(() => {
    try {
      return localStorage.getItem('ecm.listsSort') === 'newest' ? 'newest' : 'az'
    } catch {
      return 'az'
    }
  })
  const [dropTargetId, setDropTargetId] = useState<number | null>(null)
  const sorted = useMemo(
    () =>
      [...playlists].sort((a, b) =>
        sort === 'az' ? a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }) : b.createdAt.localeCompare(a.createdAt)
      ),
    [playlists, sort]
  )
  function chooseSort(next: 'az' | 'newest'): void {
    setSort(next)
    try {
      localStorage.setItem('ecm.listsSort', next)
    } catch {
      // Per-viewer convenience only.
    }
  }
  async function dropRecording(e: React.DragEvent, playlistId: number, playlistName: string): Promise<void> {
    setDropTargetId(null)
    const id = Number(e.dataTransfer.getData(RECORDING_DRAG_TYPE))
    if (!id) return
    e.preventDefault()
    const name = maskForDisplay(playlistName)
    try {
      // Dropping the same thumbnail twice shouldn't quietly add a second copy.
      const detail = await window.api.playlists.getTree(playlistId)
      if (flattenRecordings(detail.items).some((r) => r.id === id)) {
        showToast(`Already in "${name}".`)
        return
      }
      await addRecordingToPlaylist(playlistId, id, null)
      showToast(`Added to "${name}".`)
    } catch (err) {
      showToast(`Could not add it: ${cleanIpcError(err) || 'unknown error'}`)
    }
  }
  // A drag that ends anywhere (dropped elsewhere, Esc) clears the highlight.
  useEffect(() => {
    const clear = (): void => setDropTargetId(null)
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
    }
  }, [])

  useEffect(() => {
    void loadPlaylists()
  }, [loadPlaylists])

  async function handleCreate(): Promise<void> {
    const name = newName.trim() || 'New playlist'
    try {
      const playlist = await createPlaylist(name)
      setCreating(false)
      setNewName('')
      reportFailure(selectPlaylist(playlist.id))
    } catch (err) {
      showToast(cleanIpcError(err) || 'Could not create the playlist.', 4000)
    }
  }

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      onKeyDown={(e) => {
        // F88: Delete deletes the selected playlist here too (guide §11), unless typing or a tree item has it.
        if (e.key !== 'Delete' || e.defaultPrevented || !playlistDetail || isTypingTarget(e.target, e.key)) return
        e.preventDefault()
        requestDeletePlaylist(playlistDetail.id)
      }}
    >
      <div style={{ padding: '14px 14px 10px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1, fontSize: 18, fontWeight: 600 }}>Lists</div>
        <div role="group" aria-label="Sort playlists" style={{ display: 'flex', gap: 4 }}>
          <button type="button" className="btn" aria-pressed={sort === 'az'} style={{ height: 26, padding: '0 8px', fontSize: 12, ...(sort === 'az' ? SELECTED : {}) }} onClick={() => chooseSort('az')}>
            A–Z
          </button>
          <button type="button" className="btn" aria-pressed={sort === 'newest'} style={{ height: 26, padding: '0 8px', fontSize: 12, ...(sort === 'newest' ? SELECTED : {}) }} onClick={() => chooseSort('newest')}>
            Newest first
          </button>
        </div>
      </div>

      <div style={{ padding: '0 14px 10px 16px', display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflow: 'auto' }}>
        {sorted.map((p) => (
          <div
            key={p.id}
            role="button"
            tabIndex={0}
            onClick={() => void selectPlaylist(p.id)}
            onKeyDown={(e) => activateOnKey(e, () => void selectPlaylist(p.id))}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(RECORDING_DRAG_TYPE)) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'copy'
              if (dropTargetId !== p.id) setDropTargetId(p.id)
            }}
            onDragLeave={(e) => {
              // Moving over the row's own text isn't leaving the row.
              if (e.currentTarget.contains(e.relatedTarget as Node)) return
              setDropTargetId((cur) => (cur === p.id ? null : cur))
            }}
            onDrop={(e) => void dropRecording(e, p.id, p.name)}
            title={`${maskForDisplay(p.name)} — drag a thumbnail here to add it`}
            style={{
              outline: dropTargetId === p.id ? '2px dashed var(--accent)' : 'none',
              padding: '8px 10px',
              borderRadius: 6,
              cursor: 'pointer',
              background: activePlaylistId === p.id ? 'rgba(47,163,191,.18)' : 'transparent',
              display: 'flex',
              justifyContent: 'space-between',
              gap: 8
            }}
          >
            <span style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><Masked text={p.name} /></span>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', flex: 'none' }}>{p.itemCount}</span>
          </div>
        ))}
        {playlists.length === 0 ? <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No playlists yet.</div> : null}
      </div>

      {creating ? (
        <div style={{ padding: '0 14px 10px 16px' }}>
          <input
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onBlur={() => {
              if (!createCancelledRef.current) void handleCreate()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                // F77: Escape removes the field, and that blur must not create "New playlist".
                e.stopPropagation()
                createCancelledRef.current = true
                setCreating(false)
                setNewName('')
              }
            }}
            placeholder="Playlist name"
            style={{ width: '100%', boxSizing: 'border-box', height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid var(--accent)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 14 }}
          />
        </div>
      ) : null}

      <div style={{ flex: 1, overflow: 'auto', padding: '0 10px 10px', borderTop: '1px solid var(--border)' }}>
        {!playlistDetail ? (
          <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)', textAlign: 'center' }}>Pick a playlist above.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8 }}>
            <button type="button" className="btn btn-primary" disabled={playlistDetail.itemCount === 0} onClick={() => reportFailure(startPlayAll(playlistDetail.id), 'Could not play the playlist.')}>
              ▶ Play all
            </button>
            <PlaylistTree items={playlistDetail.items} onAddVideos={(groupId) => setAddVideosTarget(groupId)} />
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderTop: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="icon-btn" title="New playlist" aria-label="New playlist" onClick={startCreating}>
            +
          </button>
          <button type="button"
            className="icon-btn"
            title="New playlist from folder"
            aria-label="New playlist from folder"
            onClick={() => {
              // Same preview + create/link flow as the Playlists tab (with its rollback on failure).
              reportFailure(
                window.api.playlists.selectFolder().then((folder) => {
                  if (folder) setNewFromFolderPath(folder)
                }),
                'Could not open the folder picker.'
              )
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            </svg>
          </button>
          <button type="button"
            className="icon-btn"
            title="Delete playlist (Del)"
            aria-label="Delete playlist (Del)"
            disabled={!playlistDetail}
            onClick={() => playlistDetail && requestDeletePlaylist(playlistDetail.id)}
          >
            🗑
          </button>
          <button type="button"
            className="btn"
            style={{ flex: 1 }}
            disabled={!selectedRecording}
            title="Add current video to this playlist (P)"
            onClick={() => reportFailure(addCurrentRecordingToActivePlaylist(), 'Could not add it to the playlist.')}
          >
            + Add current video
          </button>
        </div>
      </div>

      {addVideosTarget !== 'none' && playlistDetail ? (
        <AddVideosModal playlistId={playlistDetail.id} parentGroupId={addVideosTarget} onClose={() => setAddVideosTarget('none')} />
      ) : null}

      {newFromFolderPath ? <NewFromFolderDialog initialFolderPath={newFromFolderPath} onClose={() => setNewFromFolderPath(null)} /> : null}
    </div>
  )
}
