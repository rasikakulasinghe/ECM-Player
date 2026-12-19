import { useEffect, useState } from 'react'
import { useAppStore } from '../state/store'
import { useModalDialog } from '../lib/useModalDialog'
import { usePatientMask } from '../lib/usePatientMask'
import { cleanIpcError } from '../lib/ipcError'

/**
 * Guide §7 "Choose folders…": tick the folders the compare chooser's search box
 * also looks in. Offers Desktop, Documents, Downloads, Videos and Pictures (those
 * that exist) plus folders added earlier; Save keeps only the ticked ones.
 */
export default function CompareFoldersDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const saved = useAppStore((s) => s.settings.compareSearchFolders)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const mask = usePatientMask()
  const [folders, setFolders] = useState<string[]>(saved)
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(saved))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialog = useModalDialog({ onClose, busy })

  useEffect(() => {
    let cancelled = false
    window.api.library
      .defaultSearchFolders()
      .then((defaults) => {
        if (!cancelled) setFolders((prev) => [...new Set([...defaults, ...prev])])
      })
      .catch(() => {
        // F97: say so instead of an empty list with no reason.
        if (!cancelled) setError('Couldn’t read the suggested folders; you can still add your own.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  function toggle(folder: string): void {
    setTicked((prev) => {
      const next = new Set(prev)
      if (next.has(folder)) next.delete(folder)
      else next.add(folder)
      return next
    })
  }

  async function addFolder(): Promise<void> {
    let folder: string | null
    try {
      folder = await window.api.settings.pickFolder('Choose a folder for compare to search')
    } catch (err) {
      setError(`Couldn’t open the folder picker: ${cleanIpcError(err) || 'unknown error'}`)
      return
    }
    if (!folder) return
    setError(null)
    setFolders((prev) => (prev.includes(folder) ? prev : [...prev, folder]))
    setTicked((prev) => new Set(prev).add(folder))
  }

  async function save(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await updateSettings({ compareSearchFolders: folders.filter((f) => ticked.has(f)) })
      onClose()
    } catch (err) {
      setError(cleanIpcError(err) || 'Couldn’t save the folders.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      {...dialog.backdropProps}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 58 }}
    >
      <div
        {...dialog.panelProps}
        onKeyDown={(e) => {
          dialog.panelProps.onKeyDown?.(e)
          // Keep the compare chooser underneath from acting on these keys.
          e.stopPropagation()
        }}
        style={{ outline: 'none', width: 480, maxWidth: '92vw', maxHeight: '80vh', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        <h2 id={dialog.titleId} style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
          Folders to search
        </h2>
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          While you type in the compare search box, files in the ticked folders are listed too. They are added to the app only when you pick one.
        </div>
        <div style={{ overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 4, minHeight: 0 }}>
          {folders.length === 0 ? <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No folders yet.</div> : null}
          {folders.map((f) => (
            <label key={f} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, padding: '4px 2px', cursor: 'pointer' }}>
              <input type="checkbox" checked={ticked.has(f)} onChange={() => toggle(f)} />
              <span style={{ wordBreak: 'break-all' }}>{mask(f)}</span>
            </label>
          ))}
        </div>
        <div>
          <button type="button" className="btn" disabled={busy} onClick={() => void addFolder()}>
            Add a folder…
          </button>
        </div>
        <div role="status" style={{ fontSize: 12.5, color: 'var(--danger-text)' }}>
          {mask(error ?? '')}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
            Save
          </button>
        </div>
      </div>
    </div>
  )
}
