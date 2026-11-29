import { useEffect, useState } from 'react'
import { useAppStore } from '../../state/store'
import PlaylistTree from '../Playlists/PlaylistTree'
import AddVideosModal from '../Playlists/AddVideosModal'
import NewFromFolderDialog from '../Playlists/NewFromFolderDialog'

export default function Lists(): JSX.Element {
  const playlists = useAppStore((s) => s.playlists)
  const loadPlaylists = useAppStore((s) => s.loadPlaylists)
  const createPlaylist = useAppStore((s) => s.createPlaylist)
  const removePlaylist = useAppStore((s) => s.removePlaylist)
  const activePlaylistId = useAppStore((s) => s.activePlaylistId)
  const selectPlaylist = useAppStore((s) => s.selectPlaylist)
  const playlistDetail = useAppStore((s) => s.playlistDetail)
  const startPlayAll = useAppStore((s) => s.startPlayAll)
  const addCurrentRecordingToActivePlaylist = useAppStore((s) => s.addCurrentRecordingToActivePlaylist)
  const selectedRecording = useAppStore((s) => s.selectedRecording)

  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [addVideosOpen, setAddVideosOpen] = useState(false)
  const [newFromFolderPath, setNewFromFolderPath] = useState<string | null>(null)

  useEffect(() => {
    void loadPlaylists()
  }, [loadPlaylists])

  async function handleCreate(): Promise<void> {
    const name = newName.trim() || 'New playlist'
    const playlist = await createPlaylist(name)
    setCreating(false)
    setNewName('')
    void selectPlaylist(playlist.id)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '14px 14px 10px 16px', fontSize: 18, fontWeight: 600 }}>Lists</div>

      <div style={{ padding: '0 14px 10px 16px', display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflow: 'auto' }}>
        {playlists.map((p) => (
          <div
            key={p.id}
            role="button"
            tabIndex={0}
            onClick={() => void selectPlaylist(p.id)}
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              cursor: 'pointer',
              background: activePlaylistId === p.id ? 'rgba(47,163,191,.18)' : 'transparent',
              display: 'flex',
              justifyContent: 'space-between',
              gap: 8
            }}
          >
            <span style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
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
            onBlur={() => void handleCreate()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') setCreating(false)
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
            <button className="btn btn-primary" disabled={playlistDetail.itemCount === 0} onClick={() => void startPlayAll(playlistDetail.id)}>
              ▶ Play all
            </button>
            <PlaylistTree items={playlistDetail.items} onAddVideos={() => setAddVideosOpen(true)} />
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderTop: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="icon-btn" title="New playlist" onClick={() => setCreating(true)}>
            +
          </button>
          <button
            className="icon-btn"
            title="New playlist from folder"
            onClick={async () => {
              // Same preview + create/link flow as the Playlists tab (with its rollback on failure).
              const folder = await window.api.playlists.selectFolder()
              if (folder) setNewFromFolderPath(folder)
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            </svg>
          </button>
          <button
            className="icon-btn"
            title="Delete playlist (Del)"
            disabled={!playlistDetail}
            onClick={() => playlistDetail && void removePlaylist(playlistDetail.id)}
          >
            🗑
          </button>
          <button
            className="btn"
            style={{ flex: 1 }}
            disabled={!selectedRecording}
            title="Add current video to this playlist (P)"
            onClick={() => void addCurrentRecordingToActivePlaylist()}
          >
            + Add current video
          </button>
        </div>
      </div>

      {addVideosOpen && playlistDetail ? (
        <AddVideosModal playlistId={playlistDetail.id} parentGroupId={null} onClose={() => setAddVideosOpen(false)} />
      ) : null}

      {newFromFolderPath ? <NewFromFolderDialog initialFolderPath={newFromFolderPath} onClose={() => setNewFromFolderPath(null)} /> : null}
    </div>
  )
}
