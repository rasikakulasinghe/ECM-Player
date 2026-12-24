import { useModalDialog } from '../../lib/useModalDialog'

interface Props {
  /** Files of the interrupted batch that were not converted. */
  unfinished: number
  onCancel: () => void
  onReplace: () => void
}

/** Asked before a new batch takes the place of an interrupted one, which could then not be resumed (N126). */
export default function ReplaceBatchDialog({ unfinished, onCancel, onReplace }: Props): JSX.Element {
  const dialog = useModalDialog({ onClose: onCancel, focusPanelOnOpen: false })
  return (
    <div {...dialog.backdropProps} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 55 }}>
      <div
        {...dialog.panelProps}
        style={{ outline: 'none', width: 440, background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <h2 id={dialog.titleId} style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
          Discard the interrupted batch?
        </h2>
        <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>
          A batch from a previous session still has {unfinished} file{unfinished === 1 ? '' : 's'} to convert. If you start a new batch, it can&rsquo;t be resumed. To
          finish it first, choose Cancel, then Resume.
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={onCancel} autoFocus>
            Cancel
          </button>
          <button type="button" className="btn btn-danger" onClick={onReplace}>
            Discard it and start
          </button>
        </div>
      </div>
    </div>
  )
}
