import { reportFailure } from '../../lib/reportFailure'
import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../../state/store'
import { activateOnKey } from '../../lib/activateOnKey'
import { isTypingTarget } from '../../lib/isTypingTarget'
import Masked from '../Masked'
import MaskedInput from '../MaskedInput'
import { maskForDisplay } from '../../lib/usePatientMask'
import PlaylistTree from './PlaylistTree'
import AddVideosModal from './AddVideosModal'
import ExportModal from './ExportModal'
import NewFromFolderDialog from './NewFromFolderDialog'
import { cleanIpcError } from '../../lib/ipcError'
import { openModals } from '../../lib/openModals'
import { formatDuration } from '../../lib/formatDuration'

const CTX_MENU_WIDTH = 180

function menuItems(container: HTMLElement | null): HTMLButtonElement[] {
  return Array.from(container?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])
}

type CtxMenuState = { playlistId: number; name: string; x: number; y: number }

export default function Playlists(): JSX.Element {
  const tab = useAppStore((s) => s.tab)
  const playlists = useAppStore((s) => s.playlists)
  const loadPlaylists = useAppStore((s) => s.loadPlaylists)
  const createPlaylist = useAppStore((s) => s.createPlaylist)
  const renamePlaylist = useAppStore((s) => s.renamePlaylist)
  const requestDeletePlaylist = useAppStore((s) => s.requestDeletePlaylist)
  const showToast = useAppStore((s) => s.showToast)
  const activePlaylistId = useAppStore((s) => s.activePlaylistId)
  const selectPlaylist = useAppStore((s) => s.selectPlaylist)
  const playlistDetail = useAppStore((s) => s.playlistDetail)
  const addGroup = useAppStore((s) => s.addGroup)
  const startPlayAll = useAppStore((s) => s.startPlayAll)

  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  // The playlist being renamed: the editor shows only once that playlist is the open one (CR-31).
  const [renamingId, setRenamingId] = useState<number | null>(null)
  const [titleValue, setTitleValue] = useState('')
  // Escape closes the editor, and removing it blurs it: that blur must not rename.
  const renameCancelledRef = useRef(false)
  const createCancelledRef = useRef(false)
  const [addVideosTarget, setAddVideosTarget] = useState<number | null | 'none'>('none')
  const [exportOpen, setExportOpen] = useState(false)
  const [ctxExportTarget, setCtxExportTarget] = useState<number | null>(null)
  const [ctxMenu, setCtxMenu] = useState<CtxMenuState | null>(null)
  const [newFromFolderPath, setNewFromFolderPath] = useState<string | null>(null)
  const ctxMenuRef = useRef<HTMLDivElement>(null)
  const rowRefs = useRef(new Map<number, HTMLDivElement>())

  useEffect(() => {
    void loadPlaylists()
  }, [loadPlaylists])

  // `restoreFocus` is true for a plain dismissal (Escape, outside click),
  // where focus should return to the triggering row; false when an action
  // (Export/Rename/Delete) is about to move focus somewhere else on purpose.
  function closeCtxMenu(restoreFocus: boolean): void {
    const id = ctxMenu?.playlistId
    setCtxMenu(null)
    if (restoreFocus && id !== undefined) rowRefs.current.get(id)?.focus()
  }

  useEffect(() => {
    if (!ctxMenu) return
    function onClickOutside(e: MouseEvent): void {
      if (ctxMenuRef.current && !ctxMenuRef.current.contains(e.target as Node)) closeCtxMenu(true)
    }
    window.addEventListener('mousedown', onClickOutside)
    return () => window.removeEventListener('mousedown', onClickOutside)
  }, [ctxMenu])

  // Focus management: move focus into the context menu on open (close/
  // restore is handled explicitly by `closeCtxMenu`).
  useEffect(() => {
    if (ctxMenu) menuItems(ctxMenuRef.current)[0]?.focus()
  }, [ctxMenu])

  function onCtxMenuKeyDown(e: React.KeyboardEvent): void {
    const items = menuItems(ctxMenuRef.current)
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      closeCtxMenu(true)
    } else if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault()
      items[currentIndex === -1 ? 0 : (currentIndex + 1) % items.length]?.focus()
    } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault()
      items[currentIndex === -1 ? items.length - 1 : (currentIndex - 1 + items.length) % items.length]?.focus()
    }
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if (tab !== 'playlists' || !playlistDetail || isTypingTarget(e.target, e.key) || addVideosTarget !== 'none' || exportOpen || ctxMenu || openModals() > 0 || e.repeat) return
      if (e.key === 'F2') {
        e.preventDefault()
        startRename(playlistDetail.id, playlistDetail.name)
      } else if (e.key === 'Delete') {
        e.preventDefault()
        requestDeletePlaylist(playlistDetail.id)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tab, playlistDetail, addVideosTarget, exportOpen, ctxMenu, requestDeletePlaylist])

  function startRename(playlistId: number, name: string): void {
    renameCancelledRef.current = false
    setTitleValue(name)
    setRenamingId(playlistId)
  }

  async function handleCreate(): Promise<void> {
    const name = newName.trim() || 'New playlist'
    try {
      const playlist = await createPlaylist(name)
      setCreating(false)
      setNewName('')
      reportFailure(selectPlaylist(playlist.id))
    } catch (err) {
      useAppStore.getState().showToast(cleanIpcError(err) || 'Could not create the playlist.', 4000)
    }
  }

  async function handleNewFromFolder(): Promise<void> {
    try {
      const folder = await window.api.playlists.selectFolder()
      if (folder) setNewFromFolderPath(folder)
    } catch (err) {
      showToast(`Could not open the folder picker: ${cleanIpcError(err) || 'unknown error'}`)
    }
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
              style={{ height: 40, padding: '0 10px', borderRadius: 8, border: '1px solid var(--accent)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 15 }}
            />
          ) : (
            <button type="button"
              className="btn btn-accent"
              onClick={() => {
                createCancelledRef.current = false
                setCreating(true)
              }}
            >
              + New playlist
            </button>
          )}
          <button type="button" className="btn" onClick={() => void handleNewFromFolder()}>
            New playlist from folder…
          </button>
          <button type="button" className="btn" onClick={() => setExportOpen(true)} disabled={playlists.length === 0}>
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
              ref={(el) => {
                if (el) rowRefs.current.set(p.id, el)
                else rowRefs.current.delete(p.id)
              }}
              role="button"
              tabIndex={0}
              onClick={() => void selectPlaylist(p.id)}
              onKeyDown={(e) => activateOnKey(e, () => void selectPlaylist(p.id))}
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
              <div style={{ fontSize: 15, fontWeight: 600 }}><Masked text={p.name} /></div>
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
              {renamingId === playlistDetail.id ? (
                <MaskedInput
                  autoFocus
                  aria-label="Playlist name"
                  value={titleValue}
                  onValue={setTitleValue}
                  onBlur={() => {
                    setRenamingId(null)
                    if (!renameCancelledRef.current && titleValue.trim()) reportFailure(renamePlaylist(renamingId, titleValue.trim()))
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') {
                      e.stopPropagation()
                      renameCancelledRef.current = true
                      setRenamingId(null)
                    }
                  }}
                  style={{ fontSize: 20, fontWeight: 700, flex: 1, background: 'var(--bg-input)', border: '1px solid var(--accent)', borderRadius: 6, padding: '4px 8px', color: 'var(--text)' }}
                />
              ) : (
                <div
                  style={{ fontSize: 20, fontWeight: 700, flex: 1 }}
                  onDoubleClick={() => startRename(playlistDetail.id, playlistDetail.name)}
                >
                  <Masked text={playlistDetail.name} />
                </div>
              )}
              <button type="button"
                className="btn"
                onClick={() => startRename(playlistDetail.id, playlistDetail.name)}
              >
                Rename
              </button>
              <button type="button" className="btn btn-danger" onClick={() => requestDeletePlaylist(playlistDetail.id)}>
                Delete
              </button>
              <button type="button" className="btn btn-primary" disabled={playlistDetail.itemCount === 0} onClick={() => reportFailure(startPlayAll(playlistDetail.id), 'Could not play the playlist.')}>
                ▶ Play all
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, padding: '12px 20px' }}>
              <button type="button"
                className="btn"
                style={{ border: '1px dashed #b48ee0', color: '#d6c1f2', background: 'transparent' }}
                onClick={() => reportFailure(addGroup(playlistDetail.id, null, 'New group'), 'Could not add the group.')}
              >
                + Group
              </button>
              <button type="button"
                className="btn"
                style={{ border: '1px dashed #c98a1a', color: '#f2d68a', background: 'transparent' }}
                onClick={() => {
                  // Guide §11: show what's in the folder before linking it (Add to this playlist / New playlist).
                  window.api.playlists
                    .selectFolder()
                    .then((folder) => {
                      if (folder) setNewFromFolderPath(folder)
                    })
                    .catch((err: unknown) => showToast(`Could not open the folder picker: ${cleanIpcError(err) || 'unknown error'}`))
                }}
              >
                + Linked folder…
              </button>
            </div>

            <div style={{ flex: 1, overflow: 'auto', padding: '0 20px 20px' }}>
              <PlaylistTree items={playlistDetail.items} onAddVideos={(groupId) => setAddVideosTarget(groupId)} />
            </div>

            <div style={{ padding: '0 20px 20px' }}>
              <button type="button"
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
          role="menu"
          aria-label={maskForDisplay(ctxMenu.name)}
          onKeyDown={onCtxMenuKeyDown}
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
            <Masked text={ctxMenu.name} />
          </div>
          <button type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setCtxExportTarget(ctxMenu.playlistId)
              setExportOpen(true)
              closeCtxMenu(false)
            }}
          >
            Export…
          </button>
          <button type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              const { playlistId, name } = ctxMenu
              closeCtxMenu(false)
              // F88: rename only once that playlist is open; a failed switch leaves no editor waiting.
              if (activePlaylistId === playlistId) startRename(playlistId, name)
              else reportFailure(selectPlaylist(playlistId).then(() => {
                if (useAppStore.getState().activePlaylistId === playlistId) startRename(playlistId, name)
              }))
            }}
          >
            Rename
          </button>
          <button type="button"
            role="menuitem"
            className="menu-item"
            style={{ color: 'var(--danger-text)' }}
            onClick={() => {
              requestDeletePlaylist(ctxMenu.playlistId)
              closeCtxMenu(false)
            }}
          >
            Delete
          </button>
        </div>
      ) : null}

      {newFromFolderPath ? (
        <NewFromFolderDialog initialFolderPath={newFromFolderPath} onClose={() => setNewFromFolderPath(null)} />
      ) : null}
    </div>
  )
}
