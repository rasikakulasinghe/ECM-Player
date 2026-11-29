import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../../state/store'
import { trapTabKey } from '../../lib/trapTabKey'
import { useKeepFocusWhileBusy } from '../../lib/useKeepFocusWhileBusy'
import { normalizeFolderPath } from '../../lib/folderPath'
import type { ExportPlaylistOption, ExportProgress, ExportResult } from '@shared/types'

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`
}

export default function ExportModal({ initialPlaylistId, onClose }: { initialPlaylistId: number | null; onClose: () => void }): JSX.Element {
  const defaultHidePatientNames = useAppStore((s) => s.settings.hidePatientNames)
  const rememberLastExportFolder = useAppStore((s) => s.settings.rememberLastExportFolder)
  const recentExportFolders = useAppStore((s) => s.settings.recentExportFolders)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const [options, setOptions] = useState<ExportPlaylistOption[] | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set(initialPlaylistId !== null ? [initialPlaylistId] : []))
  const [hidePatientNames, setHidePatientNames] = useState(defaultHidePatientNames)
  const [destination, setDestination] = useState<string | null>(
    rememberLastExportFolder ? recentExportFolders[0] ?? null : null
  )
  const [exporting, setExporting] = useState(false)

  // Restore focus to whatever had it before this dialog opened (a keyboard
  // or screen-reader user otherwise loses focus to a removed node on close).
  // Captured during the first render: an `autoFocus` child takes focus during
  // commit, before any effect could read the original element.
  const [previouslyFocused] = useState(() => document.activeElement as HTMLElement | null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useKeepFocusWhileBusy(dialogRef, exporting)
  useEffect(() => {
    dialogRef.current?.focus()
    return () => previouslyFocused?.focus()
  }, [])
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const [result, setResult] = useState<ExportResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.api.export.estimate().then(setOptions)
  }, [])

  useEffect(() => window.api.export.onProgress(setProgress), [])

  function toggle(id: number): void {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const chosen = useMemo(() => (options ?? []).filter((o) => selected.has(o.id)), [options, selected])
  const totalBytes = chosen.reduce((sum, o) => sum + o.estimatedBytes, 0)
  const totalFiles = chosen.reduce((sum, o) => sum + o.itemCount, 0)

  async function pickDestination(): Promise<void> {
    const folder = await window.api.export.selectDestination()
    if (folder) setDestination(folder)
  }

  async function handleExport(): Promise<void> {
    if (!destination || selected.size === 0) return
    setExporting(true)
    setError(null)
    try {
      const outcome = await window.api.export.run({
        playlistIds: Array.from(selected),
        hidePatientNames,
        destinationFolder: destination
      })
      setResult(outcome)
      if (rememberLastExportFolder) {
        const norm = normalizeFolderPath(destination)
        const next = [destination, ...recentExportFolders.filter((f) => normalizeFolderPath(f) !== norm)].slice(0, 5)
        void updateSettings({ recentExportFolders: next })
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div
      onMouseDown={(e) => {
        // A press on the backdrop itself keeps focus in the dialog (otherwise it lands on <body>).
        if (e.target === e.currentTarget) e.preventDefault()
      }}
      onClick={() => !exporting && onClose()}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 40 }}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={exporting}
        data-busy={exporting ? 'true' : undefined}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          trapTabKey(e)
          if (e.key !== 'Escape') return
          // Keep App.tsx's window-level Escape handler from also acting on this press.
          e.stopPropagation()
          if (!exporting) onClose()
        }}
        style={{ outline: 'none', width: 760, maxHeight: '85%', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
          <h2 id={titleId} style={{ flex: 1, margin: 0, fontSize: 17, fontWeight: 600 }}>Export playlists</h2>
          <button className="icon-btn" onClick={onClose} disabled={exporting} aria-label="Close">
            &#10005;
          </button>
        </div>

        {result ? (
          <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--mark-green)' }}>Export complete</div>
            <div style={{ fontSize: 14 }}>
              {result.fileCount} file{result.fileCount === 1 ? '' : 's'} &middot; {formatBytes(result.totalBytes)}
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', wordBreak: 'break-all' }}>{result.destinationPath}</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn btn-primary" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'auto' }}>
              <div style={{ width: '55%', padding: 16, display: 'flex', flexDirection: 'column', gap: 14, borderRight: '1px solid var(--border)' }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>
                    Playlists to export
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {(options ?? []).map((o) => (
                      <label
                        key={o.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          padding: '10px 12px',
                          borderRadius: 8,
                          border: selected.has(o.id) ? '1px solid var(--accent)' : '1px solid var(--border)',
                          background: selected.has(o.id) ? 'rgba(47,163,191,.12)' : 'transparent',
                          cursor: 'pointer'
                        }}
                      >
                        <input type="checkbox" checked={selected.has(o.id)} disabled={exporting} onChange={() => toggle(o.id)} />
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 14, fontWeight: 600 }}>{o.name}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {o.itemCount} item{o.itemCount === 1 ? '' : 's'} &middot; {formatBytes(o.estimatedBytes)}
                          </div>
                        </div>
                      </label>
                    ))}
                    {options && options.length === 0 ? <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No playlists yet.</div> : null}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>
                    Included in the package
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                    <div>&#10003; Video &amp; picture files</div>
                    <div>&#10003; Video notes</div>
                    <div>&#10003; Bookmarks</div>
                    <div>&#10003; Patient records</div>
                  </div>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)' }}>
                  <input type="checkbox" checked={hidePatientNames} disabled={exporting} onChange={(e) => setHidePatientNames(e.target.checked)} />
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>Hide patient names</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Names become Patient 01, 02&hellip; and folders P01, P02&hellip;</div>
                  </div>
                </label>

                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>
                    Save to
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <div style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-input)', fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {destination ?? 'Choose a folder…'}
                    </div>
                    <button className="btn" disabled={exporting} onClick={() => void pickDestination()}>
                      Browse&hellip;
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ width: '45%', padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
                  Package preview
                </div>
                <div style={{ fontSize: 12.5, fontFamily: 'Consolas, monospace', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3, overflow: 'auto' }}>
                  <div>export.json</div>
                  <div>patients.json</div>
                  <div>notes.json</div>
                  <div>bookmarks.json</div>
                  <div style={{ marginTop: 4 }}>playlists/</div>
                  {chosen.map((o) => (
                    <div key={o.id} style={{ paddingLeft: 14 }}>
                      {o.name}.json
                    </div>
                  ))}
                  <div style={{ marginTop: 4 }}>media/</div>
                  <div style={{ paddingLeft: 14, color: 'var(--text-faint)' }}>&lt;patient&gt;/video, image&hellip;</div>
                </div>
              </div>
            </div>

            {error ? <div style={{ padding: '10px 16px', color: 'var(--danger-text)', fontSize: 13 }}>{error}</div> : null}

            {exporting ? (
              <div style={{ padding: '0 16px 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ height: 6, borderRadius: 3, background: 'var(--bg-input)', overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      background: 'var(--accent)',
                      width: `${progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0}%`,
                      transition: 'width .15s'
                    }}
                  />
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{progress?.label ?? ''}</div>
              </div>
            ) : null}

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 14, borderTop: '1px solid var(--border)' }}>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                {selected.size} playlist{selected.size === 1 ? '' : 's'} &middot; {totalFiles} file{totalFiles === 1 ? '' : 's'} &middot; {formatBytes(totalBytes)}
              </div>
              <div style={{ flex: 1 }} />
              <button className="btn" onClick={onClose} disabled={exporting}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={selected.size === 0 || !destination || exporting} onClick={() => void handleExport()}>
                {exporting ? 'Exporting…' : 'Export'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
