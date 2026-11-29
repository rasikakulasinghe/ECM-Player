import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../../state/store'
import DicomPickerModal from './DicomPickerModal'
import type {
  ConverterEncoderSupport,
  ConverterFormat,
  ConverterJobOptions,
  ConverterJobState,
  ConverterQueueState,
  ConverterSourceItem
} from '@shared/types'
import { usePatientMask } from '../../lib/usePatientMask'

const FORMAT_OPTIONS: { id: ConverterFormat; label: string; needsEncoder?: keyof ConverterEncoderSupport }[] = [
  { id: 'h264', label: 'H.264 (MP4) -- compatible, good quality' },
  { id: 'h265', label: 'H.265 / HEVC (MP4) -- smaller files', needsEncoder: 'h265' },
  { id: 'dicom-jpegls', label: 'Lossless archive (DICOM JPEG-LS)', needsEncoder: 'jpegls' },
  { id: 'png-sequence', label: 'PNG sequence (one file per frame)' },
  { id: 'png-still', label: 'Single PNG still (first frame)' }
]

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
  const [format, setFormat] = useState<ConverterFormat>('h264')
  const [quality, setQuality] = useState(20)
  const [scalePercent, setScalePercent] = useState(100)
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

  useEffect(() => {
    void window.api.converter.listEncoders().then(setEncoders)
    void window.api.converter.getQueueState().then(setResumeBanner)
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
    const detail = await window.api.playlists.getTree(playlistId)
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
    if (sources.length === 0 || !destination) return
    const options: ConverterJobOptions = { format, quality, scalePercent, stripAudio, deIdentify }
    await window.api.converter.enqueue(sources, destination, options)
    setResumeBanner(null)
  }

  async function resumeInterrupted(): Promise<void> {
    if (!resumeBanner) return
    setSources(resumeBanner.sources)
    setFormat(resumeBanner.options.format)
    setQuality(resumeBanner.options.quality)
    setScalePercent(resumeBanner.options.scalePercent)
    setStripAudio(resumeBanner.options.stripAudio)
    setDeIdentify(resumeBanner.options.deIdentify)
    setDestination(resumeBanner.destinationFolder)
    const pending = resumeBanner.sources.filter((s) =>
      resumeBanner.jobs.some((j) => j.sourceKey === s.key && (j.status === 'queued' || j.status === 'error' || j.status === 'running'))
    )
    await window.api.converter.enqueue(pending.length > 0 ? pending : resumeBanner.sources, resumeBanner.destinationFolder, resumeBanner.options)
    setResumeBanner(null)
  }

  async function discardInterrupted(): Promise<void> {
    await window.api.converter.clearQueueState()
    setResumeBanner(null)
  }

  const queueActive = jobs.length > 0
  // The main-process queue is single-batch (shared `destinationFolder`/
  // `activeOptions` module state) -- never let a second batch be started
  // while any job from the current one hasn't reached a final status yet.
  const batchRunning = jobs.some((j) => j.status === 'queued' || j.status === 'running')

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
                    {p.name}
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
                <input type="radio" name="converter-format" disabled={opt.disabled} checked={format === opt.id} onChange={() => setFormat(opt.id)} />
                <span style={{ fontSize: 13 }}>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>

        {format === 'h264' || format === 'h265' ? (
          <div>
            <div style={{ fontSize: 13, marginBottom: 6 }}>Quality (CRF {quality}, lower = better)</div>
            <input type="range" min={10} max={32} value={quality} onChange={(e) => setQuality(Number(e.target.value))} style={{ width: '100%' }} />
          </div>
        ) : null}

        <div>
          <div style={{ fontSize: 13, marginBottom: 6 }}>Scale ({scalePercent}%)</div>
          <input type="range" min={25} max={200} step={5} value={scalePercent} onChange={(e) => setScalePercent(Number(e.target.value))} style={{ width: '100%' }} />
        </div>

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
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 8 }}>Destination</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-input)', fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {destination ? mask(destination) : 'Choose a folder…'}
            </div>
            <button className="btn" onClick={() => void pickDestination()}>
              Browse&hellip;
            </button>
          </div>
        </div>

        <button className="btn btn-primary" disabled={sources.length === 0 || !destination || batchRunning} onClick={() => void startBatch()} title={batchRunning ? 'Wait for the current batch to finish first.' : undefined}>
          Start conversion ({sources.length})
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

        {!queueActive ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 15, textAlign: 'center' }}>
            Pick sources and a format on the left, then start the conversion.
            <br />
            Finished files appear here with progress, and in the library once done.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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
                              : 'var(--text-muted)'
                    }}
                  >
                    {job.status}
                  </span>
                  {job.status === 'queued' || job.status === 'running' ? (
                    <button className="icon-btn" style={{ width: 24, height: 24 }} title="Cancel" onClick={() => void window.api.converter.cancelJob(job.id)}>
                      &#10005;
                    </button>
                  ) : null}
                </div>
                {job.status === 'running' ? (
                  <div style={{ height: 6, borderRadius: 3, background: 'var(--bg-input)', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${job.progressPct}%`, background: 'var(--accent)', transition: 'width .2s' }} />
                  </div>
                ) : null}
                {job.message ? <div style={{ fontSize: 12.5, color: job.status === 'error' ? 'var(--danger-text)' : 'var(--text-muted)' }}>{job.message}</div> : null}
                {job.outputPath ? <div style={{ fontSize: 11.5, color: 'var(--text-faint)', wordBreak: 'break-all' }}>{mask(job.outputPath)}</div> : null}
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
