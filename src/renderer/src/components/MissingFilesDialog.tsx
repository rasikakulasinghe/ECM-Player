import { useEffect, useMemo, useState } from 'react'
import { useAppStore } from '../state/store'
import { useModalDialog } from '../lib/useModalDialog'
import { maskForDisplay } from '../lib/usePatientMask'

/**
 * Guide §1: files deleted from a source folder have left the patient list, but some hold saved work.
 * Asks once whether to delete that too. Esc and the backdrop keep it, as does Enter (Keep has the focus).
 */
export default function MissingFilesDialog(): JSX.Element | null {
  const prompt = useAppStore((s) => s.missingPrompt)
  const resolve = useAppStore((s) => s.resolveMissing)
  const hideNames = useAppStore((s) => s.settings.hidePatientNames)
  // Masked once, with the names known when the question came up: a delete takes patients out of that list
  // while the dialog is still open.
  const shown = useMemo(
    () => ({
      recordings: (prompt?.recordings ?? []).map((r) => ({ id: r.id, label: maskForDisplay(r.fileName) })),
      patients: (prompt?.patients ?? []).map((p) => ({ id: p.id, label: maskForDisplay(p.name) }))
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prompt, hideNames]
  )
  const [busy, setBusy] = useState(false)
  function answer(choice: 'delete' | 'keep'): void {
    if (busy) return
    setBusy(true)
    void resolve(choice).finally(() => setBusy(false))
  }
  const dialog = useModalDialog({ onClose: () => answer('keep'), open: !!prompt, busy, focusPanelOnOpen: false })
  useEffect(() => {
    if (!prompt) setBusy(false)
  }, [prompt])

  if (!prompt) return null

  const files = prompt.recordings.length
  const patients = prompt.patients.length
  const counted = [
    ...(files ? [`${files} recording${files === 1 ? '' : 's'}`] : []),
    ...(patients ? [`${patients} bookmarked patient${patients === 1 ? '' : 's'}`] : [])
  ].join(' and ')
  const one = files + patients === 1

  return (
    <div {...dialog.backdropProps} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 61 }}>
      <div
        {...dialog.panelProps}
        style={{ outline: 'none', width: 520, maxWidth: '94vw', maxHeight: '86vh', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <h2 id={dialog.titleId} style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
          {counted} with saved work {one ? 'is' : 'are'} missing
        </h2>
        <div style={{ fontSize: 13.5, color: 'var(--text-muted)' }}>
          {one ? 'It is' : 'They are'} no longer in your source folders, so {one ? 'it has' : 'they have'} left the patient list. Delete the notes, bookmarks, drawings and playlist
          entries too, or keep them? What you keep stays hidden and comes back with the files.
        </div>
        <ul style={{ margin: 0, padding: '0 0 0 20px', overflow: 'auto', minHeight: 0, fontSize: 13.5, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {shown.recordings.map((r) => (
            <li key={r.id} style={{ wordBreak: 'break-word' }}>
              {r.label}
            </li>
          ))}
          {shown.patients.map((p) => (
            <li key={p.id} style={{ wordBreak: 'break-word' }}>
              Bookmarked patient: {p.label}
            </li>
          ))}
        </ul>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={() => answer('delete')}>
            Delete permanently
          </button>
          <button type="button" className="btn" autoFocus disabled={busy} onClick={() => answer('keep')}>
            Keep
          </button>
        </div>
      </div>
    </div>
  )
}
