import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../../state/store'
import DicomPickerModal from './DicomPickerModal'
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
import { cleanIpcError } from '../../lib/ipcError'
import { estimateOutputBytes } from '@shared/sizeEstimate'
import type { SourceDetails } from '@shared/types'
import { toFileUrl } from '../../lib/fileUrl'

const FORMAT_OPTIONS: { id: ConverterFormat; label: string; needsEncoder?: keyof ConverterEncoderSupport }[] = [
  { id: 'same', label: 'Same kind as input -- videos to MP4, pictures to PNG' },
  { id: 'h264', label: 'MP4 (H.264) -- plays everywhere' },
  { id: 'h265', label: 'Smaller MP4 (H.265)', needsEncoder: 'h265' },
  { id: 'dicom-jpegls', label: 'Lossless archive (DICOM JPEG-LS)', needsEncoder: 'jpegls' },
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

function extToKind(path: string): 'video' | 'image' {
  const dotIdx = path.lastIndexOf('.')
  const ext = dotIdx === -1 ? '' : path.slice(dotIdx).toLowerCase()
  return ['.jpg', '.jpeg', '.png', '.bmp', '.tif', '.tiff'].includes(ext) ? 'image' : 'video'
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

export default function Converter(): JSX.Element {
  const patients = useAppStore((s) => s.patients)
  const playlists = useAppStore((s) => s.playlists)
  const showToast = useAppStore((s) => s.showToast)
  const loadPatients = useAppStore((s) => s.loadPatients)
  const defaultHidePatientNames = useAppStore((s) => s.settings.hidePatientNames)
  const mask = usePatientMask()

  const [sources, setSources] = useState<ConverterSourceItem[]>([])
  const [format, setFormat] = useState<ConverterFormat>('same')
  const [preset, setPreset] = useState<ConverterPreset>('visually-lossless')
  const [details, setDetails] = useState<SourceDetails | null>(null)
  const [previewFailed, setPreviewFailed] = useState(false)
  const [quality, setQuality] = useState(18)
  const [scalePercent, setScalePercent] = useState(100)
  function choosePreset(id: ConverterPreset): void {
    setPreset(id)
    const p = PRESETS.find((x) => x.id === id)
    if (p?.quality !== undefined) setQuality(p.quality)
    if (p?.scalePercent !== undefined) setScalePercent(p.scalePercent)
    // A lossless DICOM copy is a format of its own.
    if (id === 'lossless') setFormat('dicom-jpegls')
    else if (format === 'dicom-jpegls') setFormat('same')
  }
  const [stripAudio, setStripAudio] = useState(false)
  const [deIdentify, setDeIdentify] = useState(defaultHidePatientNames)
  const [destination, setDestination] = useState<string | null>(null)
  const [encoders, setEncoders] = useState<ConverterEncoderSupport>({ h265: false, jpegls: false })
  const [jobs, setJobs] = useState<ConverterJobState[]>([])
  const [dicomRoot, setDicomRoot] = useState<string | null>(null)
  const [patientPickerOpen, setPatientPickerOpen] = useState(false)
  const [playlistPickerOpen, setPlaylistPickerOpen] = useState(false)
  const [resumeBanner, setResumeBanner] = useState<ConverterQueueState | null>(null)

  const seenRecordingIds = useRef(new Set<number>())

  // The lossless DICOM archive only applies to DICOM sources: once the last one is removed, go back (E-57).
  useEffect(() => {
    if (sources.some((s) => s.isDicom)) return
    if (preset === 'lossless') choosePreset('visually-lossless')
    else if (format === 'dicom-jpegls') setFormat('same')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources, preset, format])

  useEffect(() => {
    void window.api.converter.listEncoders().then(setEncoders)
    // The live queue first (E-13): the tab may be opened while a batch is already running.
    void Promise.all([window.api.converter.getJobs(), window.api.converter.getQueueState()])
      .then(([live, saved]) => {
        setJobs(live)
        // A batch that is running right now is not an "interrupted" one.
        setResumeBanner(live.some((j) => j.status === 'queued' || j.status === 'running' || j.status === 'paused') ? null : saved)
      })
      .catch(() => undefined)
    return window.api.converter.onProgress((next) => {
      setJobs(next)
      // A finished job that got linked into the library (outputRecordingId
      // set) needs the patient tree reloaded so it actually shows up there --
      // the Converter doesn't otherwise touch the shared `patients` list.
      const newlyLinked = next.some((j) => j.outputRecordingId !== null && !seenRecordingIds.current.has(j.outputRecordingId))
      if (newlyLinked) {
        for (const j of next) if (j.outputRecordingId !== null) seenRecordingIds.current.add(j.outputRecordingId)
        void loadPatients()
      }
    })
  }, [loadPatients])

  function addSources(items: ConverterSourceItem[]): void {
    setSources((prev) => {
      const byKey = new Map(prev.map((s) => [s.key, s]))
      for (const item of items) byKey.set(item.key, item)
      return Array.from(byKey.values())
    })
  }

  function removeSource(key: string): void {
    setSources((prev) => prev.filter((s) => s.key !== key))
  }

  async function pickFiles(): Promise<void> {
    const paths = await window.api.converter.selectSourceFiles()
    addSources(paths.map((p) => ({ key: p, label: basename(p), filePath: p, kind: extToKind(p), isDicom: false, assessmentId: null })))
  }

  async function pickFolder(): Promise<void> {
    const items = await window.api.converter.selectSourceFolder()
    if (items.length === 0) return
    addSources(items)
    showToast(`Added ${items.length} file${items.length === 1 ? '' : 's'} from the folder.`)
  }

  async function pickDicom(): Promise<void> {
    const root = await window.api.converter.selectDicomRoot()
    if (root) setDicomRoot(root)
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
    const folder = await window.api.converter.selectDestination()
    if (folder) setDestination(folder)
  }

  function addFromPatient(patientId: string): void {
    const patient = patients.find((p) => p.id === patientId)
    if (!patient) return
    const items: ConverterSourceItem[] = patient.assessments.flatMap((a) =>
      a.recordings.map((r) => ({ key: r.filePath, label: r.fileName, filePath: r.filePath, kind: r.kind === 'image' ? 'image' : 'video', isDicom: false, assessmentId: a.id }))
    )
    addSources(items)
    setPatientPickerOpen(false)
  }

  async function addFromPlaylist(playlistId: number): Promise<void> {
    let detail: Awaited<ReturnType<typeof window.api.playlists.getTree>>
    try {
      detail = await window.api.playlists.getTree(playlistId)
    } catch (err) {
      showToast(cleanIpcError(err) || 'Could not read that playlist.')
      return
    }
    function flatten(items: typeof detail.items): ConverterSourceItem[] {
      const out: ConverterSourceItem[] = []
      for (const item of items) {
        if (item.kind === 'recording' && item.recording) {
          out.push({ key: item.recording.filePath, label: item.recording.fileName, filePath: item.recording.filePath, kind: item.recording.kind === 'image' ? 'image' : 'video', isDicom: false, assessmentId: item.recording.assessmentId })
        } else {
          out.push(...flatten(item.children))
        }
      }
      return out
    }
    addSources(flatten(detail.items))
    setPlaylistPickerOpen(false)
  }

  async function startBatch(): Promise<void> {
    if (sources.length === 0) return
    // Preset quality values are x264 CRFs; x265 reaches similar quality at a CRF about 4 higher.
    const crf = preset !== 'custom' && format === 'h265' ? quality + 4 : quality
    const options: ConverterJobOptions = { format, preset, quality: crf, scalePercent, stripAudio, deIdentify }
    // No folder chosen = guide §17 default: each copy into its patient's own folder.
    try {
      await window.api.converter.enqueue(sources, destination ?? PATIENT_FOLDER_DESTINATION, options)
      setResumeBanner(null)
    } catch (err) {
      showToast(cleanIpcError(err) || 'Could not start the conversion.')
    }
  }

  async function resumeInterrupted(): Promise<void> {
    if (!resumeBanner) return
    setSources(resumeBanner.sources)
    setFormat(resumeBanner.options.format)
    setPreset(resumeBanner.options.preset ?? 'custom')
    setQuality(resumeBanner.options.quality)
    setScalePercent(resumeBanner.options.scalePercent)
    setStripAudio(resumeBanner.options.stripAudio)
    setDeIdentify(resumeBanner.options.deIdentify)
    setDestination(resumeBanner.destinationFolder === PATIENT_FOLDER_DESTINATION ? null : resumeBanner.destinationFolder)
    const pending = resumeBanner.sources.filter((s) =>
      resumeBanner.jobs.some((j) => j.sourceKey === s.key && (j.status === 'queued' || j.status === 'error' || j.status === 'running' || j.status === 'paused'))
    )
    // Only what didn't finish -- re-running everything would make duplicate copies.
    try {
      if (pending.length > 0) await window.api.converter.enqueue(pending, resumeBanner.destinationFolder, resumeBanner.options)
      else await window.api.converter.clearQueueState()
      setResumeBanner(null)
    } catch (err) {
      showToast(cleanIpcError(err) || 'Could not resume the batch.')
    }
  }

  async function discardInterrupted(): Promise<void> {
    await window.api.converter.clearQueueState()
    setResumeBanner(null)
  }

  const queueActive = jobs.length > 0
  // Guide §17 "One file": one non-DICOM source shows its details, a preview and a size estimate.
  const single = sources.length === 1 ? sources[0] : null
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
  const batchRunning = jobs.some((j) => j.status === 'queued' || j.status === 'running' || j.status === 'paused')

  const formatRows = useMemo(
    () =>
      FORMAT_OPTIONS.map((opt) => ({
        ...opt,
        disabled: !!opt.needsEncoder && !encoders[opt.needsEncoder]
      })),
    [encoders]
  )

  return (
    <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
      <div style={{ width: 360, flex: 'none', background: 'var(--bg-panel)', borderRight: '1px solid var(--border)', overflow: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>Source</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button className="btn" onClick={() => void pickFiles()}>
              Single file / multiple files&hellip;
            </button>
            <button className="btn" onClick={() => void pickFolder()}>
              Folder&hellip;
            </button>
            <button className="btn" onClick={() => setPatientPickerOpen((v) => !v)}>
              Patient&hellip;
            </button>
            {patientPickerOpen ? (
              <div style={{ maxHeight: 160, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8, padding: 6 }}>
                {patients.map((p) => (
                  <button key={p.id} onClick={() => addFromPatient(p.id)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 8px', background: 'none', border: 'none', color: 'var(--text)', fontSize: 13, borderRadius: 6 }}>
                    {p.name}
                  </button>
                ))}
              </div>
            ) : null}
            <button className="btn" onClick={() => setPlaylistPickerOpen((v) => !v)}>
              Playlist&hellip;
            </button>
            {playlistPickerOpen ? (
              <div style={{ maxHeight: 160, overflow: 'auto', border: '1px solid var(--border)', borderRadius: 8, padding: 6 }}>
                {playlists.map((p) => (
                  <button key={p.id} onClick={() => void addFromPlaylist(p.id)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 8px', background: 'none', border: 'none', color: 'var(--text)', fontSize: 13, borderRadius: 6 }}>
                    {mask(p.name)}
                  </button>
                ))}
              </div>
            ) : null}
            <button className="btn" style={{ border: '1px dashed #c98a1a', color: '#f2d68a', background: 'transparent' }} onClick={() => void pickDicom()}>
              DICOM CD / DVD / USB&hellip;
            </button>
          </div>
          {sources.length > 0 ? (
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 180, overflow: 'auto' }}>
              {sources.map((s) => (
                <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, padding: '4px 6px', borderRadius: 6, background: 'var(--bg-input)' }}>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{mask(s.label)}</span>
                  <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => removeSource(s.key)} title="Remove">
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
                title={opt.disabled ? 'Not supported by the bundled ffmpeg build on this machine.' : undefined}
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
                <input type="radio" name="converter-format" disabled={opt.disabled} checked={format === opt.id} onChange={() => {
                    setFormat(opt.id)
                    // Choosing a format by hand means the preset no longer describes it.
                    if (opt.id === 'dicom-jpegls') setPreset('lossless')
                    else if (preset === 'lossless') setPreset('custom')
                  }} />
                <span style={{ fontSize: 13 }}>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>Preset</div>
          <div role="radiogroup" aria-label="Preset" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {PRESETS.map((p) => {
              const unavailable = p.id === 'lossless' && (!encoders?.jpegls || !sources.some((s) => s.isDicom))
              return (
                <label
                  key={p.id}
                  title={unavailable ? (!encoders?.jpegls ? 'Needs the JPEG-LS encoder, which this ffmpeg build lacks' : 'Only for DICOM sources -- add a DICOM CD first') : undefined}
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
                <input type="range" min={10} max={32} value={quality} onChange={(e) => setQuality(Number(e.target.value))} style={{ width: '100%' }} />
              </div>
            ) : null}
            <div>
              <div style={{ fontSize: 13, marginBottom: 6 }}>Scale ({scalePercent}%)</div>
              <input type="range" min={25} max={200} step={5} value={scalePercent} onChange={(e) => setScalePercent(Number(e.target.value))} style={{ width: '100%' }} />
            </div>
          </>
        ) : null}

        <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <input type="checkbox" checked={stripAudio} onChange={(e) => setStripAudio(e.target.checked)} />
          <span style={{ fontSize: 13.5 }}>Strip audio</span>
        </label>

        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }} title="Strips file names and embedded metadata only -- this does not remove on-screen/burned-in patient identifiers from the video image itself.">
          <input type="checkbox" checked={deIdentify} onChange={(e) => setDeIdentify(e.target.checked)} style={{ marginTop: 2 }} />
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
            <button className="btn" onClick={() => void pickDestination()}>
              Change&hellip;
            </button>
            {destination ? (
              <button className="btn" onClick={() => setDestination(null)} title="Save into each patient's own folder again">
                Reset
              </button>
            ) : null}
          </div>
        </div>

        <button className="btn btn-primary" disabled={sources.length === 0 || batchRunning} onClick={() => void startBatch()} title={batchRunning ? 'Wait for the current batch to finish first.' : undefined}>
          {sources.length === 1 ? 'Convert' : `Start batch (${sources.length})`}
        </button>
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, padding: 20, gap: 14, overflow: 'auto' }}>
        {resumeBanner ? (
          <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--accent)', background: 'rgba(47,163,191,.1)', display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1, fontSize: 13.5 }}>An interrupted batch was found from a previous session.</div>
            <button className="btn" onClick={() => void discardInterrupted()}>
              Discard
            </button>
            <button className="btn btn-primary" onClick={() => void resumeInterrupted()}>
              Resume
            </button>
          </div>
        ) : null}

        {!queueActive && single ? (
          // Guide §17 "One file": its details, a preview and the size estimate before Convert.
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 16, fontWeight: 600 }}>{mask(single.label)}</div>
            {single.isDicom || !single.filePath ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>DICOM series — no preview before converting.</div>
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
        ) : !queueActive ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 15, textAlign: 'center' }}>
            Pick sources and a format on the left, then start the conversion.
            <br />
            Finished files appear here with progress, and in the library once done.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div role="toolbar" aria-label="Queue" style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
              <button type="button" className="btn" style={ROW_BTN} disabled={!jobs.some((j) => j.status === 'queued' || j.status === 'running')} onClick={() => void window.api.converter.pauseAll()}>
                Pause all
              </button>
              <button
                type="button"
                className="btn"
                style={ROW_BTN}
                disabled={!jobs.some((j) => j.status === 'queued' || j.status === 'running' || j.status === 'paused')}
                onClick={() => void window.api.converter.cancelAll()}
              >
                Cancel all
              </button>
              <button
                type="button"
                className="btn"
                style={ROW_BTN}
                disabled={!jobs.some((j) => j.status === 'done' || j.status === 'skipped' || j.status === 'canceled')}
                onClick={() => void window.api.converter.clearFinished()}
              >
                Clear finished
              </button>
            </div>
            {jobs.map((job) => (
              <div key={job.id} style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1, fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{job.sourceLabel}</div>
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
                    {job.status}
                  </span>
                  {job.status === 'queued' || job.status === 'running' ? (
                    <button type="button" className="btn" style={ROW_BTN} title="Pause" onClick={() => void window.api.converter.pauseJob(job.id)}>
                      Pause
                    </button>
                  ) : null}
                  {job.status === 'paused' || job.status === 'error' ? (
                    <button type="button" className="btn" style={ROW_BTN} title={job.status === 'error' ? 'Try again' : 'Resume'} onClick={() => void window.api.converter.resumeJob(job.id)}>
                      {job.status === 'error' ? 'Retry' : 'Resume'}
                    </button>
                  ) : null}
                  {job.status === 'queued' || job.status === 'running' || job.status === 'paused' ? (
                    <button type="button" className="btn" style={ROW_BTN} title="Cancel" onClick={() => void window.api.converter.cancelJob(job.id)}>
                      Cancel
                    </button>
                  ) : null}
                  <button type="button" className="icon-btn" style={{ width: 24, height: 24 }} title="Remove from the queue" aria-label="Remove from the queue" onClick={() => void window.api.converter.removeJob(job.id)}>
                    &#10005;
                  </button>
                </div>
                {job.status === 'running' ? (
                  <div style={{ height: 6, borderRadius: 3, background: 'var(--bg-input)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${job.progressPct}%`, background: 'var(--accent)', transition: 'width .2s' }} />
                  </div>
                ) : null}
                {job.message ? <div style={{ fontSize: 12.5, color: job.status === 'error' ? 'var(--danger-text)' : 'var(--text-muted)' }}>{job.message}</div> : null}
                {job.outputPath ? <div style={{ fontSize: 11.5, color: 'var(--text-faint)', wordBreak: 'break-all' }}>{mask(job.outputPath)}</div> : null}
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
        )}
      </div>

      {dicomRoot ? (
        <DicomPickerModal
          rootPath={dicomRoot}
          onClose={() => setDicomRoot(null)}
          onAdd={(items) => {
            addSources(items)
            setDicomRoot(null)
          }}
        />
      ) : null}
    </div>
  )
}
