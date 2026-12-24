import { DRAWINGS_UNREAD } from '../lib/annotationAfterLoad'

/** Over a picture whose saved drawings could not be read (N93), on either side. */
export default function DrawingsUnreadNote({ onRetry }: { onRetry: () => void }): JSX.Element {
  return (
    <div
      role="alert"
      data-stage-overlay=""
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      style={{ position: 'absolute', bottom: 60, left: '50%', transform: 'translateX(-50%)', zIndex: 16, display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 8, background: 'var(--bg-panel)', border: '1px solid var(--danger)', color: 'var(--text)', fontSize: 13, cursor: 'default' }}
    >
      {DRAWINGS_UNREAD}
      <button type="button" className="btn" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}
