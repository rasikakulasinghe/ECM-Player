import { useEffect, useState } from 'react'
import { cleanIpcError } from '../lib/ipcError'
import { describeRescan } from '../lib/playlistAdd'
import { useModalDialog } from '../lib/useModalDialog'
import { useAppStore } from '../state/store'
import type { RelinkCandidate } from '@shared/types'
import { usePatientMask } from '../lib/usePatientMask'

/**
 * "Imported/linked folder not found" dialog. Reachable via an explicit
 * "Locate…" click -- from a missing linked folder in the Playlists tree, or
 * from an imported package's "missing" row in Settings' Import & Export tab.
 */
export default function RelinkDialog(): JSX.Element | null {
  const target = useAppStore((s) => s.relinkTarget)
  const closeRelink = useAppStore((s) => s.closeRelink)
  const refreshActivePlaylist = useAppStore((s) => s.refreshActivePlaylist)
  const loadSettings = useAppStore((s) => s.loadSettings)
  const showToast = useAppStore((s) => s.showToast)

  const mask = usePatientMask()
  const [candidates, setCandidates] = useState<RelinkCandidate[]>([])
  const [loading, setLoading] = useState(false)
  const [searchFailed, setSearchFailed] = useState(false)
  const [relinking, setRelinking] = useState(false)

  useEffect(() => {
    // The previous target's matches must not be offered for this one.
    setCandidates([])
    setSearchFailed(false)
    if (!target) return
    let cancelled = false
    setLoading(true)
    window.api.playlists
      .findRelinkCandidates(target.deadPath)
      .then((result) => {
        if (!cancelled) setCandidates(result.candidates)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setSearchFailed(true)
        showToast(`Could not search for the folder: ${cleanIpcError(err) || 'unknown error'}`)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [target, showToast])

  const dialog = useModalDialog({ onClose: closeRelink, busy: relinking, open: !!target })

  if (!target) return null
  const activeTarget = target

  /** It is relinked by then: a failed refresh is no failed relink (N118). */
  const reload = (refresh: () => Promise<unknown>): Promise<unknown> => refresh().catch((err: unknown) => console.warn('[relink] refresh failed:', err))

  async function relinkTo(newPath: string): Promise<void> {
    setRelinking(true)
    try {
      if (activeTarget.kind === 'linked_folder') {
        const result = await window.api.playlists.relinkFolder(activeTarget.itemId, newPath)
        await reload(refreshActivePlaylist)
        showToast(result.added > 0 || result.skipped.length > 0 ? `Relinked. ${describeRescan(result)}` : 'Relinked.')
      } else {
        await window.api.import.relink(activeTarget.packageId, newPath)
        await reload(loadSettings)
        showToast('Relinked.')
      }
      closeRelink()
    } catch (err) {
      showToast(`Could not relink: ${cleanIpcError(err) || 'unknown error'}`)
    } finally {
      setRelinking(false)
    }
  }

  async function browse(): Promise<void> {
    try {
      const folder = await window.api.settings.pickFolder('Choose the folder’s new location')
      if (folder) await relinkTo(folder)
    } catch (err) {
      showToast(`Could not open the folder picker: ${cleanIpcError(err) || 'unknown error'}`)
    }
  }

  return (
    <div {...dialog.backdropProps} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 55 }}>
      <div {...dialog.panelProps} style={{ outline: 'none', width: 460, background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 id={dialog.titleId} style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
          {target.kind === 'linked_folder' ? 'Linked folder not found' : 'Imported folder not found'}
        </h2>
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          This path no longer resolves:
          <div style={{ marginTop: 6, padding: '8px 10px', borderRadius: 6, background: 'var(--bg-input)', fontFamily: 'Consolas, monospace', fontSize: 12.5, wordBreak: 'break-all' }}>
            {mask(target.deadPath)}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 6 }}>
            {loading
              ? 'Looking for candidates…'
              : searchFailed
                ? 'The search for the folder failed. Use Browse… to choose it yourself.'
                : candidates.length > 0
                  ? 'Found nearby folders with the same name:'
                  : 'No matching folder found nearby.'}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflow: 'auto' }}>
            {candidates.map((c) => (
              <button type="button"
                key={c.path}
                className="btn"
                disabled={relinking}
                onClick={() => void relinkTo(c.path)}
                style={{ justifyContent: 'flex-start', fontWeight: 500, fontSize: 13, wordBreak: 'break-all', height: 'auto', padding: '8px 10px' }}
              >
                {mask(c.path)}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" className="btn" onClick={closeRelink} disabled={relinking}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void browse()} disabled={relinking}>
            Browse&hellip;
          </button>
        </div>
      </div>
    </div>
  )
}
