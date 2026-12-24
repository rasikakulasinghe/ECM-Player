import { useEffect, useMemo, useRef, useState } from 'react'
import { refreshAfterMissing, useAppStore } from '../../state/store'
import DicomPickerModal from './DicomPickerModal'
import ReplaceBatchDialog from './ReplaceBatchDialog'
import type {
  ConverterEncoderSupport,
  ConverterFormat,
  ConverterJobOptions,
  ConverterJobState,
  ConverterQueueState,
  ConverterPreset,
  ConverterSourceItem
} from '@shared/types'
import { PATIENT_FOLDER_DESTINATION } from '@shared/types'
import { usePatientMask } from '../../lib/usePatientMask'
import { hideSourceLabel } from '@shared/converterNames'
import { cleanIpcError } from '../../lib/ipcError'
import { estimateOutputBytes } from '@shared/sizeEstimate'
import type { SourceDetails } from '@shared/types'
import { toFileUrl } from '../../lib/fileUrl'
import { sourceScanMessage } from '../../lib/sourceScanMessage'
import { reportFailure } from '../../lib/reportFailure'
import { batchCrf, sliderQuality } from '../../lib/converterQuality'
import { JOB_STATUS_LABELS, converterPane, interruptedBatch, isUnfinishedJob, nextPresetState, resumeGroups, type PresetAction } from '../../lib/converterRules'
import { withSources, type ConverterForm } from '../../lib/converterForm'

const FORMAT_OPTIONS: { id: ConverterFormat; label: string; needsEncoder?: keyof ConverterEncoderSupport }[] = [
  { id: 'same', label: 'Same kind as input -- videos to MP4, pictures to PNG' },
  { id: 'h264', label: 'MP4 (H.264) -- plays everywhere' },
  { id: 'h265', label: 'Smaller MP4 (H.265)', needsEncoder: 'h265' },
  { id: 'lossless-mkv', label: 'Lossless archive (MKV)', needsEncoder: 'ffv1' },
  { id: 'png-sequence', label: 'PNG sequence (one file per frame)' },
  { id: 'png-still', label: 'Single PNG still (first frame)' }
]

/** Guide §17 presets: how much to shrink the file. */
const PRESETS: { id: ConverterPreset; label: string; hint: string; quality?: number; scalePercent?: number }[] = [
  { id: 'visually-lossless', label: 'Visually lossless', hint: 'Teaching, projector and compare. Looks the same as the original', quality: 18, scalePercent: 100 },
  { id: 'balanced', label: 'Balanced', hint: 'Everyday sharing between computers', quality: 23, scalePercent: 100 },
  { id: 'small', label: 'Small for sharing', hint: 'Email, messaging, slow USB sticks (frames at 75% size)', quality: 28, scalePercent: 75 },
  { id: 'lossless', label: 'Lossless archive', hint: 'Shrinking DICOM CD copies without losing any detail' },
  { id: 'custom', label: 'Custom', hint: 'Your own quality, size and options' }
]

const ROW_BTN = { height: 26, padding: '0 8px', fontSize: 12 }

function formatMB(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export default function Converter(): JSX.Element {
  const patients = useAppStore((s) => s.patients)
  const showToast = useAppStore((s) => s.showToast)
  const loadPatients = useAppStore((s) => s.loadPatients)
  const defaultHidePatientNames = useAppStore((s) => s.settings.hidePatientNames)
  const mask = usePatientMask()
  // A DICOM source's patient may not be in the library: its own masked label hides the name.
  const shownSource = (text: string, label: string, maskedLabel: string | undefined): string =>
    mask(defaultHidePatientNames ? hideSourceLabel(text, label, maskedLabel) : text)

  // N125: in the store, so that nothing chosen here is lost when another tab is shown.
  const form = useAppStore((s) => s.converterForm)
  const setForm = useAppStore((s) => s.setConverterForm)
  const { sources, format, preset, quality, scalePercent, stripAudio, destination, reading, dicomScan } = form
  const deIdentify = form.deIdentify ?? defaultHidePatientNames
  // From its first opening the box is the user's: turning hiding off leaves it as it is (N72).
  const settingsLoaded = useAppStore((s) => s.settingsLoaded)
  useEffect(() => {
    if (settingsLoaded) setForm((f) => (f.deIdentify === null ? { deIdentify: defaultHidePatientNames } : {}))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsLoaded])
  const [details, setDetails] = useState<SourceDetails | null>(null)
  const [previewFailed, setPreviewFailed] = useState(false)
  /** A preset's own quality and size. */
  function presetValues(id: ConverterPreset): Partial<ConverterForm> {
    const p = PRESETS.find((x) => x.id === id)
    return {
      ...(p?.quality !== undefined ? { quality: p.quality } : {}),
      ...(p?.scalePercent !== undefined ? { scalePercent: p.scalePercent } : {})
    }
  }
  /** Preset and format follow each other (T31); a preset also brings its quality and size. */
  function applyPresetAction(action: PresetAction): void {
    const next = nextPresetState({ preset, format }, action)
    setForm({ ...(next.preset !== preset ? presetValues(next.preset) : {}), ...next })
  }
  function choosePreset(id: ConverterPreset): void {
    applyPresetAction({ kind: 'preset', id })
    setForm(presetValues(id))
  }
  const [encoders, setEncoders] = useState<ConverterEncoderSupport>({ h265: false, ffv1: false })
  const [jobs, setJobs] = useState<ConverterJobState[]>([])
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false)
  const [resumeBanner, setResumeBanner] = useState<ConverterQueueState | null>(null)
  // N126: asking before a new batch replaces the interrupted one.
  const [askReplace, setAskReplace] = useState(false)

  const seenRecordingIds = useRef(new Set<number>())

  // The lossless archive only applies to DICOM sources: once the last one is removed, go back (E-57).
  useEffect(() => {
    if (sources.some((s) => s.isDicom)) return
    if (preset === 'lossless' || format === 'lossless-mkv') applyPresetAction({ kind: 'no-dicom' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources, preset, format])

  useEffect(() => {
    reportFailure(window.api.converter.listEncoders().then(setEncoders), 'Could not check which formats are available.')
    // The live queue first (E-13): the tab may be opened while a batch is already running.
    // F83: a progress event newer than this snapshot wins over it.
    let progressSeen = false
    void Promise.all([window.api.converter.getJobs(), window.api.converter.getQueueState()])
      .then(([live, saved]) => {
        if (!progressSeen) setJobs(live)
        setResumeBanner(interruptedBatch(live, saved))
      })
      .catch(() => undefined)
    return window.api.converter.onProgress((next) => {
      progressSeen = true
      setJobs(next)
      // A finished job that got linked into the library (outputRecordingId
      // set) needs the patient tree reloaded so it actually shows up there --
      // the Converter doesn't otherwise touch the shared `patients` list.
      const newlyLinked = next.some((j) => j.outputRecordingId !== null && !seenRecordingIds.current.has(j.outputRecordingId))
      if (newlyLinked) {
        for (const j of next) if (j.outputRecordingId !== null) seenRecordingIds.current.add(j.outputRecordingId)
        // An output written to a missing recording's path brings its bookmark, notes and playlist rows back.
        void loadPatients()
          .catch(() => undefined)
          .then(refreshAfterMissing)
      }
    })
  }, [loadPatients])

  function addSources(items: ConverterSourceItem[]): void {
    setForm((f) => ({ sources: withSources(f.sources, items) }))
  }

  function removeSource(key: string): void {
    setForm((f) => ({ sources: f.sources.filter((s) => s.key !== key) }))
  }

  async function addSource(mode: 'files' | 'folder'): Promise<void> {
    setSourceMenuOpen(false)
    setForm({ reading: true })
    try {
      const scan = await window.api.converter.selectSources(mode)
      if (!scan) return
      addSources(scan.media)
      if (scan.series.length > 0 || scan.dicomErrors.length > 0) setForm({ dicomScan: scan })
      const message = sourceScanMessage(scan)
      if (message) showToast(message)
    } catch (err) {
      showToast(cleanIpcError(err) || 'Could not read that source.')
    } finally {
      setForm({ reading: false })
    }
  }

  /** Guide §17 "Open copy": play it in the app when it joined the library, else open it with the system player. */
  function openCopy(job: ConverterJobState): void {
    if (job.outputRecordingId !== null) {
      for (const p of patients) {
        for (const a of p.assessments) {
          const rec = a.recordings.find((r) => r.id === job.outputRecordingId)
          if (rec) {
            useAppStore.getState().setTab('player')
            useAppStore.getState().selectRecording(rec, p.id)
            return
          }
        }
      }
    }
    if (job.outputPath) void window.api.converter.openOutput(job.outputPath).catch((err: unknown) => showToast(cleanIpcError(err) || 'Could not open the copy.'))
  }

  async function pickDestination(): Promise<void> {
    try {
      const folder = await window.api.converter.selectDestination()
      if (folder) setForm({ destination: folder })
    } catch (err) {
      showToast(cleanIpcError(err) || 'Could not open the folder picker.')
    }
  }

  // A second click before the queue reports the batch as running must not add it again (CR-32).
  const startingRef = useRef(false)
  const [starting, setStarting] = useState(false)
  async function startOnce(action: () => Promise<void>): Promise<void> {
    if (startingRef.current) return
    startingRef.current = true
    setStarting(true)
    try {
      await action()
    } finally {
      startingRef.current = false
      setStarting(false)
    }
  }

  async function startBatch(replaceInterrupted: boolean): Promise<void> {
    if (sources.length === 0) return
    const crf = batchCrf(quality, { format, preset })
    const options: ConverterJobOptions = { format, preset, quality: crf, scalePercent, stripAudio, deIdentify }
    // No folder chosen = guide §17 default: each copy into its patient's own folder.
    try {
      if (!replaceInterrupted) {
        // Asked of main, not read off the banner: Start can be clicked before the banner is there.
        const [live, saved] = await Promise.all([window.api.converter.getJobs(), window.api.converter.getQueueState()])
        const interrupted = interruptedBatch(live, saved)
        if (interrupted) {
          setResumeBanner(interrupted)
          setAskReplace(true)
          return
        }
      }
      await window.api.converter.enqueue([{ sources, destinationFolder: destination ?? PATIENT_FOLDER_DESTINATION, options }])
      setResumeBanner(null)
    } catch (err) {
      showToast(cleanIpcError(err) || 'Could not start the conversion.')
    }
  }

  async function resumeInterrupted(): Promise<void> {
    if (!resumeBanner) return
    // Only what didn't finish -- re-running everything would make duplicate copies -- each with its own settings (N30).
    const pending = resumeGroups(resumeBanner)
    // A new batch already prepared here stays as it is (N125, N126): the resumed jobs carry their own settings.
    if (sources.length === 0) setForm({
      sources: resumeBanner.sources,
      format: resumeBanner.options.format,
      preset: resumeBanner.options.preset ?? 'custom',
      quality: sliderQuality(resumeBanner.options.quality, resumeBanner.options),
      scalePercent: resumeBanner.options.scalePercent,
      stripAudio: resumeBanner.options.stripAudio,
      // The resumed jobs keep their own setting (below); the box is for the next batch.
      deIdentify: resumeBanner.options.deIdentify || pending.some((b) => b.options.deIdentify) || defaultHidePatientNames,
      destination: resumeBanner.destinationFolder === PATIENT_FOLDER_DESTINATION ? null : resumeBanner.destinationFolder
    })
    try {
      if (pending.length > 0) await window.api.converter.enqueue(pending)
      else await window.api.converter.clearQueueState()
      setResumeBanner(null)
    } catch (err) {
      showToast(cleanIpcError(err) || 'Could not resume the batch.')
    }
  }

  async function discardInterrupted(): Promise<void> {
    try {
      await window.api.converter.clearQueueState()
      setResumeBanner(null)
    } catch (err) {
      showToast(cleanIpcError(err) || 'Could not discard the batch.')
    }
  }

  // Guide §17 "One file": one non-DICOM source shows its details, a preview and a size estimate.
  const single = sources.length === 1 ? sources[0] : null
  const pane = converterPane(jobs, single !== null)
  useEffect(() => {
    setDetails(null)
    setPreviewFailed(false)
    if (!single || single.isDicom || !single.filePath) return
    let cancelled = false
    window.api.converter
      .sourceDetails(single.filePath, single.kind === 'image' ? 'image' : 'video')
      .then((d) => {
        if (!cancelled) setDetails(d)
      })
      .catch(() => {
        // Couldn't read it: show "can't be estimated" rather than waiting forever.
        if (!cancelled) setDetails({ width: null, height: null, fps: null, duration: null, frameCount: null, sizeBytes: null, kind: single.kind === 'image' ? 'image' : 'video' })
      })
    return () => {
      cancelled = true
    }
  }, [single?.key, single?.filePath, single?.isDicom, single?.kind])
  // The estimator's own H.265 factor already covers x265's efficiency, so it gets the preset's x264-style quality.
  const estimate = details ? estimateOutputBytes(details, format, quality, scalePercent) : null
  // The main-process queue is single-batch (shared `destinationFolder`/
  // `activeOptions` module state) -- never let a second batch be started
  // while any job from the current one hasn't reached a final status yet.
  // Paused lines are unfinished too: a new batch would replace their format and destination.
  const batchRunning = jobs.some((j) => isUnfinishedJob(j.status))

  const formatRows = useMemo(
    () =>
      FORMAT_OPTIONS.map((opt) => {
        const noEncoder = !!opt.needsEncoder && !encoders[opt.needsEncoder]
        // F83: the lossless archive is only for DICOM sources (E-57), so it can't be picked without one.
        const noDicom = opt.id === 'lossless-mkv' && !sources.some((s) => s.isDicom)
        return {
          ...opt,
          disabled: noEncoder || noDicom,
          why: noEncoder ? 'This ffmpeg build lacks the encoder for it' : noDicom ? 'Only for DICOM sources -- add DICOM first' : undefined
        }
      }),
    [encoders, sources]
  )

  return (
    <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
      <div style={{ width: 360, flex: 'none', background: 'var(--bg-panel)', borderRight: '1px solid var(--border)', overflow: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>Source</div>
          <div
            style={{ display: 'flex', flexDirection: 'column', gap: 4 }}
            onKeyDown={(e) => {
                if (e.key !== 'Escape') return
                // Back to the button first: the focused choice is about to be removed.
                e.currentTarget.querySelector('button')?.focus()
                setSourceMenuOpen(false)
              }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setSourceMenuOpen(false)
            }}
          >
            <button type="button" className="btn" aria-expanded={sourceMenuOpen} disabled={reading} onClick={() => setSourceMenuOpen((v) => !v)}>
              {reading ? 'Reading\u2026' : 'Add source\u2026'}
            </button>
            {sourceMenuOpen ? (
              <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--border)', borderRadius: 8, padding: 4 }}>
                <button type="button" className="menu-item" onClick={() => void addSource('files')}>
                  Files&hellip;
                </button>
                <button type="button" className="menu-item" onClick={() => void addSource('folder')}>
                  Folder or DICOM CD&hellip;
                </button>
              </div>
            ) : null}
          </div>
          {sources.length > 0 ? (
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 180, overflow: 'auto' }}>
              {sources.map((s) => (
                <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, padding: '4px 6px', borderRadius: 6, background: 'var(--bg-input)' }}>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shownSource(s.label, s.label, s.maskedLabel)}</span>
                  <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => removeSource(s.key)} title="Remove">
                    &#10005;
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>Format</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {formatRows.map((opt) => (
              <label
                key={opt.id}
                title={opt.why}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: format === opt.id ? '1px solid var(--accent)' : '1px solid var(--border)',
                  opacity: opt.disabled ? 0.5 : 1,
                  cursor: opt.disabled ? 'not-allowed' : 'pointer'
                }}
              >
                <input type="radio" name="converter-format" disabled={opt.disabled} checked={format === opt.id} onChange={() => applyPresetAction({ kind: 'format', id: opt.id })} />
                <span style={{ fontSize: 13 }}>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>Preset</div>
          <div role="radiogroup" aria-label="Preset" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {PRESETS.map((p) => {
              const unavailable = p.id === 'lossless' && (!encoders?.ffv1 || !sources.some((s) => s.isDicom))
              return (
                <label
                  key={p.id}
                  title={unavailable ? (!encoders?.ffv1 ? 'Needs the FFV1 encoder, which this ffmpeg build lacks' : 'Only for DICOM sources -- add DICOM first') : undefined}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 8,
                    border: preset === p.id ? '1px solid var(--accent)' : '1px solid var(--border)',
                    opacity: unavailable ? 0.5 : 1,
                    cursor: unavailable ? 'not-allowed' : 'pointer'
                  }}
                >
                  <input type="radio" name="converter-preset" disabled={unavailable} checked={preset === p.id} onChange={() => choosePreset(p.id)} style={{ marginTop: 2 }} />
                  <span>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>
                      {p.label}
                      {p.id === 'visually-lossless' ? ' (default)' : ''}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{p.hint}</div>
                  </span>
                </label>
              )
            })}
          </div>
        </div>

        {preset === 'custom' ? (
          <>
            {format === 'h264' || format === 'h265' || format === 'same' ? (
              <div>
                <div style={{ fontSize: 13, marginBottom: 6 }}>Quality (CRF {quality}, lower = better)</div>
                <input type="range" min={10} max={32} value={quality} onChange={(e) => setForm({ quality: Number(e.target.value) })} style={{ width: '100%' }} />
              </div>
            ) : null}
            <div>
              <div style={{ fontSize: 13, marginBottom: 6 }}>Scale ({scalePercent}%)</div>
              <input type="range" min={25} max={200} step={5} value={scalePercent} disabled={format === 'lossless-mkv'} onChange={(e) => setForm({ scalePercent: Number(e.target.value) })} style={{ width: '100%' }} />
            </div>
          </>
        ) : null}

        <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <input type="checkbox" checked={stripAudio} onChange={(e) => setForm({ stripAudio: e.target.checked })} />
          <span style={{ fontSize: 13.5 }}>Strip audio</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }} title="Strips file names and embedded metadata only -- this does not remove on-screen/burned-in patient identifiers from the video image itself.">
          <input type="checkbox" checked={deIdentify} onChange={(e) => setForm({ deIdentify: e.target.checked })} style={{ marginTop: 2 }} />
          <span>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>De-identify copies</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Strips file names and metadata only -- does not mask on-screen patient details.</div>
          </span>
        </label>

        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>Save copies</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <div
              title={destination ? mask(destination) : "Each copy goes into its patient's own folder and appears in the app with a green CONVERTED label"}
              style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-input)', fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            >
              {destination ? mask(destination) : "Patient's own folder"}
            </div>
            <button type="button" className="btn" onClick={() => void pickDestination()}>
              Change&hellip;
            </button>
            {destination ? (
              <button type="button" className="btn" onClick={() => setForm({ destination: null })} title="Save into each patient's own folder again">
                Reset
              </button>
            ) : null}
          </div>
        </div>

        <button type="button" className="btn btn-primary" disabled={sources.length === 0 || batchRunning || starting} onClick={() => void startOnce(() => startBatch(false))} title={batchRunning ? 'Wait for the current batch to finish first.' : undefined}>
          {sources.length === 1 ? 'Convert' : `Start batch (${sources.length})`}
        </button>
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, padding: 20, gap: 14, overflow: 'auto' }}>
        {resumeBanner ? (
          <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--accent)', background: 'rgba(47,163,191,.1)', display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1, fontSize: 13.5 }}>An interrupted batch was found from a previous session.</div>
            <button type="button" className="btn" disabled={starting} onClick={() => void startOnce(discardInterrupted)}>
              Discard
            </button>
            <button type="button" className="btn btn-primary" disabled={starting} onClick={() => void startOnce(resumeInterrupted)}>
              Resume
            </button>
          </div>
        ) : null}

        {pane.preview && single ? (
          // Guide §17 "One file": its details, a preview and the size estimate before Convert.
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 16, fontWeight: 600 }}>{shownSource(single.label, single.label, single.maskedLabel)}</div>
            {single.isDicom ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>DICOM series — no preview before converting.</div>
            ) : !single.filePath ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No preview for this file before converting.</div>
            ) : single.kind === 'image' ? (
              previewFailed ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No preview for this picture type (it can still be converted).</div>
              ) : (
                <img
                  src={toFileUrl(single.filePath)}
                  alt=""
                  onError={() => setPreviewFailed(true)}
                  style={{ maxWidth: '100%', maxHeight: 320, objectFit: 'contain', background: '#000', borderRadius: 8 }}
                />
              )
            ) : previewFailed ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No preview for this file type (it can still be converted).</div>
            ) : (
              <video
                src={toFileUrl(single.filePath)}
                controls
                muted
                preload="metadata"
                onError={() => setPreviewFailed(true)}
                style={{ maxWidth: '100%', maxHeight: 320, background: '#000', borderRadius: 8 }}
              />
            )}
            {details ? (
              <div style={{ fontSize: 13.5, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 14px' }}>
                {details.width && details.height ? (
                  <>
                    <span style={{ color: 'var(--text-muted)' }}>Size</span>
                    <span>
                      {details.width} × {details.height}
                    </span>
                  </>
                ) : null}
                {details.duration && details.kind === 'video' ? (
                  <>
                    <span style={{ color: 'var(--text-muted)' }}>Length</span>
                    <span>
                      {details.duration.toFixed(1)} s{details.fps ? ` · ${details.fps.toFixed(1)} fps` : ''}
                    </span>
                  </>
                ) : null}
                {details.sizeBytes !== null ? (
                  <>
                    <span style={{ color: 'var(--text-muted)' }}>File</span>
                    <span>{formatMB(details.sizeBytes)}</span>
                  </>
                ) : null}
                <span style={{ color: 'var(--text-muted)' }}>Copy</span>
                <span>
                  {estimate !== null
                    ? `about ${formatMB(estimate)}${details.sizeBytes ? ` (≈ ${Math.max(1, Math.round((estimate / details.sizeBytes) * 100))}% of the original)` : ''} — an estimate${stripAudio || details.kind === 'image' ? '' : ', audio not counted'}`
                    : 'size can’t be estimated for this format'}
                </span>
              </div>
            ) : single.isDicom ? null : (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Reading the file…</div>
            )}
          </div>
        ) : null}
        {pane.hint ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 15, textAlign: 'center' }}>
            Pick sources and a format on the left, then start the conversion.
            <br />
            Finished files appear here with progress, and in the library once done.
          </div>
        ) : null}
        {pane.list ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div role="toolbar" aria-label="Queue" style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
              <button type="button" className="btn" style={ROW_BTN} disabled={!jobs.some((j) => j.status === 'queued' || j.status === 'running')} onClick={() => reportFailure(window.api.converter.pauseAll())}>
                Pause all
              </button>
              <button
                type="button"
                className="btn"
                style={ROW_BTN}
                disabled={!jobs.some((j) => isUnfinishedJob(j.status))}
                onClick={() => reportFailure(window.api.converter.cancelAll())}
              >
                Cancel all
              </button>
              <button
                type="button"
                className="btn"
                style={ROW_BTN}
                disabled={!jobs.some((j) => j.status === 'done' || j.status === 'skipped' || j.status === 'canceled')}
                onClick={() => reportFailure(window.api.converter.clearFinished())}
              >
                Clear finished
              </button>
            </div>
            {jobs.map((job) => (
              <div key={job.id} style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shownSource(job.sourceLabel, job.sourceLabel, job.sourceMaskedLabel)}</div>
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: 999,
                      color:
                        job.status === 'done'
                          ? 'var(--mark-green)'
                          : job.status === 'error'
                            ? 'var(--danger-text)'
                            : job.status === 'skipped'
                              ? 'var(--badge-img)'
                              : job.status === 'paused'
                                ? 'var(--accent-light)'
                                : 'var(--text-muted)'
                    }}
                  >
                    {JOB_STATUS_LABELS[job.status]}
                  </span>
                  {job.status === 'queued' || job.status === 'running' ? (
                    <button type="button" className="btn" style={ROW_BTN} title="Pause" onClick={() => reportFailure(window.api.converter.pauseJob(job.id))}>
                      Pause
                    </button>
                  ) : null}
                  {job.status === 'paused' || job.status === 'error' ? (
                    <button type="button" className="btn" style={ROW_BTN} title={job.status === 'error' ? 'Try again' : 'Resume'} onClick={() => reportFailure(window.api.converter.resumeJob(job.id))}>
                      {job.status === 'error' ? 'Retry' : 'Resume'}
                    </button>
                  ) : null}
                  {isUnfinishedJob(job.status) ? (
                    <button type="button" className="btn" style={ROW_BTN} title="Cancel" onClick={() => reportFailure(window.api.converter.cancelJob(job.id))}>
                      Cancel
                    </button>
                  ) : null}
                  {/* F83: a job still going is stopped with Cancel first; ✕ only clears a finished line. */}
                  {!isUnfinishedJob(job.status) ? (
                    <button type="button" className="icon-btn" style={{ width: 24, height: 24 }} title="Remove from the queue" aria-label="Remove from the queue" onClick={() => reportFailure(window.api.converter.removeJob(job.id))}>
                      &#10005;
                    </button>
                  ) : null}
                </div>
                {job.status === 'running' ? (
                  <div role="progressbar" aria-label="Conversion progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={job.progressPct} style={{ height: 6, borderRadius: 3, background: 'var(--bg-input)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${job.progressPct}%`, background: 'var(--accent)', transition: 'width .2s' }} />
                  </div>
                ) : null}
                {job.message ? <div style={{ fontSize: 12.5, color: job.status === 'error' ? 'var(--danger-text)' : 'var(--text-muted)' }}>{shownSource(job.message, job.sourceLabel, job.sourceMaskedLabel)}</div> : null}
                {job.outputPath ? <div style={{ fontSize: 11.5, color: 'var(--text-faint)', wordBreak: 'break-all' }}>{shownSource(job.outputPath, job.sourceLabel, job.sourceMaskedLabel)}</div> : null}
                {job.status === 'done' && job.outputPath ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="btn" style={ROW_BTN} onClick={() => openCopy(job)}>
                      Open copy
                    </button>
                    <button
                      type="button"
                      className="btn"
                      style={ROW_BTN}
                      onClick={() => void window.api.converter.showOutputInFolder(job.outputPath!).catch((err: unknown) => showToast(cleanIpcError(err) || 'Could not show the folder.'))}
                    >
                      Show in folder
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {dicomScan ? (
        <DicomPickerModal
          series={dicomScan.series}
          errors={dicomScan.dicomErrors}
          discRoot={dicomScan.discRoot}
          keepRoots={sources.flatMap((s) => (s.dicomRoot ? [s.dicomRoot] : []))}
          onClose={() => setForm({ dicomScan: null })}
          onAdd={(items) => {
            addSources(items)
            setForm({ dicomScan: null })
          }}
        />
      ) : null}
      {askReplace && resumeBanner ? (
        <ReplaceBatchDialog
          unfinished={resumeGroups(resumeBanner).reduce((n, b) => n + b.sources.length, 0)}
          onCancel={() => setAskReplace(false)}
          onReplace={() => {
            setAskReplace(false)
            void startOnce(() => startBatch(true))
          }}
        />
      ) : null}
    </div>
  )
}
