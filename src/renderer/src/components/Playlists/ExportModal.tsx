import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../../state/store'
import { trapTabKey } from '../../lib/trapTabKey'
import { useKeepFocusWhileBusy } from '../../lib/useKeepFocusWhileBusy'
import { normalizeFolderPath } from '../../lib/folderPath'
import type { ExportPlaylistOption, ExportPreflight, ExportProgress, ExportResult } from '@shared/types'
import { folderNameProblem, suggestedFolderName } from '@shared/exportName'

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
  // Guide §14 "Folder name": a suggestion that follows the ticked playlists until the user edits it.
  const [folderName, setFolderName] = useState('')
  const [folderNameEdited, setFolderNameEdited] = useState(false)
  const [preflight, setPreflight] = useState<ExportPreflight | null>(null)
  const [safetyConfirmed, setSafetyConfirmed] = useState(false)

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

  useEffect(() => {
    if (!folderNameEdited) setFolderName(suggestedFolderName(chosen.map((o) => o.name)))
  }, [chosen, folderNameEdited])
  const nameErrorId = useId()

  // Free space and patient count for the checks below (re-run when the choice or folder changes).
  useEffect(() => {
    let cancelled = false
    // A new choice invalidates the last check (and any earlier safety confirmation).
    setPreflight(null)
    setSafetyConfirmed(false)
    window.api.export
      .preflight(destination, Array.from(selected))
      .then((r) => {
        if (!cancelled) setPreflight(r)
      })
      .catch(() => {
        // Couldn't measure: no free-space figure; the safety rule is still enforced when exporting.
        if (!cancelled) setPreflight({ freeBytes: null, patientCount: 0 })
      })
    return () => {
      cancelled = true
    }
  }, [destination, selected])

  // Guide §14: for three or more named patients, confirm the drive is kept safe (or hide names).
  const needsSafety = !hidePatientNames && (preflight?.patientCount ?? 0) >= 3
  // Media size plus ~5% headroom for the JSON files, summary and filesystem overhead.
  const neededBytes = Math.ceil(totalBytes * 1.05)
  const nameProblem = folderNameProblem(folderName)
  const blockedReason =
    selected.size === 0
      ? 'Nothing ticked to export'
      : !destination
        ? 'Choose where to save it'
        : nameProblem
          ? nameProblem
          : !preflight
            ? 'Checking the destination…'
            : preflight.freeBytes != null && preflight.freeBytes < neededBytes
              ? `Not enough free space (needs about ${formatBytes(neededBytes)}, ${formatBytes(preflight.freeBytes)} free)`
            : needsSafety && !safetyConfirmed
              ? 'Confirm the drive is kept safe, or turn on Hide patient names'
              : null

  async function pickDestination(): Promise<void> {
    const folder = await window.api.export.selectDestination()
    if (folder) setDestination(folder)
  }

  async function handleExport(): Promise<void> {
    if (!destination || selected.size === 0 || blockedReason) return
    setExporting(true)
    setError(null)
    try {
      const outcome = await window.api.export.run({
        playlistIds: Array.from(selected),
        hidePatientNames,
        destinationFolder: destination,
        folderName: folderName.trim(),
        confirmedSafe: safetyConfirmed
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
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 10 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Folder name</span>
                    <input
                      value={folderName}
                      disabled={exporting}
                      onChange={(e) => {
                        setFolderName(e.target.value)
                        // Clearing the box goes back to the suggested name.
                        setFolderNameEdited(e.target.value.trim() !== '')
                      }}
                      aria-invalid={!!nameProblem}
                      aria-describedby={nameErrorId}
                      style={{ height: 34, padding: '0 10px', borderRadius: 6, border: `1px solid ${nameProblem ? 'var(--danger)' : 'var(--border)'}`, background: 'var(--bg-input)', color: 'var(--text)', fontSize: 13.5 }}
                    />
                  </label>
                  <div id={nameErrorId} style={{ fontSize: 11.5, color: nameProblem ? 'var(--danger-text)' : 'var(--text-faint)', marginTop: 4 }}>
                    {nameProblem ?? 'If a folder with this name is already there, “(2)” is added so nothing is overwritten.'}
                  </div>
                </div>
                {needsSafety ? (
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--danger)' }}>
                    <input type="checkbox" checked={safetyConfirmed} disabled={exporting} onChange={(e) => setSafetyConfirmed(e.target.checked)} style={{ marginTop: 2 }} />
                    <span style={{ fontSize: 13 }}>
                      This export names {preflight?.patientCount} patients. I confirm the drive it goes on is kept safe.
                    </span>
                  </label>
                ) : null}
              </div>

              <div style={{ width: '45%', padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
                  Package preview
                </div>
                <div style={{ fontSize: 12.5, fontFamily: 'Consolas, monospace', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 3, overflow: 'auto' }}>
                  <div>export.json</div>
                  <div>summary.txt</div>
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
                {preflight?.freeBytes != null ? <> &middot; {formatBytes(preflight.freeBytes)} free</> : null}
              </div>
              {blockedReason && !exporting ? (
                <div role="status" style={{ fontSize: 12.5, color: 'var(--danger-text)' }}>
                  {blockedReason}
                </div>
              ) : null}
              <div style={{ flex: 1 }} />
              <button className="btn" onClick={onClose} disabled={exporting}>
                Cancel
              </button>
              <button className="btn btn-primary" disabled={!!blockedReason || exporting} onClick={() => void handleExport()}>
                {exporting ? 'Exporting…' : 'Export'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
