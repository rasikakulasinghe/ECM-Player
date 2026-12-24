import { useEffect, useState } from 'react'
import { useAppStore } from '../../state/store'
import { cleanIpcError } from '../../lib/ipcError'
import { useModalDialog } from '../../lib/useModalDialog'
import { createLinkedPlaylist, describeLink, linkFailed, unreadable } from '../../lib/playlistAdd'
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
  /** The user typed a name: another folder doesn't replace it (N113). */
  const [nameEdited, setNameEdited] = useState(false)
  const [checks, setChecks] = useState(0)
  const [preview, setPreview] = useState<FolderPreviewResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const mask = usePatientMask()
  const [busyAction, setBusyAction] = useState<'create' | 'add' | null>(null)
  const busy = busyAction !== null
  // F90: the shared dialog wiring; the name field takes focus itself.
  const dialog = useModalDialog({ onClose, busy, focusPanelOnOpen: false })

  const activePlaylistId = useAppStore((s) => s.activePlaylistId)
  const playlistDetail = useAppStore((s) => s.playlistDetail)
  const loadPlaylists = useAppStore((s) => s.loadPlaylists)
  const refreshActivePlaylist = useAppStore((s) => s.refreshActivePlaylist)
  const selectPlaylist = useAppStore((s) => s.selectPlaylist)
  const showToast = useAppStore((s) => s.showToast)
  // Only link a folder whose scan finished and found something.
  const canCommit = !loading && !previewError && !!preview && preview.mediaCount > 0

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
  }, [folderPath, checks])

  async function handleChangeFolder(): Promise<void> {
    try {
      const folder = await window.api.playlists.selectFolder()
      if (!folder) return
      setFolderPath(folder)
      // The same folder is checked again too: it may have been put right.
      setChecks((n) => n + 1)
      if (!nameEdited) setName(maskForDisplay(basenameOf(folder)))
    } catch (err) {
      showToast(`Could not open the folder picker: ${cleanIpcError(err) || 'unknown error'}`)
    }
  }


  async function handleCreateNew(): Promise<void> {
    setBusyAction('create')
    const title = name.trim() || 'New playlist'
    // Through IPC directly, not the store's actions, which also refresh: a failed refresh is no failed link.
    const made = await createLinkedPlaylist({
      create: () => window.api.playlists.create(title),
      link: (id) => window.api.playlists.addLinkedFolder(id, null, folderPath),
      remove: (id) => window.api.playlists.remove(id)
    })
    void loadPlaylists().catch(() => undefined)
    if (made.ok) {
      try {
        await selectPlaylist(made.id)
        showToast(describeLink(made.result))
      } catch (err) {
        showToast(`${describeLink(made.result)} The playlist could not be opened: ${cleanIpcError(err) || 'unknown error'}`)
      }
      setBusyAction(null)
      onClose()
      return
    }
    const reason = cleanIpcError(made.err) || 'unknown error'
    showToast(made.kept ? `The playlist "${title}" was created, but the folder could not be linked: ${reason}` : `Could not create the playlist: ${reason}`)
    setBusyAction(null)
  }

  // F85: the button names the open playlist, and links into that one -- not one switched to meanwhile.
  const currentTarget = activePlaylistId !== null && playlistDetail?.id === activePlaylistId ? playlistDetail : null
  async function handleAddToCurrent(): Promise<void> {
    const target = currentTarget
    if (!target) return
    setBusyAction('add')
    try {
      const result = await window.api.playlists.addLinkedFolder(target.id, null, folderPath)
      if (linkFailed(result)) throw new Error(unreadable(result))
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
      {...dialog.backdropProps}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 44 }}
    >
      <div
        {...dialog.panelProps}
        style={{ outline: 'none', width: 460, background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <h2 id={dialog.titleId} style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>New playlist from folder</h2>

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
            <button type="button" className="btn" onClick={() => void handleChangeFolder()} disabled={busy}>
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
            onChange={(e) => {
              setName(e.target.value)
              setNameEdited(e.target.value.trim() !== '')
            }}
            disabled={busy}
            style={{ height: 36, padding: '0 10px', borderRadius: 6, border: '1px solid var(--accent)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 14 }}
          />
        </label>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          {currentTarget ? (
            <button type="button" className="btn" onClick={() => void handleAddToCurrent()} disabled={busy || !canCommit}>
              {busyAction === 'add' ? 'Adding…' : `Add to "${mask(currentTarget.name)}"`}
            </button>
          ) : null}
          <button type="button" className="btn btn-accent" onClick={() => void handleCreateNew()} disabled={busy || !canCommit}>
            {busyAction === 'create' ? 'Creating…' : 'New playlist'}
          </button>
        </div>
      </div>
    </div>
  )
}
