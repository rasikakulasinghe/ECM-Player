import { useEffect, useMemo, useRef, useState } from 'react'
import { cleanIpcError } from '../../lib/ipcError'
import { createLatestRequest } from '../../lib/latestRequest'
import { refreshAfterMissing, useAppStore } from '../../state/store'
import { useModalDialog } from '../../lib/useModalDialog'
import type {
  ImportConflicts,
  ImportProgress,
  ImportResolutions,
  ImportRunResult,
  ImportVerifyResult,
  PatientConflictResolution,
  PlaylistConflictResolution
} from '@shared/types'
import { usePatientMask } from '../../lib/usePatientMask'
import { maskedPatientName } from '@shared/patientMask'
import { errorWithoutPaths } from '../../lib/ipcError'
import { filesLeftOutGroups, leftOutMessage, verifyHeading } from '../../lib/importCheck'

type Step = 'check' | 'resolve' | 'run' | 'done'
/** What the step bar shows for each step (F82: not the raw ids). */
const STEP_LABELS: Record<Step, string> = { check: 'Check', resolve: 'Choose', run: 'Import', done: 'Done' }

/** An ISO timestamp as a date in the user's locale (the raw value if it doesn't parse). */
function localDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString()
}

/** Numbers every check and import, also across openings of the dialog. */
let lastRun = 0

export default function ImportModal(): JSX.Element | null {
  const open = useAppStore((s) => s.importOpen)
  const initialFolder = useAppStore((s) => s.importInitialFolder)
  const closeImport = useAppStore((s) => s.closeImport)
  const loadPatients = useAppStore((s) => s.loadPatients)
  const loadSettings = useAppStore((s) => s.loadSettings)
  const showToast = useAppStore((s) => s.showToast)

  const [step, setStep] = useState<Step>('check')
  const [folder, setFolder] = useState<string | null>(null)
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  /** The check or import shown now: progress of an earlier one is ignored (N66). */
  const shownRun = useRef(0)
  const [verifyResult, setVerifyResult] = useState<ImportVerifyResult | null>(null)
  const [conflicts, setConflicts] = useState<ImportConflicts | null>(null)
  const [patientChoices, setPatientChoices] = useState<Record<string, PatientConflictResolution>>({})
  const [playlistChoices, setPlaylistChoices] = useState<Record<string, PlaylistConflictResolution>>({})
  // The package's patients need not be in the library yet, so their names are added to what is hidden.
  const mask = usePatientMask(verifyResult?.patients)
  const hideNames = useAppStore((s) => s.settings.hidePatientNames)
  // Package names aren't in the local library, so with names hidden both sides show the id label.
  const maskedPatientLabel = (id: string, name: string): string => (hideNames ? maskedPatientName(id) : name)
  const [runResult, setRunResult] = useState<ImportRunResult | null>(null)
  // Guide §15 "Copy files to": keep the suggested folder or pick another (null = suggested).
  const [copyTo, setCopyTo] = useState<string | null>(null)
  const [suggestedCopyTo, setSuggestedCopyTo] = useState('')
  useEffect(() => {
    if (open) void window.api.import.defaultCopyTo().then(setSuggestedCopyTo).catch(() => undefined)
  }, [open])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Until the package is checked its patient names are unknown, so nothing that may hold one is shown.
  const namesKnown = !hideNames || !!verifyResult
  // Which check owns the screen: a slower one for a folder since replaced is dropped (CR-21).
  const verifyRequest = useRef(createLatestRequest())
  // F82: a conflict check still running when the dialog is closed and reopened must not land on the new session.
  const resolveRequest = useRef(createLatestRequest())

  useEffect(() => {
    if (!open) return
    // N129: a folder that arrives while an import runs must not reset it, or let a second one start.
    if (step === 'run') return
    verifyRequest.current.begin()
    resolveRequest.current.begin()
    setBusy(false)
    setStep('check')
    setFolder(initialFolder)
    setProgress(null)
    setVerifyResult(null)
    setConflicts(null)
    setPatientChoices({})
    setPlaylistChoices({})
    setRunResult(null)
    setCopyTo(null)
    setError(null)
    if (initialFolder) void runVerify(initialFolder)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFolder])

  useEffect(() => {
    if (!open) return
    return window.api.import.onProgress((p) => {
      if (p.run === shownRun.current) setProgress(p)
    })
  }, [open])

  async function pickFolder(): Promise<void> {
    let picked: string | null
    try {
      picked = await window.api.import.selectPackageFolder()
    } catch (err) {
      setError(`Could not open the folder picker: ${cleanIpcError(err)}`)
      return
    }
    if (picked) {
      // The previous package's verification and conflicts must not carry over to the new folder (E-69).
      setConflicts(null)
      setFolder(picked)
      // Run from here, not from a change of `folder`: picking the same folder again checks it again.
      await runVerify(picked)
    }
  }

  async function runVerify(path: string): Promise<void> {
    const token = verifyRequest.current.begin()
    setBusy(true)
    setError(null)
    setVerifyResult(null)
    try {
      const result = await window.api.import.verify(path, (shownRun.current = ++lastRun))
      if (verifyRequest.current.isLatest(token)) setVerifyResult(result)
    } catch (err) {
      if (verifyRequest.current.isLatest(token)) setError(cleanIpcError(err))
    } finally {
      if (verifyRequest.current.isLatest(token)) setBusy(false)
    }
  }

  async function continueToResolve(): Promise<void> {
    if (!folder) return
    const token = resolveRequest.current.begin()
    setBusy(true)
    setError(null)
    try {
      const result = await window.api.import.resolveConflicts(folder)
      if (!resolveRequest.current.isLatest(token)) return
      setConflicts(result)
      // Left empty on purpose -- the user must explicitly pick a resolution
      // for each conflict (merge or keep-separate) before Import enables;
      // pre-filling a default would let it proceed without that choice.
      setPatientChoices({})
      setPlaylistChoices({})
      setStep('resolve')
    } catch (err) {
      if (resolveRequest.current.isLatest(token)) setError(cleanIpcError(err))
    } finally {
      if (resolveRequest.current.isLatest(token)) setBusy(false)
    }
  }

  const allResolved = useMemo(() => {
    if (!conflicts) return true
    const patientsOk = conflicts.patientConflicts.every((c) => !!patientChoices[c.importedId])
    const playlistsOk = conflicts.playlistConflicts.every((c) => !!playlistChoices[c.index])
    return patientsOk && playlistsOk
  }, [conflicts, patientChoices, playlistChoices])

  async function runImport(): Promise<void> {
    if (!folder) return
    setStep('run')
    setBusy(true)
    setError(null)
    // F82: the bar starts empty, not where the last attempt stopped.
    setProgress(null)
    let result: ImportRunResult
    try {
      const resolutions: ImportResolutions = { patients: patientChoices, playlists: playlistChoices, copyTo }
      result = await window.api.import.run(folder, resolutions, (shownRun.current = ++lastRun))
    } catch (err) {
      setError(cleanIpcError(err))
      setStep('resolve')
      setBusy(false)
      return
    }
    setRunResult(result)
    setStep('done')
    setBusy(false)
    // The import has committed: a failed reload must not read as a failed import (E-44).
    // The last step reads the playlists, bookmarks, notes and Play all queue again.
    void Promise.allSettled([loadPatients(), loadSettings()]).then(refreshAfterMissing)
  }

  function finish(): void {
    if (runResult) showToast(`Imported ${runResult.recordings} file${runResult.recordings === 1 ? '' : 's'}.`)
    closeImport()
  }

  // Closing is blocked only while the import itself runs (matching the hidden ✕ and inert backdrop then).
  const dialog = useModalDialog({
    // On the done step, closing goes through finish() so the result toast still shows.
    onClose: step === 'done' ? finish : closeImport,
    busy: step === 'run',
    keepFocus: busy || step === 'run', // verify/resolve also disable the buttons
    open
  })

  if (!open) return null

  const badFiles = verifyResult?.files.filter((f) => f.status === 'mismatch' || f.status === 'missing') ?? []
  const leftOut = runResult ? leftOutMessage(runResult) : null

  return (
    <div {...dialog.backdropProps} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}>
      <div {...dialog.panelProps} style={{ outline: 'none', width: 620, maxHeight: '85%', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
          <h2 id={dialog.titleId} style={{ flex: 1, margin: 0, fontSize: 17, fontWeight: 600 }}>Import a package</h2>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginRight: 10 }}>
            {(['check', 'resolve', 'run', 'done'] as Step[]).map((s, i) => (
              <span key={s} style={{ color: step === s ? 'var(--accent-light)' : 'var(--text-faint)', fontWeight: step === s ? 700 : 400 }}>
                {i > 0 ? ' → ' : ''}
                {STEP_LABELS[s]}
              </span>
            ))}
          </div>
          {step !== 'run' ? (
            <button type="button" className="icon-btn" onClick={step === 'done' ? finish : closeImport} aria-label="Close">
              &#10005;
            </button>
          ) : null}
        </div>

        <div style={{ padding: 20, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {step === 'check' ? (
            <>
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-input)', fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {folder ? (namesKnown ? mask(folder) : 'Package folder chosen (path hidden)') : 'Choose an exported package folder (contains export.json)…'}
                </div>
                <button type="button" className="btn" onClick={() => void pickFolder()} disabled={busy}>
                  Browse&hellip;
                </button>
              </div>

              {busy ? <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>Verifying checksums…</div> : null}
              {error ? <div style={{ color: 'var(--danger-text)', fontSize: 13 }}>{namesKnown ? mask(error) : errorWithoutPaths(error, folder)}</div> : null}

              {verifyResult ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 15, fontWeight: 600, color: verifyResult.ok ? 'var(--mark-green)' : verifyResult.badFileCount > 0 ? 'var(--danger-text)' : 'var(--text)' }}>
                    {verifyHeading(verifyResult)}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    {verifyResult.patients.length} patient{verifyResult.patients.length === 1 ? '' : 's'} &middot; {verifyResult.playlistNames.length} playlist
                    {verifyResult.playlistNames.length === 1 ? '' : 's'} &middot; {verifyResult.files.length} file{verifyResult.files.length === 1 ? '' : 's'}
                  </div>
                  {verifyResult.unverifiedCount > 0 ? (
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                      The export holds no checksums for these files, so the app can&rsquo;t tell whether they are damaged. They are imported.
                    </div>
                  ) : null}
                  {verifyResult.badFileCount > 0 ? (
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                      You can still continue: the files below are left out and the rest is imported.
                    </div>
                  ) : null}
                  {badFiles.length > 0 ? (
                    <div style={{ maxHeight: 160, overflow: 'auto', border: '1px solid var(--danger)', borderRadius: 8, padding: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {badFiles.map((f) => (
                        <div key={f.relativePath} style={{ fontSize: 12.5, color: 'var(--danger-text)' }}>
                          {f.status === 'missing' ? 'Missing: ' : 'Checksum mismatch: '}
                          {mask(f.relativePath)}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}

          {step === 'resolve' ? (
            <>
              {conflicts?.alreadyImportedAt ? (
                <div role="status" style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-input)', fontSize: 13.5 }}>
                  This package was imported on {localDate(conflicts.alreadyImportedAt)}. Importing it again adds only what is missing.
                </div>
              ) : null}
              {error ? <div style={{ color: 'var(--danger-text)', fontSize: 13 }}>{mask(error)}</div> : null}
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>Copy files to</div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <div
                    title={mask(copyTo ?? suggestedCopyTo)}
                    style={{ flex: 1, minWidth: 0, padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-input)', fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                  >
                    {copyTo || suggestedCopyTo ? mask(copyTo ?? suggestedCopyTo) : 'The app’s own _Imported folder'}
                  </div>
                  <button type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      void window.api.import
                        .selectCopyTo()
                        .then((picked) => picked && setCopyTo(picked))
                        .catch((err: unknown) => setError(`Could not open the folder picker: ${cleanIpcError(err)}`))
                    }
                  >
                    Change&hellip;
                  </button>
                  {copyTo ? (
                    <button type="button" className="btn" disabled={busy} onClick={() => setCopyTo(null)} title="Use the suggested folder">
                      Use default
                    </button>
                  ) : null}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-faint)', marginTop: 4 }}>Keep this folder after importing; the videos stay there.</div>
              </div>
              {/* Exports don't include view settings yet (deferred §14 "Your data" work) -- shown off, per the guide. */}
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-muted)' }}>
                <input type="checkbox" checked={false} disabled readOnly />
                Apply view settings from the export (exports don&rsquo;t include view settings yet)
              </label>
              {conflicts && conflicts.patientConflicts.length === 0 && conflicts.playlistConflicts.length === 0 ? (
                <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>No conflicts found -- ready to import.</div>
              ) : null}
              {conflicts?.settledPatients.map((c) => (
                <div key={c.importedId} style={{ fontSize: 13.5, color: 'var(--text-muted)' }}>
                  Patient ID <b>{mask(c.importedId)}</b> goes to <b>{maskedPatientLabel(c.localId, c.localName)}</b>, as when this package was imported before.
                </div>
              ))}
              {conflicts?.patientConflicts.map((c) => (
                <div key={c.importedId} style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 13.5 }}>
                    Patient ID <b>{mask(c.importedId)}</b> is already used locally as <b>{maskedPatientLabel(c.importedId, c.localName)}</b>, but this package has it as <b>{maskedPatientLabel(c.importedId, c.importedName)}</b>.
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button"
                      className="btn"
                      style={patientChoices[c.importedId] === 'keep-separate' ? { border: '1px solid var(--accent)', color: 'var(--accent-light)' } : undefined}
                      onClick={() => setPatientChoices((prev) => ({ ...prev, [c.importedId]: 'keep-separate' }))}
                    >
                      Keep separate (new ID, e.g. {mask(c.importedId)}-2)
                    </button>
                    <button type="button"
                      className="btn"
                      style={patientChoices[c.importedId] === 'merge' ? { border: '1px solid var(--accent)', color: 'var(--accent-light)' } : undefined}
                      onClick={() => setPatientChoices((prev) => ({ ...prev, [c.importedId]: 'merge' }))}
                    >
                      Merge into {maskedPatientLabel(c.importedId, c.localName)}
                    </button>
                  </div>
                </div>
              ))}
              {conflicts?.playlistConflicts.map((c) => (
                <div key={c.index} style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 13.5 }}>
                    {c.occurrence > 1 || c.localName !== c.importedName ? (
                      <>
                        The package&rsquo;s playlist <b>{mask(c.importedName)}</b>
                        {c.occurrence > 1 ? ` (number ${c.occurrence} of that name)` : ''} can be merged into your playlist <b>{mask(c.localName)}</b>.
                      </>
                    ) : (
                      <>
                        A local playlist is already named <b>{mask(c.importedName)}</b>.
                      </>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button"
                      className="btn"
                      style={playlistChoices[c.index] === 'keep-separate' ? { border: '1px solid var(--accent)', color: 'var(--accent-light)' } : undefined}
                      onClick={() => setPlaylistChoices((prev) => ({ ...prev, [c.index]: 'keep-separate' }))}
                    >
                      Keep both
                    </button>
                    <button type="button"
                      className="btn"
                      style={playlistChoices[c.index] === 'merge' ? { border: '1px solid var(--accent)', color: 'var(--accent-light)' } : undefined}
                      onClick={() => setPlaylistChoices((prev) => ({ ...prev, [c.index]: 'merge' }))}
                    >
                      Merge
                    </button>
                  </div>
                </div>
              ))}
            </>
          ) : null}

          {step === 'run' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 15 }}>Importing&hellip;</div>
              <div role="progressbar" aria-label="Import progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0} style={{ height: 8, borderRadius: 4, background: 'var(--bg-input)', overflow: 'hidden' }}>
                <div
                  style={{
                    height: '100%',
                    background: 'var(--accent)',
                    width: `${progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0}%`,
                    transition: 'width .15s'
                  }}
                />
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{mask(progress?.label ?? '')}</div>
            </div>
          ) : null}

          {step === 'done' && runResult ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--mark-green)' }}>Import complete</div>
              <div style={{ fontSize: 14 }}>
                {runResult.patients} patient{runResult.patients === 1 ? '' : 's'} &middot; {runResult.playlists} playlist{runResult.playlists === 1 ? '' : 's'} &middot;{' '}
                {runResult.recordings} file{runResult.recordings === 1 ? '' : 's'} &middot; {runResult.notes} note{runResult.notes === 1 ? '' : 's'} &middot; {runResult.bookmarks} bookmark
                {runResult.bookmarks === 1 ? '' : 's'}
                {runResult.annotations > 0 ? ` · ${runResult.annotations} re-editable drawing${runResult.annotations === 1 ? '' : 's'}` : ''}
              </div>
              {leftOut ? <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{leftOut}</div> : null}
              {filesLeftOutGroups(runResult.filesLeftOut).map((g) => (
                <div key={g.title} role="status" style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--warning)', color: 'var(--warning)', fontSize: 13 }}>
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>{g.title}</div>
                  <ul style={{ margin: 0, paddingLeft: 18, maxHeight: 140, overflow: 'auto', wordBreak: 'break-all' }}>
                    {g.relativePaths.map((path) => (
                      <li key={path}>{mask(path)}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: 14, borderTop: '1px solid var(--border)' }}>
          {step === 'check' ? (
            <>
              <button type="button" className="btn" onClick={closeImport}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={!verifyResult || busy} onClick={() => void continueToResolve()}>
                Continue
              </button>
            </>
          ) : null}
          {step === 'resolve' ? (
            <>
              <button type="button" className="btn" onClick={() => setStep('check')}>
                Back
              </button>
              <button type="button" className="btn btn-primary" disabled={!allResolved || busy} onClick={() => void runImport()}>
                Import
              </button>
            </>
          ) : null}
          {step === 'done' ? (
            <>
              {runResult && runResult.playlistIds.length > 0 ? (
                <button type="button"
                  className="btn"
                  onClick={() => {
                    const id = runResult.playlistIds[0]
                    finish()
                    useAppStore.getState().setTab('playlists')
                    void useAppStore.getState().selectPlaylist(id)
                  }}
                >
                  {runResult.playlistIds.length > 1 ? 'Open the first playlist' : 'Open playlist'}
                </button>
              ) : null}
              <button type="button" className="btn btn-primary" onClick={finish}>
                Done
              </button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}
