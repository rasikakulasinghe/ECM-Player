import { useEffect, useState } from 'react'
import type { ConverterSourceItem, DicomSeriesSummary } from '@shared/types'

interface Props {
  rootPath: string
  onClose: () => void
  onAdd: (items: ConverterSourceItem[]) => void
}

/** Shown after the user picks a DICOM CD/DVD/USB drive or folder -- lists the series found in its DICOMDIR. */
export default function DicomPickerModal({ rootPath, onClose, onAdd }: Props): JSX.Element {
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

  function toggle(uid: string): void {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(uid)) next.delete(uid)
      else next.add(uid)
      return next
    })
  }

  function addSelected(): void {
    const items: ConverterSourceItem[] = series
      .filter((s) => selected.has(s.seriesUid))
      .map((s) => ({
        key: s.seriesUid,
        label: `${s.patientName} — ${s.seriesDescription}`,
        filePath: null,
        kind: 'dicom-series',
        isDicom: true,
        assessmentId: null
      }))
    onAdd(items)
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 55 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: 560, maxHeight: '75%', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ flex: 1, fontSize: 16, fontWeight: 600 }}>DICOM series</div>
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
          {series.map((s) => (
            <label
              key={s.seriesUid}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '10px 12px',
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
                  {s.patientName} &middot; {s.instanceCount} instance{s.instanceCount === 1 ? '' : 's'} {s.studyDate ? `· ${s.studyDate}` : ''}
                </div>
              </div>
            </label>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: 14, borderTop: '1px solid var(--border)' }}>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={selected.size === 0} onClick={addSelected}>
            Add {selected.size || ''} series
          </button>
        </div>
      </div>
    </div>
  )
}
