import { useAppStore } from '../../state/store'
import { useModalDialog } from '../../lib/useModalDialog'
import { usePatientMask } from '../../lib/usePatientMask'

/** Guide §10 (Picture 21): "Before deleting, the app asks you to confirm." Undo follows the delete. */
export default function ConfirmDeletePlaylistDialog(): JSX.Element | null {
  const confirm = useAppStore((s) => s.deleteConfirm)
  const cancel = useAppStore((s) => s.cancelDeletePlaylist)
  const deletePlaylistWithUndo = useAppStore((s) => s.deletePlaylistWithUndo)
  // Cancel takes initial focus itself (the safe default), so the panel mustn't steal it.
  const dialog = useModalDialog({ onClose: cancel, open: !!confirm, focusPanelOnOpen: false })
  const mask = usePatientMask()
  if (!confirm) return null
  return (
    <div
      {...dialog.backdropProps}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 56 }}
    >
      <div
        {...dialog.panelProps}
        style={{ outline: 'none', width: 400, background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <h2 id={dialog.titleId} style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
          {confirm.name ? `Delete "${mask(confirm.name)}"?` : 'Delete this playlist?'}
        </h2>
        <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>The playlist is removed. The recordings themselves are kept.</div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={cancel} autoFocus>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              const id = confirm.playlistId
              cancel()
              void deletePlaylistWithUndo(id)
            }}
          >
            Delete playlist
          </button>
        </div>
      </div>
    </div>
  )
}
