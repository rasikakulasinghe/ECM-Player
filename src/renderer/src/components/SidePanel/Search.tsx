import { useEffect, useMemo, useRef, useState } from 'react'
import { reportFailure } from '../../lib/reportFailure'
import { useAppStore } from '../../state/store'
import { badgeFor } from '../../lib/badge'
import Masked from '../Masked'
import { activateOnKey } from '../../lib/activateOnKey'
import { maskForDisplay, usePatientMask } from '../../lib/usePatientMask'
import { effectiveSourceFilter, filterPatients, folderLabel } from '../../lib/patientSearch'

/** Guide §9: the small ribbon next to a patient or recording. Module-level so a toggle doesn't remount it (keeps focus). */
function Ribbon({ on, label, onToggle }: { on: boolean; label: string; onToggle: (e: React.MouseEvent) => void }): JSX.Element {
  return (
    <button
      type="button"
      className="icon-btn"
      aria-pressed={on}
      aria-label={on ? `Remove bookmark: ${label}` : `Bookmark ${label}`}
      title={on ? 'Remove bookmark' : 'Bookmark'}
      onClick={onToggle}
      onKeyDown={(e) => e.stopPropagation()}
      style={{ width: 26, height: 26, flex: 'none', color: on ? 'var(--accent-light)' : 'var(--text-faint)' }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden="true">
        <path d="M6 3h12v18l-6-4.5L6 21z" />
      </svg>
    </button>
  )
}

export default function Search(): JSX.Element {
  const patients = useAppStore((s) => s.patients)
  const query = useAppStore((s) => s.query)
  const setQuery = useAppStore((s) => s.setQuery)
  const selectRecording = useAppStore((s) => s.selectRecording)
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const scanning = useAppStore((s) => s.scanning)
  const scanError = useAppStore((s) => s.scanError)
  const rescan = useAppStore((s) => s.rescan)
  const marks = useAppStore((s) => s.marks)
  const loadMarks = useAppStore((s) => s.loadMarks)
  const addMark = useAppStore((s) => s.addMark)
  const removeMark = useAppStore((s) => s.removeMark)
  const showUndoToast = useAppStore((s) => s.showUndoToast)
  useEffect(() => {
    void loadMarks()
  }, [loadMarks])
  /** Guide §9: the small ribbon bookmarks a patient or recording; clicking it again removes it (with Undo). */
  // F84: one toggle per ribbon at a time -- a double click must not add two bookmarks.
  const toggling = useRef(new Set<string>())
  function toggleBookmark(e: React.MouseEvent, kind: 'patient' | 'file', refId: string): void {
    e.stopPropagation()
    const key = `${kind}:${refId}`
    if (toggling.current.has(key)) return
    toggling.current.add(key)
    const done = (): void => {
      toggling.current.delete(key)
    }
    const existing = marks.find((m) => m.kind === kind && m.refId === refId)
    if (!existing) {
      reportFailure(addMark(kind, refId, '').finally(done), 'Could not add the bookmark.')
      return
    }
    reportFailure(
      removeMark(existing.id)
        .then(() =>
          showUndoToast('Bookmark removed.', () => {
            if (useAppStore.getState().marks.some((m) => m.kind === kind && m.refId === refId)) return
            reportFailure(addMark(kind, refId, existing.note), 'Could not restore the bookmark.')
          })
        )
        .finally(done),
      'Could not remove the bookmark.'
    )
  }

  const [expandedPatients, setExpandedPatients] = useState<Set<string>>(new Set())
  const [expandedAssessments, setExpandedAssessments] = useState<Set<number>>(new Set())

  const sourceFolders = useAppStore((s) => s.settings.sourceFolders)
  const showSidePanel = useAppStore((s) => s.showSidePanel)
  const mask = usePatientMask()
  // M8: the source filter, offered only with two or more sources.
  const chosenSource = useAppStore((s) => s.sourceFilter)
  const setChosenSource = useAppStore((s) => s.setSourceFilter)
  const onlyPatientId = useAppStore((s) => s.onlyPatientId)
  const sourceFilter = effectiveSourceFilter(chosenSource, sourceFolders)

  // M7: name, ID, visit date or visit folder name (as shown, so a hidden name can't be searched for).
  const filtered = useMemo(() => filterPatients(patients, query, sourceFilter, mask, onlyPatientId), [patients, query, sourceFilter, mask, onlyPatientId])

  function togglePatient(id: string): void {
    setExpandedPatients((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAssessment(id: number): void {
    setExpandedAssessments((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '14px 14px 10px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1, fontSize: 18, fontWeight: 600 }}>Find a patient</div>
        <button type="button" className="icon-btn" title="Rescan library" aria-label="Rescan library" onClick={() => void rescan()} disabled={scanning}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 1 2.6 6.4M3 12V6m0 6h6" />
          </svg>
        </button>
      </div>

      <div style={{ padding: '0 14px 10px 16px' }}>
        <div
          style={{
            height: 40,
            padding: '0 10px 0 12px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            borderRadius: 8,
            border: '1px solid var(--border)',
            background: 'var(--bg-input)'
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-faint)" strokeWidth={2} strokeLinecap="round" style={{ flex: 'none' }}>
            <path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M16 16l5 5" />
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name, ID, date or folder…"
            aria-label="Search patients"
            style={{ flex: 1, background: 'transparent', border: 'none', color: 'var(--text)', fontSize: 14.5, outline: 'none' }}
          />
        </div>
      </div>

      {sourceFolders.length >= 2 ? (
        <div style={{ padding: '0 14px 10px 16px' }}>
          <div className="source-filter">
            <svg className="source-filter-folder" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden="true">
              <path d="M3 6h6l2 2h10v11H3z" />
            </svg>
            <select
              aria-label="Show patients from source"
              title={sourceFilter ? mask(sourceFilter) : undefined}
              value={sourceFilter ?? ''}
              onChange={(e) => setChosenSource(e.target.value || null)}
            >
              <option value="">All sources</option>
              {sourceFolders.map((source) => (
                <option key={source} value={source} title={mask(source)}>
                  {mask(folderLabel(source))}
                </option>
              ))}
            </select>
            <svg className="source-filter-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </div>
        </div>
      ) : null}

      {scanError ? (
        <div style={{ margin: '0 14px 10px', padding: 10, borderRadius: 8, background: 'var(--danger-bg)', color: 'var(--danger-text)', fontSize: 13 }}>
          {maskForDisplay(scanError)}
        </div>
      ) : null}

      <div style={{ flex: 1, overflow: 'auto', padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {filtered.length === 0 ? (
          <div style={{ padding: '24px 8px', fontSize: 15, color: 'var(--text-muted)' }}>
            {patients.length === 0 ? (
              scanning ? (
                'Scanning your library…'
              ) : sourceFolders.length > 0 ? (
                'No patients found in your source folders. Rescan, or add another folder in Sources.'
              ) : (
                <>
                  Add a source folder in{' '}
                  <button type="button" onClick={() => showSidePanel('sources')} style={{ padding: 0, border: 'none', background: 'transparent', color: 'var(--accent-light)', fontSize: 'inherit', cursor: 'pointer', textDecoration: 'underline' }}>
                    Sources
                  </button>
                  , then Rescan.
                </>
              )
            ) : query.trim() ? (
              `No patient matches "${query}".`
            ) : (
              'No patients from this source.'
            )}
          </div>
        ) : (
          filtered.map((patient) => {
            const open = expandedPatients.has(patient.id)
            const recordingCount = patient.assessments.reduce((n, a) => n + a.recordings.length, 0)
            return (
              <div key={patient.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => togglePatient(patient.id)}
                  onKeyDown={(e) => activateOnKey(e, () => togglePatient(patient.id))}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 8px',
                    borderRadius: 8,
                    background: open ? 'rgba(47,163,191,.10)' : 'transparent',
                    cursor: 'pointer'
                  }}
                >
                  <div style={{ fontSize: 16, width: 14, color: 'var(--text-muted)' }}>{open ? '▾' : '▸'}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 17, fontWeight: 600 }}>{patient.name}</div>
                    <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                      ID {patient.id} &middot; {recordingCount} item{recordingCount === 1 ? '' : 's'}
                    </div>
                  </div>
                  <Ribbon on={marks.some((m) => m.kind === 'patient' && m.refId === patient.id)} label={patient.name} onToggle={(e) => toggleBookmark(e, 'patient', patient.id)} />
                </div>
                {open ? (
                  <div style={{ marginLeft: 14, borderLeft: '2px solid var(--accent)', paddingLeft: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {patient.assessments.map((assessment) => {
                      const aOpen = expandedAssessments.has(assessment.id)
                      return (
                        <div key={assessment.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => toggleAssessment(assessment.id)}
                            onKeyDown={(e) => activateOnKey(e, () => toggleAssessment(assessment.id))}
                            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 6px', cursor: 'pointer', color: 'var(--text-muted)' }}
                          >
                            <span style={{ fontSize: 14, width: 12 }}>{aOpen ? '▾' : '▸'}</span>
                            <span style={{ fontSize: 14 }}>{assessment.date ?? 'Undated assessment'}</span>
                            <span style={{ fontSize: 12 }}>&middot; {assessment.recordings.length} file{assessment.recordings.length === 1 ? '' : 's'}</span>
                          </div>
                          {aOpen
                            ? assessment.recordings.map((recording) => {
                                const badge = badgeFor(recording)
                                const active = selectedRecording?.id === recording.id
                                return (
                                  <div
                                    key={recording.id}
                                    role="button"
                                    tabIndex={0}
                                    onClick={() => selectRecording(recording, patient.id)}
                                    onKeyDown={(e) => activateOnKey(e, () => selectRecording(recording, patient.id))}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 8,
                                      padding: '6px 8px',
                                      borderRadius: 6,
                                      cursor: 'pointer',
                                      background: active ? 'rgba(47,163,191,.18)' : 'transparent'
                                    }}
                                  >
                                    <div
                                      style={{
                                        width: 46,
                                        height: 30,
                                        borderRadius: 6,
                                        background: badge.color,
                                        color: '#fff',
                                        fontSize: 10,
                                        fontWeight: 700,
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        flex: 'none'
                                      }}
                                    >
                                      {badge.label}
                                    </div>
                                    <div style={{ minWidth: 0, flex: 1 }}>
                                      <div style={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                        <Masked text={recording.fileName} />
                                      </div>
                                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                                        {recording.capturedAt ?? ''} {recording.duration ? `· ${recording.duration.toFixed(1)}s` : ''}
                                      </div>
                                    </div>
                                    <Ribbon on={marks.some((m) => m.kind === 'file' && m.refId === String(recording.id))} label={maskForDisplay(recording.fileName)} onToggle={(e) => toggleBookmark(e, 'file', String(recording.id))} />
                                  </div>
                                )
                              })
                            : null}
                          {aOpen && assessment.recordings.length === 0 ? (
                            <div style={{ padding: '4px 8px', fontSize: 13, color: 'var(--text-muted)' }}>No recordings found.</div>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                ) : null}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
