import { useModalDialog } from '../lib/useModalDialog'

interface Props {
  saving: boolean
  onSaveAsNew: () => void
  onCancel: () => void
}

/**
 * Asked when Ctrl+S on one compare side is refused because the other side saved the same
 * picture meanwhile: overwriting would drop those drawings, so offer a separate copy instead.
 * Sits above the leave-with-unsaved-drawings prompt, which may have started the save.
 */
export default function SaveConflictDialog({ saving, onSaveAsNew, onCancel }: Props): JSX.Element {
  const dialog = useModalDialog({ onClose: onCancel, busy: saving })
  return (
    <div
      {...dialog.backdropProps}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 59 }}
    >
      <div
        {...dialog.panelProps}
        aria-busy={saving}
        style={{ outline: 'none', width: 420, background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <h2 id={dialog.titleId} style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
          This picture was saved meanwhile
        </h2>
        <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>
          The other side saved this picture since you started drawing. Save your drawings as a new picture?
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={onSaveAsNew} disabled={saving} autoFocus>
            {saving ? 'Saving…' : 'Save as new picture'}
          </button>
        </div>
      </div>
    </div>
  )
}
