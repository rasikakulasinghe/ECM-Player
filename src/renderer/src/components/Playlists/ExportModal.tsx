import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { cleanIpcError } from '../../lib/ipcError'
import { reportFailure } from '../../lib/reportFailure'
import { useAppStore } from '../../state/store'
import { useModalDialog } from '../../lib/useModalDialog'
import { exportFileCount, formatBytes } from '../../lib/exportFileCount'
import { pushRecentFolder } from '../../lib/folderPath'
import { exportRequest } from '../../lib/exportRequest'
import { exportSize } from '../../lib/exportSize'
import type { ExportPlaylistOption, ExportPreflight, ExportProgress, ExportResult, PlaylistItemNode } from '@shared/types'
import { folderNameProblem, suggestedFolderName } from '@shared/exportName'
import { exportMasker } from '@shared/patientMask'
import { exportNeedsSafety } from '@shared/exportSafety'
import Masked from '../Masked'

export default function ExportModal({ initialPlaylistId, onClose }: { initialPlaylistId: number | null; onClose: () => void }): JSX.Element {
  const defaultHidePatientNames = useAppStore((s) => s.settings.hidePatientNames)
  const rememberLastExportFolder = useAppStore((s) => s.settings.rememberLastExportFolder)
  const recentExportFolders = useAppStore((s) => s.settings.recentExportFolders)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const patientNames = useAppStore((s) => s.patientNames)
  const missingVersion = useAppStore((s) => s.missingVersion)
  const [options, setOptions] = useState<ExportPlaylistOption[] | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set(initialPlaylistId !== null ? [initialPlaylistId] : []))
  const [hidePatientNamesChoice, setHidePatientNames] = useState(defaultHidePatientNames)
  // D4: while Hide patient names is on in Settings, the export always hides them (main enforces it too).
  const hidePatientNames = hidePatientNamesChoice || defaultHidePatientNames
  // F86: the Default export folder (Settings) applies whether or not the last folder is remembered.
  const [destination, setDestination] = useState<string | null>(recentExportFolders[0] ?? null)
  const [exporting, setExporting] = useState(false)
  // Guide §14 "Folder name": a suggestion that follows the ticked playlists until the user edits it.
  const [folderName, setFolderName] = useState('')
  const [folderNameEdited, setFolderNameEdited] = useState(false)
  const [preflight, setPreflight] = useState<ExportPreflight | null>(null)
  // F81: the patient count couldn't be read -- ask for the safety confirmation in case main needs it.
  const [preflightFailed, setPreflightFailed] = useState(false)
  const [safetyConfirmed, setSafetyConfirmed] = useState(false)
  // Guide §14 "2 · Contents" / "3 · Your data".
  const [trees, setTrees] = useState<Record<number, PlaylistItemNode[]>>({})
  const loadingTrees = useRef<Set<number>>(new Set())
  const [treeErrors, setTreeErrors] = useState<Set<number>>(new Set())
  const [excluded, setExcluded] = useState<Set<number>>(new Set())
  const [missing, setMissing] = useState<ReadonlySet<number>>(new Set())
  const [includeNotes, setIncludeNotes] = useState(true)
  const [includeBookmarks, setIncludeBookmarks] = useState(true)
  const [includeAnnotations, setIncludeAnnotations] = useState(true)

  // F90: the shared dialog wiring (focus in and back, Tab trap, Escape and backdrop; blocked while exporting).
  const { titleId, backdropProps, panelProps } = useModalDialog({ onClose, busy: exporting })
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const [result, setResult] = useState<ExportResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [listError, setListError] = useState<string | null>(null)

  // Answers asked for before the last refresh are ignored (N116).
  const refresh = useRef(0)
  useEffect(() => {
    const asked = ++refresh.current
    window.api.export
      .estimate()
      .then((list) => {
        if (asked !== refresh.current) return
        setOptions(list)
        setListError(null)
        // F81: a playlist gone meanwhile (e.g. the one the dialog was opened for) can't stay ticked unseen.
        setSelected((prev) => new Set([...prev].filter((id) => list.some((o) => o.id === id))))
      })
      .catch((err: unknown) => {
        if (asked === refresh.current) setListError(`Could not list the playlists: ${cleanIpcError(err) || 'unknown error'}`)
      })
    // Read again when missing files changed what the playlists show.
    setTrees({})
    setTreeErrors(new Set())
    loadingTrees.current = new Set()
  }, [missingVersion])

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
  const nameErrorId = useId()

  // Load the contents tree of each ticked playlist (once; failures shown per playlist).
  useEffect(() => {
    for (const id of selected) {
      if (trees[id] || loadingTrees.current.has(id)) continue
      const loading = loadingTrees.current
      loading.add(id)
      const wanted = (): boolean => loading === loadingTrees.current
      window.api.playlists
        .getTree(id)
        .then((d) => {
          if (!wanted()) return
          setTrees((prev) => ({ ...prev, [id]: d.items }))
          setTreeErrors((prev) => new Set([...prev].filter((e) => e !== id)))
        })
        .catch(() => {
          if (wanted()) setTreeErrors((prev) => new Set(prev).add(id))
        })
        .finally(() => loading.delete(id))
    }
  }, [selected, trees])

  function toggleItem(id: number): void {
    setExcluded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // Files still ticked, counted the way the export copies them: once per playlist (F80).
  const fileCount = useMemo(() => exportFileCount(chosen, trees, excluded, missing), [chosen, trees, excluded, missing])
  const tickedFileCount = fileCount.count
  // Files are ticked, but none of them is on this computer.
  const allMissing = tickedFileCount === 0 && missing.size > 0 && exportFileCount(chosen, trees, excluded).count > 0

  function renderItems(items: PlaylistItemNode[], depth: number, parentOff: boolean): JSX.Element[] {
    return items.map((item) => {
      const off = parentOff || excluded.has(item.id)
      const label = item.kind === 'recording' ? (item.recording?.fileName ?? 'Missing file') : (item.name ?? (item.kind === 'group' ? 'Group' : 'Folder'))
      return (
        <div key={item.id}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, paddingLeft: depth * 16, fontSize: 12.5, opacity: parentOff ? 0.5 : 1 }}>
            <input type="checkbox" checked={!off} disabled={exporting || parentOff} onChange={() => toggleItem(item.id)} />
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {item.kind === 'group' ? '▸ ' : item.kind === 'linked_folder' ? '📁 ' : ''}
              <Masked text={label} />
            </span>
          </label>
          {item.children.length > 0 ? renderItems(item.children, depth + 1, off) : null}
        </div>
      )
    })
  }
  const totalBytes = chosen.reduce((sum, o) => sum + o.estimatedBytes, 0)

  // With Hide patient names on, the suggestion has patient names/IDs masked the same way the export
  // masks them (E-40); toggling the switch re-suggests unless the user has typed their own name.
  const exportMask = useMemo(() => (hidePatientNames ? exportMasker(patientNames) : (text: string) => text), [hidePatientNames, patientNames])
  useEffect(() => {
    if (!folderNameEdited) setFolderName(exportMask(suggestedFolderName(chosen.map((o) => exportMask(o.name)))))
  }, [chosen, folderNameEdited, exportMask])

  // Free space and patient count for the checks below (re-run when the choice or folder changes).
  useEffect(() => {
    let cancelled = false
    // A new choice invalidates the last check (and any earlier safety confirmation).
    setPreflight(null)
    setPreflightFailed(false)
    setSafetyConfirmed(false)
    window.api.export
      .preflight(destination, Array.from(selected), Array.from(excluded))
      .then((r) => {
        if (cancelled) return
        setPreflight(r)
        setMissing(new Set(r.missingIds))
      })
      .catch(() => {
        // Couldn't measure: no free-space figure; the safety rule is still enforced when exporting.
        if (cancelled) return
        setPreflight({ freeBytes: null, patientCount: 0, neededBytes: null, drawingBytes: 0, missingIds: [] })
        setPreflightFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [destination, selected, excluded, missingVersion])

  // Guide §14: for three or more named patients, confirm the drive is kept safe (or hide names).
  // `confirmed` is passed as false on purpose: this asks whether the box must be shown at all, and
  // `blockedReason` below then waits for `safetyConfirmed`. When the count couldn't be read the box
  // is shown anyway, since main still requires it for three or more patients (F81).
  const needsSafety = exportNeedsSafety(hidePatientNames, preflightFailed ? Infinity : preflight?.patientCount ?? 0, false)
  // Main's exact figure once preflight answers (E-37), a scaled guess until then; ~5% headroom.
  const size = exportSize({ measuredBytes: preflight?.neededBytes ?? null, drawingBytes: includeAnnotations ? preflight?.drawingBytes : 0, totalBytes, anyExcluded: fileCount.anyExcluded })
  const neededBytes = size.neededBytes
  const nameProblem = folderNameProblem(folderName)
  // The export masks a typed folder name too (names hidden); say so when that changes it.
  const maskedFolderName = hidePatientNames && exportMask(folderName.trim()) !== folderName.trim() ? exportMask(folderName.trim()) : null
  const blockedReason =
    selected.size === 0 || (fileCount.complete && tickedFileCount === 0)
      ? allMissing && selected.size > 0
        ? 'None of the ticked files were found on this computer'
        : 'Nothing ticked to export'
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

  const leftOut = [
    { why: 'missing on this computer', names: result?.missingFiles ?? [] },
    { why: 'names stored inside could not be removed', names: result?.uncleanedFiles ?? [] }
  ].filter((group) => group.names.length > 0)

  async function pickDestination(): Promise<void> {
    try {
      const folder = await window.api.export.selectDestination()
      if (folder) setDestination(folder)
    } catch (err) {
      setError(`Could not open the folder picker: ${cleanIpcError(err) || 'unknown error'}`)
    }
  }

  async function handleExport(): Promise<void> {
    if (!destination || selected.size === 0 || blockedReason) return
    setExporting(true)
    setError(null)
    try {
      const outcome = await window.api.export.run(
        exportRequest({ selected, excluded, hidePatientNames, destination, folderName, safetyConfirmed, includeNotes, includeBookmarks, includeAnnotations })
      )
      setResult(outcome)
      if (rememberLastExportFolder) reportFailure(updateSettings({ recentExportFolders: pushRecentFolder(recentExportFolders, destination) }), 'Could not remember this folder.')
    } catch (err) {
      setError(cleanIpcError(err))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div
      {...backdropProps}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 44 }}>
      <div
        {...panelProps}
        aria-busy={exporting}
        style={{ outline: 'none', width: 760, maxHeight: '85%', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
          <h2 id={titleId} style={{ flex: 1, margin: 0, fontSize: 17, fontWeight: 600 }}>Export playlists</h2>
          <button type="button" className="icon-btn" onClick={onClose} disabled={exporting} aria-label="Close">
            &#10005;
          </button>
        </div>

        {result ? (
          <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--mark-green)' }}>Export complete</div>
            <div style={{ fontSize: 14 }}>
              {result.fileCount} file{result.fileCount === 1 ? '' : 's'} &middot; {formatBytes(result.totalBytes)}
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', wordBreak: 'break-all' }}><Masked text={result.destinationPath} /></div>
            {leftOut.map(({ why, names }) => (
              <div key={why} role="status" style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--warning)', color: 'var(--warning)', fontSize: 13 }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>
                  {names.length} file{names.length === 1 ? '' : 's'} left out ({why})
                </div>
                <ul style={{ margin: 0, paddingLeft: 18, maxHeight: 140, overflow: 'auto' }}>
                  {names.map((name, i) => (
                    <li key={i}>
                      <Masked text={name} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-primary" onClick={onClose}>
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
                    1 · Playlists to export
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
                          <div style={{ fontSize: 14, fontWeight: 600 }}><Masked text={o.name} /></div>
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            {o.itemCount} item{o.itemCount === 1 ? '' : 's'} &middot; {formatBytes(o.estimatedBytes)}
                          </div>
                        </div>
                      </label>
                    ))}
                    {options && options.length === 0 ? <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No playlists yet.</div> : null}
                  </div>
                </div>

                {chosen.length > 0 ? (
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>
                      2 · Contents
                    </div>
                    <div style={{ maxHeight: 180, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 4, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--border)' }}>
                      {chosen.map((o) => (
                        <div key={o.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                            <Masked text={o.name} />
                          </div>
                          {trees[o.id] ? (
                            renderItems(trees[o.id], 0, false)
                          ) : treeErrors.has(o.id) ? (
                            <div style={{ fontSize: 12, color: 'var(--danger-text)' }}>Couldn&rsquo;t read this playlist&rsquo;s contents; all of it will be exported.</div>
                          ) : (
                            <div style={{ fontSize: 12, color: 'var(--text-faint)' }}>Loading…</div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>
                    3 · Your data
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input type="checkbox" checked={includeNotes} disabled={exporting} onChange={(e) => setIncludeNotes(e.target.checked)} />
                      Video notes
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input type="checkbox" checked={includeBookmarks} disabled={exporting} onChange={(e) => setIncludeBookmarks(e.target.checked)} />
                      Bookmarks
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input type="checkbox" checked={includeAnnotations} disabled={exporting} onChange={(e) => setIncludeAnnotations(e.target.checked)} />
                      Annotations (pictures stay re-editable)
                    </label>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>&#10003; Video &amp; picture files and patient records are always included.</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-faint)' }}>Tags and player view settings aren&rsquo;t included in exports yet.</div>
                  </div>
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)' }}>
                  <input type="checkbox" checked={hidePatientNames} disabled={exporting || defaultHidePatientNames} onChange={(e) => setHidePatientNames(e.target.checked)} />
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>Hide patient names</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Names become Patient 01, 02&hellip; and folders P01, P02&hellip;
                      {defaultHidePatientNames ? ' Always on while Hide patient names is on in Settings.' : ''}
                    </div>
                  </div>
                </label>
                {hidePatientNames && (includeNotes || includeBookmarks) ? (
                  <div role="note" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: -8 }}>
                    Patient names and IDs in video note and bookmark text are replaced too, but only those of patients in your library are found, so still check the text.
                  </div>
                ) : null}

                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>
                    Save to
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <div style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-input)', fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {destination ? <Masked text={destination} /> : 'Choose a folder…'}
                    </div>
                    <button type="button" className="btn" disabled={exporting} onClick={() => void pickDestination()}>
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
                    {nameProblem ??
                      (maskedFolderName !== null
                        ? `Will be saved as “${maskedFolderName}” — patient details are hidden.`
                        : 'If a folder with this name is already there, “(2)” is added so nothing is overwritten.')}
                  </div>
                </div>
                {needsSafety ? (
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--danger)' }}>
                    <input type="checkbox" checked={safetyConfirmed} disabled={exporting} onChange={(e) => setSafetyConfirmed(e.target.checked)} style={{ marginTop: 2 }} />
                    <span style={{ fontSize: 13 }}>
                      {preflightFailed
                        ? 'The number of patients in this export couldn’t be checked. I confirm the drive it goes on is kept safe.'
                        : `This export names ${preflight?.patientCount} patients. I confirm the drive it goes on is kept safe.`}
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
                  <div>notes.json{includeNotes ? '' : ' (empty)'}</div>
                  <div>bookmarks.json{includeBookmarks ? '' : ' (empty)'}</div>
                  <div style={{ marginTop: 4 }}>playlists/</div>
                  {chosen.map((o) => (
                    <div key={o.id} style={{ paddingLeft: 14 }}>
                      {hidePatientNames ? exportMask(o.name) : <Masked text={o.name} />}.json
                    </div>
                  ))}
                  <div>annotations.json{includeAnnotations ? '' : ' (empty)'}</div>
                  {includeAnnotations ? <div>annotations/ (original pictures)</div> : null}
                  <div style={{ marginTop: 4 }}>media/</div>
                  <div style={{ paddingLeft: 14, color: 'var(--text-faint)' }}>&lt;playlist&gt;/&lt;patient&gt;/video, image&hellip;</div>
                </div>
              </div>
            </div>

            {error ?? listError ? <div style={{ padding: '10px 16px', color: 'var(--danger-text)', fontSize: 13 }}><Masked text={error ?? listError ?? ''} /></div> : null}

            {exporting ? (
              <div style={{ padding: '0 16px 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div role="progressbar" aria-label="Export progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0} style={{ height: 6, borderRadius: 3, background: 'var(--bg-input)', overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      background: 'var(--accent)',
                      width: `${progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0}%`,
                      transition: 'width .15s'
                    }}
                  />
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}><Masked text={progress?.label} /></div>
              </div>
            ) : null}

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 14, borderTop: '1px solid var(--border)' }}>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                {selected.size} playlist{selected.size === 1 ? '' : 's'} &middot; {tickedFileCount} file{tickedFileCount === 1 ? '' : 's'} &middot; {size.upTo ? 'up to ' : ''}
                {formatBytes(size.footerBytes)}
                {preflight?.freeBytes != null ? <> &middot; {formatBytes(preflight.freeBytes)} free</> : null}
              </div>
              {blockedReason && !exporting ? (
                <div role="status" style={{ fontSize: 12.5, color: 'var(--danger-text)' }}>
                  {blockedReason}
                </div>
              ) : null}
              <div style={{ flex: 1 }} />
              <button type="button" className="btn" onClick={onClose} disabled={exporting}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={!!blockedReason || exporting} onClick={() => void handleExport()}>
                {exporting ? 'Exporting…' : 'Export'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
