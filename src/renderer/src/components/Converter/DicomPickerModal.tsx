import { useEffect, useState } from 'react'
import { useModalDialog } from '../../lib/useModalDialog'
import { cleanIpcError } from '../../lib/ipcError'
import type { ConverterSourceItem, DicomSeriesSummary } from '@shared/types'
import { useAppStore } from '../../state/store'

interface Props {
  rootPath: string
  onClose: () => void
  onAdd: (items: ConverterSourceItem[]) => void
}

/** Shown after the user picks a DICOM CD/DVD/USB drive or folder -- lists the series found in its DICOMDIR. */
export default function DicomPickerModal({ rootPath, onClose, onAdd }: Props): JSX.Element {
  const [copyFirst, setCopyFirst] = useState(true)
  const [copying, setCopying] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)
  const dialog = useModalDialog({ onClose, busy: copying })
  const hideNames = useAppStore((s) => s.settings.hidePatientNames)
  // DICOM patient IDs are usually MRNs: when hiding names, number patients in
  // order of appearance instead of showing the ID.
  const dicomPatientLabel = (patientId: string): string => `Patient ${Math.max(1, [...new Set(series.map((s) => s.patientId))].indexOf(patientId) + 1)}`
  const [series, setSeries] = useState<DicomSeriesSummary[]>([])
  const [errors, setErrors] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  useEffect(() => {
    setLoading(true)
    void window.api.converter
      .readDicomDir(rootPath)
      .then((result) => {
        setSeries(result.series)
        setErrors(result.errors)
      })
      .finally(() => setLoading(false))
  }, [rootPath])

  // Guide §17: "The app lists each patient and their series on the disc."
  const groups = [...series.reduce((m, s) => m.set(s.patientId || '?', [...(m.get(s.patientId || '?') ?? []), s]), new Map<string, DicomSeriesSummary[]>())]

  function toggle(uid: string): void {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(uid)) next.delete(uid)
      else next.add(uid)
      return next
    })
  }

  /** Ticks or unticks all of one patient's series. */
  function togglePatient(patientId: string): void {
    const uids = series.filter((s) => s.patientId === patientId).map((s) => s.seriesUid)
    const all = uids.every((u) => selected.has(u))
    setSelected((prev) => {
      const next = new Set(prev)
      for (const u of uids) {
        if (all) next.delete(u)
        else next.add(u)
      }
      return next
    })
  }

  async function addSelected(): Promise<void> {
    if (copyFirst) {
      // Guide §17: copy the disc to this PC first (slow or scratched discs); re-reading the
      // copy's DICOMDIR points the selected series at the copied files.
      setCopying(true)
      setCopyError(null)
      try {
        const copy = await window.api.converter.copyDiscToTemp(rootPath)
        const reread = await window.api.converter.readDicomDir(copy)
        const found = new Set(reread.series.map((s) => s.seriesUid))
        const missing = [...selected].filter((uid) => !found.has(uid)).length
        if (missing > 0) throw new Error(`${missing} of the ticked series didn't copy completely`)
      } catch (err) {
        setCopyError(`Could not copy the disc: ${cleanIpcError(err) || 'unknown error'}. Untick "Copy the disc to this PC first" to read it directly.`)
        setCopying(false)
        return
      }
      setCopying(false)
    }
    const items: ConverterSourceItem[] = series
      .filter((s) => selected.has(s.seriesUid))
      .map((s) => ({
        key: s.seriesUid,
        label: `${hideNames ? dicomPatientLabel(s.patientId) : s.patientName} — ${s.seriesDescription}`,
        filePath: null,
        kind: 'dicom-series',
        isDicom: true,
        dicomRoot: s.rootPath,
        assessmentId: null
      }))
    onAdd(items)
  }

  return (
    <div {...dialog.backdropProps} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 55 }}>
      <div {...dialog.panelProps} style={{ outline: 'none', width: 560, maxHeight: '75%', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
          <h2 id={dialog.titleId} style={{ flex: 1, margin: 0, fontSize: 16, fontWeight: 600 }}>DICOM series</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            &#10005;
          </button>
        </div>
        <div style={{ flex: 1, overflow: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {loading ? <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>Reading DICOMDIR&hellip;</div> : null}
          {errors.map((e, i) => (
            <div key={i} style={{ fontSize: 13, color: 'var(--danger-text)' }}>
              {e}
            </div>
          ))}
          {!loading && series.length === 0 && errors.length === 0 ? (
            <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>No series found.</div>
          ) : null}
          {groups.map(([patientId, list]) => {
            const ticked = list.filter((s) => selected.has(s.seriesUid)).length
            const name = patientId === '?' ? 'Unknown patient' : hideNames ? dicomPatientLabel(patientId) : list[0].patientName || 'Unnamed patient'
            return (
              <div key={patientId} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 2px', fontWeight: 700, fontSize: 14 }}>
                  <input
                    type="checkbox"
                    aria-label={`All series of ${name}`}
                    checked={ticked === list.length}
                    ref={(el) => {
                      if (el) el.indeterminate = ticked > 0 && ticked < list.length
                    }}
                    onChange={() => togglePatient(patientId)}
                  />
                  {name}
                  <span style={{ fontWeight: 400, fontSize: 12, color: 'var(--text-muted)' }}>
                    {list.length} series
                  </span>
                </label>
                {list.map((s) => (
                  <label
                    key={s.seriesUid}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 12px',
                      marginLeft: 22,
                      borderRadius: 8,
                      border: selected.has(s.seriesUid) ? '1px solid var(--accent)' : '1px solid var(--border)',
                      background: selected.has(s.seriesUid) ? 'rgba(47,163,191,.12)' : 'transparent',
                      cursor: 'pointer'
                    }}
                  >
                    <input type="checkbox" checked={selected.has(s.seriesUid)} onChange={() => toggle(s.seriesUid)} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{s.seriesDescription || 'Series'}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {s.instanceCount} instance{s.instanceCount === 1 ? '' : 's'} {s.studyDate ? `· ${s.studyDate}` : ''}
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            )
          })}
        </div>
        {copyError ? (
          <div role="alert" style={{ padding: '8px 16px', color: 'var(--danger-text)', fontSize: 13, borderTop: '1px solid var(--border)' }}>
            {copyError}
          </div>
        ) : null}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 14, borderTop: '1px solid var(--border)' }}>
          <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }} title="Recommended for slow or scratched discs">
            <input type="checkbox" checked={copyFirst} disabled={copying} onChange={(e) => setCopyFirst(e.target.checked)} />
            Copy the disc to this PC first
          </label>

          <button className="btn" onClick={onClose} disabled={copying}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={selected.size === 0 || copying} onClick={() => void addSelected()}>
            {copying ? 'Copying the disc…' : `Add ${selected.size || ''} series`}
          </button>
        </div>
      </div>
    </div>
  )
}
