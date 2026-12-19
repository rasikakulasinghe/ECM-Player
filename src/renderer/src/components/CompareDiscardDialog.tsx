import { useAppStore } from '../state/store'
import { useModalDialog } from '../lib/useModalDialog'

/** Asked before closing compare, replacing or swapping the right side would drop its unsaved drawings. */
export default function CompareDiscardDialog(): JSX.Element | null {
  const prompt = useAppStore((s) => s.compareDiscardPrompt)
  const resolve = useAppStore((s) => s.resolveCompareDiscard)
  const count = useAppStore((s) => s.compareRightUnsaved)
  const dialog = useModalDialog({ onClose: () => resolve(false), open: !!prompt, focusPanelOnOpen: false })
  if (!prompt) return null
  return (
    <div {...dialog.backdropProps} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 57 }}>
      <div
        {...dialog.panelProps}
        style={{ outline: 'none', width: 420, background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <h2 id={dialog.titleId} style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
          Discard the right side&rsquo;s drawings?
        </h2>
        <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>
          {/* F99: the count can be 0 when only a label draft is pending. */}
          {count <= 1 ? 'A drawing' : `${count} drawings`} on the right side {count <= 1 ? "isn't" : "aren't"} saved. To keep them, choose Cancel, click the right
          side and press Ctrl+S.
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={() => resolve(false)} autoFocus>
            Cancel
          </button>
          <button type="button" className="btn btn-danger" onClick={() => resolve(true)}>
            Discard drawings
          </button>
        </div>
      </div>
    </div>
  )
}
