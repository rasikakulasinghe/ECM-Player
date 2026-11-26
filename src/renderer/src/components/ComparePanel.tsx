import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../state/store'
import { toFileUrl } from '../lib/fileUrl'
import type { Recording } from '@shared/types'

function formatTime(t: number): string {
  if (!Number.isFinite(t)) return '00:00.00'
  const m = Math.floor(t / 60)
  const s = (t % 60).toFixed(2).padStart(5, '0')
  return `${String(m).padStart(2, '0')}:${s}`
}

export default function ComparePanel({ patientId }: { patientId: string | null }): JSX.Element {
  const patients = useAppStore((s) => s.patients)
  const compareRecording = useAppStore((s) => s.compareRecording)
  const setCompareRecording = useAppStore((s) => s.setCompareRecording)
  const toggleCompare = useAppStore((s) => s.toggleCompare)

  const patient = patients.find((p) => p.id === patientId)
  const options = useMemo<Recording[]>(() => (patient ? patient.assessments.flatMap((a) => a.recordings) : []), [patient])

  const [playbackPath, setPlaybackPath] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [currentTime, setCurrentTime] = useState(0)

  useEffect(() => {
    setPlaybackPath(null)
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

  return (
    <div style={{ width: '50%', flex: 'none', borderLeft: '1px solid var(--border)', display: 'flex', flexDirection: 'column', minHeight: 0, background: '#000' }}>
      <div style={{ padding: '8px 10px', display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg-header)', borderBottom: '1px solid var(--border)' }}>
        <select
          value={compareRecording?.id ?? ''}
          onChange={(e) => setCompareRecording(options.find((o) => o.id === Number(e.target.value)) ?? null)}
          style={{ flex: 1, minWidth: 0, height: 32, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 13, padding: '0 8px' }}
        >
          <option value="">{patient ? `${patient.name} — choose a file…` : 'Choose a file…'}</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.fileName}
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
          <img src={toFileUrl(playbackPath)} alt={compareRecording.fileName} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
        ) : (
          <video
            ref={videoRef}
            src={toFileUrl(playbackPath)}
            style={{ maxWidth: '100%', maxHeight: '100%' }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onSeeked={(e) => setCurrentTime(e.currentTarget.currentTime)}
          />
        )}
      </div>
      {compareRecording && compareRecording.kind !== 'image' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderTop: '1px solid var(--border)' }}>
          <button className="btn btn-primary" style={{ height: 34, padding: '0 14px' }} onClick={togglePlay}>
            Play
          </button>
          <button className="btn" style={{ height: 34, padding: '0 10px' }} onClick={() => step(-1)} title="Previous frame">
            −1
          </button>
          <button className="btn" style={{ height: 34, padding: '0 10px' }} onClick={() => step(1)} title="Next frame">
            +1
          </button>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>{formatTime(currentTime)}</div>
        </div>
      ) : null}
    </div>
  )
}
