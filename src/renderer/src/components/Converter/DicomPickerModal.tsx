import { useEffect, useRef, useState } from 'react'
import { useModalDialog } from '../../lib/useModalDialog'
import { cleanIpcError } from '../../lib/ipcError'
import type { ConverterSourceItem, DicomSeriesSummary } from '@shared/types'
import { useAppStore } from '../../state/store'
import { usePatientMask } from '../../lib/usePatientMask'
import { groupByPatient, itemsForSelection, patientTitle, seriesNameMasker } from '../../lib/dicomSelection'

interface Props {
  series: DicomSeriesSummary[]
  errors: string[]
  /** The folder holding the DICOMDIR; null when no series came from one. */
  discRoot: string | null
  /** DICOM roots already in the source list: earlier disc copies among them must be kept. */
  keepRoots: string[]
  onClose: () => void
  onAdd: (items: ConverterSourceItem[]) => void
}

/** Lists the DICOM series found by "Add source…", per patient, for ticking. */
export default function DicomPickerModal({ series, errors, discRoot, keepRoots, onClose, onAdd }: Props): JSX.Element {
  const [copyFirst, setCopyFirst] = useState(true)
  const [copying, setCopying] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)
  const [percent, setPercent] = useState<number | null>(null)
  const stopRef = useRef<AbortController | null>(null)
  useEffect(() => window.api.converter.onDiscCopyProgress(setPercent), [])
  const dialog = useModalDialog({ onClose, busy: copying })
  const hideNames = useAppStore((s) => s.settings.hidePatientNames)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  // Guide §17: each patient and their series.
  const groups = groupByPatient(series)
  // These patients need not be in the library, so their names are added to what is hidden.
  const libraryMask = usePatientMask()
  const hideIncoming = seriesNameMasker(series)
  const mask = (text: string): string => (hideNames ? libraryMask(hideIncoming(text)) : text)

  function toggle(uid: string): void {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(uid)) next.delete(uid)
      else next.add(uid)
      return next
    })
  }

  /** Ticks or unticks all of one patient's series. */
  function togglePatient(list: DicomSeriesSummary[]): void {
    const uids = list.map((s) => s.seriesUid)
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
    const stop = new AbortController()
    stopRef.current = stop
    let items: ConverterSourceItem[] | null
    // F83: only a failure while copying is the disc's; anything else is about the series.
    let copyStarted = false
    try {
      items = await itemsForSelection(window.api.converter, {
        series,
        selected,
        hideNames,
        copyFrom: copyFirst ? discRoot : null,
        keepRoots,
        signal: stop.signal,
        onCopying: () => {
          copyStarted = true
          setCopying(true)
          setPercent(null)
          setCopyError(null)
        }
      })
    } catch (err) {
      setCopyError(
        copyStarted
          ? `Could not copy the disc: ${cleanIpcError(err) || 'unknown error'}. Untick "Copy the disc to this PC first" to read it directly.`
          : `Could not add the series: ${cleanIpcError(err) || 'unknown error'}`
      )
      setCopying(false)
      return
    }
    setCopying(false)
    // Stopped: the picker stays open with its ticks.
    if (items) onAdd(items)
  }

  return (
    <div {...dialog.backdropProps} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 55 }}>
      <div {...dialog.panelProps} style={{ outline: 'none', width: 560, maxHeight: '75%', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
          <h2 id={dialog.titleId} style={{ flex: 1, margin: 0, fontSize: 16, fontWeight: 600 }}>DICOM series</h2>
          <button type="button" className="icon-btn" onClick={onClose} disabled={copying} aria-label="Close">
            &#10005;
          </button>
        </div>
        <div style={{ flex: 1, overflow: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {errors.map((e, i) => (
            <div key={i} style={{ fontSize: 13, color: 'var(--danger-text)' }}>
              {mask(e)}
            </div>
          ))}
          {series.length === 0 && errors.length === 0 ? (
            <div style={{ fontSize: 14, color: 'var(--text-muted)' }}>No series found.</div>
          ) : null}
          {groups.map(([key, list]) => {
            const ticked = list.filter((s) => selected.has(s.seriesUid)).length
            const name = patientTitle(series, key, hideNames)
            return (
              <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 2px', fontWeight: 700, fontSize: 14 }}>
                  <input
                    type="checkbox"
                    aria-label={`All series of ${name}`}
                    checked={ticked === list.length}
                    // N127: the copy under way already took the ticks.
                    disabled={copying}
                    ref={(el) => {
                      if (el) el.indeterminate = ticked > 0 && ticked < list.length
                    }}
                    onChange={() => togglePatient(list)}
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
                      cursor: copying ? 'default' : 'pointer'
                    }}
                  >
                    <input type="checkbox" checked={selected.has(s.seriesUid)} disabled={copying} onChange={() => toggle(s.seriesUid)} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{mask(s.seriesDescription || 'Series')}</div>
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
            {mask(copyError)}
          </div>
        ) : null}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 14, borderTop: '1px solid var(--border)' }}>
          <div style={{ flex: 1 }}>
            {discRoot ? (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }} title="Recommended for slow or scratched discs">
                <input type="checkbox" checked={copyFirst} disabled={copying} onChange={(e) => setCopyFirst(e.target.checked)} />
                Copy the disc to this PC first
              </label>
            ) : null}
          </div>

          <button type="button"
            className="btn"
            onClick={(e) => {
              // The second click of a double-click on "Stop copying" must not close the picker.
              if (e.detail > 1) return
              if (copying) stopRef.current?.abort()
              else onClose()
            }}
          >
            {copying ? 'Stop copying' : 'Cancel'}
          </button>
          <button type="button" className="btn btn-primary" disabled={selected.size === 0 || copying} onClick={() => void addSelected()}>
            {copying ? `Copying the disc…${percent === null ? '' : ` ${percent}%`}` : `Add ${selected.size || ''} series`}
          </button>
        </div>
      </div>
    </div>
  )
}
