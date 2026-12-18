import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../../state/store'
import { trapTabKey } from '../../lib/trapTabKey'
import { cleanIpcError } from '../../lib/ipcError'
import { useBackdropClose } from '../../lib/useBackdropClose'
import { useKeepFocusWhileBusy } from '../../lib/useKeepFocusWhileBusy'
import type { FolderPreviewResult } from '@shared/types'
import { maskForDisplay, usePatientMask } from '../../lib/usePatientMask'

function basenameOf(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? 'New playlist'
}

interface Props {
  initialFolderPath: string
  onClose: () => void
}

/**
 * "New playlist from folder…" preview dialog: shows the resolved path (with
 * a Change… re-pick), a read-only media/dedup count, an editable name, and
 * either "New playlist" or (when a playlist is already open) "Add to
 * current playlist" alongside it.
 */
export default function NewFromFolderDialog({ initialFolderPath, onClose }: Props): JSX.Element {
  const [folderPath, setFolderPath] = useState(initialFolderPath)
  const [name, setName] = useState(() => maskForDisplay(basenameOf(initialFolderPath)))
  const [preview, setPreview] = useState<FolderPreviewResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const mask = usePatientMask()
  const [busyAction, setBusyAction] = useState<'create' | 'add' | null>(null)
  const busy = busyAction !== null
  const dialogRef = useRef<HTMLDivElement>(null)
  useKeepFocusWhileBusy(dialogRef, busy)

  // Restore focus to whatever had it before this dialog opened (a keyboard
  // or screen-reader user otherwise loses focus to a removed node on close).
  // Captured during the first render: an `autoFocus` child takes focus during
  // commit, before any effect could read the original element.
  const [previouslyFocused] = useState(() => document.activeElement as HTMLElement | null)
  useEffect(() => {
    return () => previouslyFocused?.focus()
  }, [])

  const activePlaylistId = useAppStore((s) => s.activePlaylistId)
  const playlistDetail = useAppStore((s) => s.playlistDetail)
  const createPlaylist = useAppStore((s) => s.createPlaylist)
  const loadPlaylists = useAppStore((s) => s.loadPlaylists)
  const refreshActivePlaylist = useAppStore((s) => s.refreshActivePlaylist)
  const selectPlaylist = useAppStore((s) => s.selectPlaylist)
  const showToast = useAppStore((s) => s.showToast)
  // Only link a folder whose scan finished and found something.
  const canCommit = !loading && !previewError && !!preview && preview.mediaCount > 0
  const backdropProps = useBackdropClose(() => {
    if (!busy) onClose()
  })

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setPreviewError(null)
    window.api.playlists
      .previewFolder(folderPath)
      .then((result) => {
        if (cancelled) return
        setPreview(result)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setPreview(null)
        setPreviewError(cleanIpcError(err) || 'unknown error')
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [folderPath])

  async function handleChangeFolder(): Promise<void> {
    try {
      const folder = await window.api.playlists.selectFolder()
      if (!folder) return
      setFolderPath(folder)
      setName(maskForDisplay(basenameOf(folder)))
    } catch (err) {
      showToast(`Could not open the folder picker: ${cleanIpcError(err) || 'unknown error'}`)
    }
  }

  /** Summary of a link result; an unreadable folder comes back as "0 added" with skips rather than an error. */
  function describeLink(result: { added: number; skipped: string[] }): string {
    const skipped = result.skipped.length
    return `Linked folder added ${result.added} item${result.added === 1 ? '' : 's'}${skipped ? `, ${skipped} skipped` : ''}.`
  }
  const linkFailed = (result: { added: number; skipped: string[] }): boolean => result.added === 0 && result.skipped.length > 0

  async function handleCreateNew(): Promise<void> {
    setBusyAction('create')
    // Set while the new playlist exists but its folder isn't linked yet -- rolled back on failure.
    let rollbackId: number | null = null
    try {
      const playlist = await createPlaylist(name.trim() || 'New playlist')
      rollbackId = playlist.id
      // Link via IPC directly (not the store action, which also refreshes): a
      // refresh failure after a successful link must not delete a good playlist.
      const result = await window.api.playlists.addLinkedFolder(playlist.id, null, folderPath)
      if (linkFailed(result)) throw new Error(`the folder could not be read (${result.skipped.length} item${result.skipped.length === 1 ? '' : 's'} skipped)`)
      rollbackId = null // linked -- from here on the playlist is complete
      try {
        await selectPlaylist(playlist.id)
        showToast(describeLink(result))
      } catch (err) {
        void loadPlaylists().catch(() => undefined)
        showToast(`${describeLink(result)} The playlist could not be opened: ${cleanIpcError(err) || 'unknown error'}`)
      }
      onClose()
    } catch (err) {
      const reason = cleanIpcError(err) || 'unknown error'
      if (rollbackId === null) {
        showToast(`Could not create the playlist: ${reason}`)
      } else {
        // Remove the empty playlist so a retry doesn't leave a same-named duplicate behind.
        let removed = false
        try {
          await window.api.playlists.remove(rollbackId)
          removed = true
        } catch {
          removed = false
        }
        void loadPlaylists().catch(() => undefined)
        showToast(
          removed
            ? `Could not link the folder, so the new playlist was not kept: ${reason}`
            : `The playlist "${name.trim() || 'New playlist'}" was created, but the folder could not be linked: ${reason}`
        )
      }
    } finally {
      setBusyAction(null)
    }
  }

  async function handleAddToCurrent(): Promise<void> {
    if (activePlaylistId === null) return
    setBusyAction('add')
    try {
      const result = await window.api.playlists.addLinkedFolder(activePlaylistId, null, folderPath)
      if (linkFailed(result)) throw new Error(`the folder could not be read (${result.skipped.length} item${result.skipped.length === 1 ? '' : 's'} skipped)`)
      // Linked: a refresh failure from here on must not read as a failed link (a retry would link it twice).
      await refreshActivePlaylist().catch(() => undefined)
      showToast(describeLink(result))
      onClose()
    } catch (err) {
      showToast(`Could not link the folder: ${cleanIpcError(err) || 'unknown error'}`)
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <div
      {...backdropProps}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 40 }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-from-folder-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          trapTabKey(e)
          if (e.key !== 'Escape') return
          // Stop this from also reaching App.tsx's window-level Escape handler,
          // which would otherwise fall through to clearing an unrelated search query.
          e.stopPropagation()
          if (!busy) onClose()
        }}
        style={{ outline: 'none', width: 460, background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <h2 id="new-from-folder-title" style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>New playlist from folder</h2>

        <div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>Folder</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div
              title={mask(folderPath)}
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: 13,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                padding: '8px 10px',
                background: 'var(--bg-input)',
                border: '1px solid var(--border)',
                borderRadius: 6
              }}
            >
              {mask(folderPath)}
            </div>
            <button className="btn" onClick={() => void handleChangeFolder()} disabled={busy}>
              Change&hellip;
            </button>
          </div>
        </div>

        {/* Persistent polite live region: scan progress, the media count and scan errors are announced as they change. */}
        <div role="status" style={{ fontSize: 13, color: previewError ? 'var(--danger-text)' : 'var(--text-muted)' }}>
          {busyAction === 'create' ? (
            'Creating the playlist…'
          ) : busyAction === 'add' ? (
            'Adding the folder to the current playlist…'
          ) : loading ? (
            'Scanning folder…'
          ) : previewError ? (
            `Could not scan this folder: ${mask(previewError)}`
          ) : preview ? (
            <>
              Found {preview.videoCount} video{preview.videoCount === 1 ? '' : 's'}, {preview.pictureCount} picture
              {preview.pictureCount === 1 ? '' : 's'}
              {preview.patientCount > 0 ? ` and ${preview.patientCount} patient${preview.patientCount === 1 ? '' : 's'}` : ''}
              {preview.alreadyInLibraryCount > 0 ? ` (${preview.alreadyInLibraryCount} already in the library)` : ''}.
              {preview.truncated ? ' The folder is very large or deep, so only part of it was counted.' : ''}
            </>
          ) : null}
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Playlist name</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
            style={{ height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid var(--accent)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 14 }}
          />
        </label>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          {activePlaylistId !== null && playlistDetail ? (
            <button className="btn" onClick={() => void handleAddToCurrent()} disabled={busy || !canCommit}>
              {busyAction === 'add' ? 'Adding…' : `Add to "${mask(playlistDetail.name)}"`}
            </button>
          ) : null}
          <button className="btn btn-accent" onClick={() => void handleCreateNew()} disabled={busy || !canCommit}>
            {busyAction === 'create' ? 'Creating…' : 'New playlist'}
          </button>
        </div>
      </div>
    </div>
  )
}
