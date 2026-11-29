import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../state/store'
import { toFileUrl } from '../lib/fileUrl'
import type { Recording } from '@shared/types'
import { maskForDisplay } from '../lib/usePatientMask'

function formatTime(t: number): string {
  if (!Number.isFinite(t)) return '00:00.00'
  const m = Math.floor(t / 60)
  const s = (t % 60).toFixed(2).padStart(5, '0')
  return `${String(m).padStart(2, '0')}:${s}`
}

export interface ComparePanelCaptureSource {
  el: HTMLVideoElement | HTMLImageElement
  width: number
  height: number
  /** 0 for an image-kind recording, which has no time axis. */
  currentTime: number
}

export interface ComparePanelHandle {
  /** The compare pane's current frame source, or null when there's nothing ready to capture. */
  getCaptureSource(): ComparePanelCaptureSource | null
}

interface ComparePanelProps {
  patientId: string | null
  /** Whether this pane's playback should follow the main stage's time proportionally. */
  linked: boolean
  /** Which pane ("C" without Shift) and keyboard focus (`[`/`]`) currently target: 0 = main stage, 1 = this pane. */
  activePane: 0 | 1
  mainCurrentTime: number
  mainPlaying: boolean
  mainDuration: number
}

const ComparePanel = forwardRef<ComparePanelHandle, ComparePanelProps>(function ComparePanel(
  { patientId, linked, activePane, mainCurrentTime, mainPlaying, mainDuration },
  ref
) {
  const patients = useAppStore((s) => s.patients)
  const compareRecording = useAppStore((s) => s.compareRecording)
  const thumbVersion = useAppStore((s) => s.thumbVersion)
  const setCompareRecording = useAppStore((s) => s.setCompareRecording)
  const toggleCompare = useAppStore((s) => s.toggleCompare)

  const patient = patients.find((p) => p.id === patientId)
  const options = useMemo<Recording[]>(() => (patient ? patient.assessments.flatMap((a) => a.recordings) : []), [patient])

  const [playbackPath, setPlaybackPath] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)

  const isVideo = !!compareRecording && compareRecording.kind !== 'image'

  useEffect(() => {
    setPlaybackPath(null)
    setCurrentTime(0)
    setDuration(0)
    if (!compareRecording) return
    void (async () => {
      if (compareRecording.kind === 'image') {
        setPlaybackPath(compareRecording.filePath)
        return
      }
      const result = await window.api.playback.ensurePlayable(compareRecording.id)
      setPlaybackPath(result.path)
    })()
  }, [compareRecording])

  function step(delta: number): void {
    const el = videoRef.current
    if (!el || !compareRecording?.fps) return
    el.pause()
    el.currentTime = Math.max(0, el.currentTime + delta / compareRecording.fps)
  }

  function togglePlay(): void {
    const el = videoRef.current
    if (!el) return
    if (el.paused) void el.play()
    else el.pause()
  }

  // Link-sync: when linked, follow the main stage's time proportionally
  // (duration-ratio mapping, no manual offset) instead of a fixed delta --
  // skipped for an image-kind compare recording, which has no time axis.
  useEffect(() => {
    if (!linked || !isVideo) return
    const el = videoRef.current
    if (!el || !mainDuration || !duration) return
    const target = Math.max(0, Math.min(duration, (mainCurrentTime / mainDuration) * duration))
    if (Math.abs(el.currentTime - target) > 0.2) {
      el.currentTime = target
    }
  }, [linked, isVideo, mainCurrentTime, mainDuration, duration])

  useEffect(() => {
    if (!linked || !isVideo) return
    const el = videoRef.current
    if (!el) return
    if (mainPlaying && el.paused) void el.play()
    else if (!mainPlaying && !el.paused) el.pause()
  }, [linked, isVideo, mainPlaying])

  useImperativeHandle(
    ref,
    () => ({
      getCaptureSource() {
        if (!compareRecording || !playbackPath) return null
        if (compareRecording.kind === 'image') {
          const el = imgRef.current
          if (!el || !el.naturalWidth || !el.naturalHeight) return null
          return { el, width: el.naturalWidth, height: el.naturalHeight, currentTime: 0 }
        }
        const el = videoRef.current
        if (!el || !el.videoWidth || !el.videoHeight) return null
        return { el, width: el.videoWidth, height: el.videoHeight, currentTime: el.currentTime }
      }
    }),
    [compareRecording, playbackPath]
  )

  const isActivePane = activePane === 1

  return (
    <div
      style={{
        width: '50%',
        flex: 'none',
        borderLeft: '1px solid var(--border)',
        outline: isActivePane ? '2px solid var(--accent)' : 'none',
        outlineOffset: -2,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        background: '#000'
      }}
    >
      <div style={{ padding: '8px 10px', display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg-header)', borderBottom: '1px solid var(--border)' }}>
        <select
          value={compareRecording?.id ?? ''}
          onChange={(e) => setCompareRecording(options.find((o) => o.id === Number(e.target.value)) ?? null)}
          style={{ flex: 1, minWidth: 0, height: 32, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 13, padding: '0 8px' }}
        >
          <option value="">{patient ? `${patient.name} — choose a file…` : 'Choose a file…'}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {maskForDisplay(o.fileName)}
            </option>
          ))}
        </select>
        <button className="icon-btn" style={{ width: 30, height: 30 }} title="Close compare" onClick={toggleCompare}>
          ✕
        </button>
      </div>
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 0 }}>
        {!compareRecording ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13, textAlign: 'center', padding: 16 }}>Pick a file above to compare side by side.</div>
        ) : !playbackPath ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Preparing…</div>
        ) : compareRecording.kind === 'image' ? (
          <img ref={imgRef} src={toFileUrl(playbackPath, thumbVersion)} alt={compareRecording.fileName} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
        ) : (
          <video
            ref={videoRef}
            src={toFileUrl(playbackPath)}
            style={{ maxWidth: '100%', maxHeight: '100%' }}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onSeeked={(e) => setCurrentTime(e.currentTarget.currentTime)}
          />
        )}
      </div>
      {compareRecording && compareRecording.kind !== 'image' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderTop: '1px solid var(--border)' }}>
          <button
            className="btn btn-primary"
            style={{ height: 34, padding: '0 14px' }}
            onClick={togglePlay}
            disabled={linked && isVideo}
            title={linked && isVideo ? 'Unlink to control this pane directly' : undefined}
          >
            Play
          </button>
          <button
            className="btn"
            style={{ height: 34, padding: '0 10px' }}
            onClick={() => step(-1)}
            disabled={linked && isVideo}
            title={linked && isVideo ? 'Unlink to control this pane directly' : 'Previous frame'}
          >
            −1
          </button>
          <button
            className="btn"
            style={{ height: 34, padding: '0 10px' }}
            onClick={() => step(1)}
            disabled={linked && isVideo}
            title={linked && isVideo ? 'Unlink to control this pane directly' : 'Next frame'}
          >
            +1
          </button>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{formatTime(currentTime)}</div>
        </div>
      ) : null}
    </div>
  )
})

export default ComparePanel
