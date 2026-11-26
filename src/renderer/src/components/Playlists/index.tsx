import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useAppStore } from '../../state/store'
import { isTypingTarget } from '../../lib/isTypingTarget'
import PlaylistTree from './PlaylistTree'
import AddVideosModal from './AddVideosModal'
import ExportModal from './ExportModal'

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

const CTX_MENU_WIDTH = 180

const ctxMenuItemStyle: CSSProperties = {
  textAlign: 'left',
  padding: '8px 10px',
  borderRadius: 6,
  border: 'none',
  background: 'transparent',
  color: 'var(--text)',
  fontSize: 13.5
}

type CtxMenuState = { playlistId: number; name: string; x: number; y: number }

export default function Playlists(): JSX.Element {
  const tab = useAppStore((s) => s.tab)
  const playlists = useAppStore((s) => s.playlists)
  const loadPlaylists = useAppStore((s) => s.loadPlaylists)
  const createPlaylist = useAppStore((s) => s.createPlaylist)
  const renamePlaylist = useAppStore((s) => s.renamePlaylist)
  const removePlaylist = useAppStore((s) => s.removePlaylist)
  const activePlaylistId = useAppStore((s) => s.activePlaylistId)
  const selectPlaylist = useAppStore((s) => s.selectPlaylist)
  const playlistDetail = useAppStore((s) => s.playlistDetail)
  const addGroup = useAppStore((s) => s.addGroup)
  const addLinkedFolder = useAppStore((s) => s.addLinkedFolder)
  const startPlayAll = useAppStore((s) => s.startPlayAll)

  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [renamingTitle, setRenamingTitle] = useState(false)
  const [titleValue, setTitleValue] = useState('')
  const [addVideosTarget, setAddVideosTarget] = useState<number | null | 'none'>('none')
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [ctxExportTarget, setCtxExportTarget] = useState<number | null>(null)
  const [ctxMenu, setCtxMenu] = useState<CtxMenuState | null>(null)
  const ctxMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void loadPlaylists()
  }, [loadPlaylists])

  useEffect(() => {
    if (!ctxMenu) return
    function onClickOutside(e: MouseEvent): void {
      if (ctxMenuRef.current && !ctxMenuRef.current.contains(e.target as Node)) setCtxMenu(null)
    }
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key === 'Escape') setCtxMenu(null)
    }
    window.addEventListener('mousedown', onClickOutside)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onClickOutside)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [ctxMenu])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if (tab !== 'playlists' || !playlistDetail || isTypingTarget(e.target) || addVideosTarget !== 'none' || exportOpen || ctxMenu) return
      if (e.key === 'F2') {
        e.preventDefault()
        setTitleValue(playlistDetail.name)
        setRenamingTitle(true)
      } else if (e.key === 'Delete') {
        e.preventDefault()
        setConfirmDelete(playlistDetail.id)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tab, playlistDetail, addVideosTarget, exportOpen, ctxMenu])

  async function handleCreate(): Promise<void> {
    const name = newName.trim() || 'New playlist'
    const playlist = await createPlaylist(name)
    setCreating(false)
    setNewName('')
    void selectPlaylist(playlist.id)
  }

  async function handleNewFromFolder(): Promise<void> {
    const folder = await window.api.playlists.selectFolder()
    if (!folder) return
    const name = folder.split(/[\\/]/).filter(Boolean).pop() ?? 'New playlist'
    const playlist = await createPlaylist(name)
    await window.api.playlists.addLinkedFolder(playlist.id, null, folder)
    await loadPlaylists()
    void selectPlaylist(playlist.id)
  }

  return (
    <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
      <div style={{ width: 320, flex: 'none', background: 'var(--bg-panel)', borderRight: '1px solid var(--border)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {creating ? (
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
              style={{ height: 40, padding: '0 10px', borderRadius: 8, border: '1px solid var(--accent)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 15 }}
            />
          ) : (
            <button className="btn btn-accent" onClick={() => setCreating(true)}>
              + New playlist
            </button>
          )}
          <button className="btn" onClick={() => void handleNewFromFolder()}>
            New playlist from folder…
          </button>
          <button className="btn" onClick={() => setExportOpen(true)} disabled={playlists.length === 0}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
            </svg>
            Export…
          </button>
        </div>
        <div style={{ flex: 1, overflow: 'auto', padding: '0 8px 8px', display: 'flex', flexDirection: 'column', gap: 4 }}>
          {playlists.map((p) => (
            <div
              key={p.id}
              role="button"
              tabIndex={0}
              onClick={() => void selectPlaylist(p.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                setCtxMenu({
                  playlistId: p.id,
                  name: p.name,
                  x: Math.min(e.clientX, window.innerWidth - CTX_MENU_WIDTH - 8),
                  y: Math.min(e.clientY, window.innerHeight - 140)
                })
              }}
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                cursor: 'pointer',
                background: activePlaylistId === p.id ? 'var(--accent-bg)' : 'var(--bg-button)',
                border:
                  activePlaylistId === p.id
                    ? '1px solid var(--accent)'
                    : ctxMenu?.playlistId === p.id
                      ? '1px dashed var(--accent)'
                      : '1px solid var(--border)'
              }}
            >
              <div style={{ fontSize: 15, fontWeight: 600 }}>{p.name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {p.itemCount} video{p.itemCount === 1 ? '' : 's'} &middot; {formatDuration(p.totalDuration)}
              </div>
            </div>
          ))}
          {playlists.length === 0 ? <div style={{ padding: 20, fontSize: 14, color: 'var(--text-muted)', textAlign: 'center' }}>No playlists yet.</div> : null}
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        {!playlistDetail ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 15 }}>
            Pick a playlist on the left, or create a new one.
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '16px 20px', borderBottom: '1px solid var(--border)' }}>
              {renamingTitle ? (
                <input
                  autoFocus
                  value={titleValue}
                  onChange={(e) => setTitleValue(e.target.value)}
                  onBlur={() => {
                    setRenamingTitle(false)
                    if (titleValue.trim()) void renamePlaylist(playlistDetail.id, titleValue.trim())
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  style={{ fontSize: 20, fontWeight: 700, flex: 1, background: 'var(--bg-input)', border: '1px solid var(--accent)', borderRadius: 6, padding: '4px 8px', color: 'var(--text)' }}
                />
              ) : (
                <div
                  style={{ fontSize: 20, fontWeight: 700, flex: 1 }}
                  onDoubleClick={() => {
                    setTitleValue(playlistDetail.name)
                    setRenamingTitle(true)
                  }}
                >
                  {playlistDetail.name}
                </div>
              )}
              <button
                className="btn"
                onClick={() => {
                  setTitleValue(playlistDetail.name)
                  setRenamingTitle(true)
                }}
              >
                Rename
              </button>
              <button className="btn btn-danger" onClick={() => setConfirmDelete(playlistDetail.id)}>
                Delete
              </button>
              <button className="btn btn-primary" disabled={playlistDetail.itemCount === 0} onClick={() => void startPlayAll(playlistDetail.id)}>
                ▶ Play all
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, padding: '12px 20px' }}>
              <button
                className="btn"
                style={{ border: '1px dashed #b48ee0', color: '#d6c1f2', background: 'transparent' }}
                onClick={() => void addGroup(playlistDetail.id, null, 'New group')}
              >
                + Group
              </button>
              <button
                className="btn"
                style={{ border: '1px dashed #c98a1a', color: '#f2d68a', background: 'transparent' }}
                onClick={() => void addLinkedFolder(playlistDetail.id, null)}
              >
                + Linked folder…
              </button>
            </div>

            <div style={{ flex: 1, overflow: 'auto', padding: '0 20px 20px' }}>
              <PlaylistTree items={playlistDetail.items} onAddVideos={(groupId) => setAddVideosTarget(groupId)} />
            </div>

            <div style={{ padding: '0 20px 20px' }}>
              <button
                onClick={() => setAddVideosTarget(null)}
                style={{ width: '100%', height: 46, border: '2px dashed var(--border)', borderRadius: 8, background: 'transparent', color: 'var(--accent-light)', fontSize: 15, fontWeight: 600 }}
              >
                + Add videos
              </button>
            </div>
          </>
        )}
      </div>

      {addVideosTarget !== 'none' && playlistDetail ? (
        <AddVideosModal playlistId={playlistDetail.id} parentGroupId={addVideosTarget} onClose={() => setAddVideosTarget('none')} />
      ) : null}

      {exportOpen ? (
        <ExportModal
          initialPlaylistId={ctxExportTarget ?? playlistDetail?.id ?? null}
          onClose={() => {
            setExportOpen(false)
            setCtxExportTarget(null)
          }}
        />
      ) : null}

      {ctxMenu ? (
        <div
          ref={ctxMenuRef}
          style={{
            position: 'fixed',
            top: ctxMenu.y,
            left: ctxMenu.x,
            width: CTX_MENU_WIDTH,
            background: 'var(--bg-panel)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            boxShadow: '0 12px 28px rgba(0,0,0,.45)',
            padding: 6,
            zIndex: 50,
            display: 'flex',
            flexDirection: 'column',
            gap: 2
          }}
        >
          <div
            style={{
              padding: '4px 10px 6px',
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-muted)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}
          >
            {ctxMenu.name}
          </div>
          <button
            style={ctxMenuItemStyle}
            onClick={() => {
              setCtxExportTarget(ctxMenu.playlistId)
              setExportOpen(true)
              setCtxMenu(null)
            }}
          >
            Export…
          </button>
          <button
            style={ctxMenuItemStyle}
            onClick={() => {
              if (activePlaylistId !== ctxMenu.playlistId) void selectPlaylist(ctxMenu.playlistId)
              setTitleValue(ctxMenu.name)
              setRenamingTitle(true)
              setCtxMenu(null)
            }}
          >
            Rename
          </button>
          <button
            style={{ ...ctxMenuItemStyle, color: 'var(--danger-text)' }}
            onClick={() => {
              setConfirmDelete(ctxMenu.playlistId)
              setCtxMenu(null)
            }}
          >
            Delete
          </button>
        </div>
      ) : null}

      {confirmDelete !== null ? (
        <div onClick={() => setConfirmDelete(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 40 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 380, background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 16, fontWeight: 600 }}>Delete this playlist?</div>
            <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>This removes the playlist and its groups and linked folders. The video files themselves aren&apos;t deleted.</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn" onClick={() => setConfirmDelete(null)}>
                Cancel
              </button>
              <button
                className="btn btn-danger"
                onClick={() => {
                  void removePlaylist(confirmDelete)
                  setConfirmDelete(null)
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
