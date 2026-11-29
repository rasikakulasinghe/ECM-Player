import { useModalDialog } from '../lib/useModalDialog'

interface Props {
  saving: boolean
  /** Asked because the app is closing (Discard then exits). */
  closing?: boolean
  /** What is unsaved, e.g. "2 unsaved drawings on screen". */
  summary: string
  onSave: () => void
  onDiscard: () => void
  onCancel: () => void
}

/** Asked when switching away from a recording that has unsaved drawings. */
export default function LeaveDrawingsDialog({ saving, closing = false, summary, onSave, onDiscard, onCancel }: Props): JSX.Element {
  const dialog = useModalDialog({ onClose: onCancel, busy: saving })
  return (
    <div
      {...dialog.backdropProps}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 58 }}
    >
      <div
        {...dialog.panelProps}
        aria-busy={saving}
        style={{ outline: 'none', width: 420, background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <h2 id={dialog.titleId} style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
          Save your drawings?
        </h2>
        <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>
          {summary || 'This recording has drawings that are not saved yet.'} Save them (as with Ctrl+S) before {closing ? 'closing the app' : 'moving on'}, or discard them?
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="btn" onClick={onDiscard} disabled={saving} style={{ color: 'var(--danger-text)', borderColor: 'var(--danger)' }}>
            {closing ? 'Discard and close' : 'Discard drawings'}
          </button>
          <button type="button" className="btn btn-primary" onClick={onSave} disabled={saving} autoFocus>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
