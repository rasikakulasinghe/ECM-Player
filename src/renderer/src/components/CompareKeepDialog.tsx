import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../state/store'
import { useModalDialog } from '../lib/useModalDialog'
import { usePatientMask } from '../lib/usePatientMask'

/**
 * Guide §7: "When you close compare, the app asks whether to add the file to a
 * patient (and, if you like, to a playlist); the file itself stays where it is."
 * One Add tick and patient per file (the patient can be changed only when the
 * file's folder was new to the app), one optional playlist. Esc, the backdrop
 * and "Don't add" decline them all.
 */
export default function CompareKeepDialog(): JSX.Element | null {
  const prompt = useAppStore((s) => s.compareKeepPrompt)
  const resolve = useAppStore((s) => s.resolveCompareKeep)
  const patients = useAppStore((s) => s.patients)
  const playlists = useAppStore((s) => s.playlists)
  const loadPlaylists = useAppStore((s) => s.loadPlaylists)
  const mask = usePatientMask()
  const open = !!prompt
  const dialog = useModalDialog({ onClose: () => void resolve(null), open, focusPanelOnOpen: false })

  const [ticked, setTicked] = useState<Set<number>>(new Set())
  // One Add per prompt, however fast the second click comes (CR-32).
  const addingRef = useRef(false)
  const [patientFor, setPatientFor] = useState<Map<number, string | null>>(new Map())
  const [playlistId, setPlaylistId] = useState<number | null>(null)

  useEffect(() => {
    if (!prompt) return
    addingRef.current = false
    setTicked(new Set(prompt.items.map((i) => i.recording.id)))
    setPatientFor(new Map(prompt.items.map((i) => [i.recording.id, i.patientId])))
    setPlaylistId(null)
    void loadPlaylists().catch(() => undefined)
  }, [prompt, loadPlaylists])

  if (!prompt) return null

  function add(): void {
    if (!prompt || addingRef.current) return
    addingRef.current = true
    void resolve({
      add: prompt.items.filter((i) => ticked.has(i.recording.id)).map((i) => ({ recordingId: i.recording.id, patientId: patientFor.get(i.recording.id) ?? null })),
      playlistId
    })
  }

  const one = prompt.items.length === 1
  const select = { height: 30, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 13, padding: '0 6px', minWidth: 0 }

  return (
    <div {...dialog.backdropProps} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 57 }}>
      <div
        {...dialog.panelProps}
        style={{ outline: 'none', width: 520, maxWidth: '94vw', maxHeight: '86vh', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}
      >
        <h2 id={dialog.titleId} style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
          {one ? 'Add this file to a patient?' : 'Add these files to a patient?'}
        </h2>
        <div style={{ fontSize: 13.5, color: 'var(--text-muted)' }}>
          {one ? 'This file was' : 'These files were'} opened from this PC for compare. Add {one ? 'it' : 'them'} to keep {one ? 'it' : 'them'} in the app; the
          file{one ? '' : 's'} on the computer stay{one ? 's' : ''} where {one ? 'it is' : 'they are'} either way.
        </div>
        <div style={{ overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
          {prompt.items.map((item, i) => {
            const id = item.recording.id
            return (
              <div key={id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    autoFocus={i === 0}
                    checked={ticked.has(id)}
                    onChange={() =>
                      setTicked((prev) => {
                        const next = new Set(prev)
                        if (next.has(id)) next.delete(id)
                        else next.add(id)
                        return next
                      })
                    }
                  />
                  <span style={{ wordBreak: 'break-word' }}>
                    Add <strong>{mask(item.recording.fileName)}</strong>
                  </span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-muted)', paddingLeft: 24 }}>
                  Patient
                  <select
                    style={{ ...select, flex: 1 }}
                    value={patientFor.get(id) ?? ''}
                    disabled={!item.visitCreated || !ticked.has(id)}
                    title={item.visitCreated ? undefined : 'Its folder already belongs to this patient.'}
                    onChange={(e) => setPatientFor((prev) => new Map(prev).set(id, e.target.value || null))}
                  >
                    {item.patientId === null ? <option value="">(none)</option> : null}
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {mask(p.name)} ({mask(p.id)})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )
          })}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          Also add to playlist
          <select style={{ ...select, flex: 1 }} value={playlistId ?? ''} disabled={ticked.size === 0} onChange={(e) => setPlaylistId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">No playlist</option>
            {playlists.map((p) => (
              <option key={p.id} value={p.id}>
                {mask(p.name)}
              </option>
            ))}
          </select>
        </label>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={() => void resolve(null)}>
            Don&rsquo;t add
          </button>
          <button type="button" className="btn btn-primary" disabled={ticked.size === 0} onClick={add}>
            Add
          </button>
        </div>
      </div>
    </div>
  )
}
