import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { useAppStore } from '../state/store'
import { toFileUrl } from '../lib/fileUrl'
import { badgeFor } from '../lib/badge'
import { isTypingTarget } from '../lib/isTypingTarget'
import Transport from './Transport'
import PlayAllBanner from './PlayAllBanner'
import ComparePanel from './ComparePanel'
import MoreToolsMenu from './MoreToolsMenu'

const ZOOM_MIN = 1
const ZOOM_MAX = 4
const ZOOM_STEP = 0.25

export default function Stage(): JSX.Element {
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const selectedPatientId = useAppStore((s) => s.selectedPatientId)
  const patients = useAppStore((s) => s.patients)
  const playbackPath = useAppStore((s) => s.playbackPath)
  const playbackLoading = useAppStore((s) => s.playbackLoading)
  const videoNotes = useAppStore((s) => s.videoNotes)
  const setCurrentFrame = useAppStore((s) => s.setCurrentFrame)
  const currentFrame = useAppStore((s) => s.currentFrame)
  const tab = useAppStore((s) => s.tab)
  const playQueue = useAppStore((s) => s.playQueue)
  const playQueueNext = useAppStore((s) => s.playQueueNext)
  const playQueuePrev = useAppStore((s) => s.playQueuePrev)
  const stopPlayAll = useAppStore((s) => s.stopPlayAll)
  const compareOpen = useAppStore((s) => s.compareOpen)
  const consumeResumeSeek = useAppStore((s) => s.consumeResumeSeek)
  const saveResumePoint = useAppStore((s) => s.saveResumePoint)

  const patient = patients.find((p) => p.id === selectedPatientId)
  const isImage = selectedRecording?.kind === 'image'

  const videoRef = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [loop, setLoop] = useState(false)

  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const dragState = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)

  const fps = selectedRecording?.fps ?? null
  const frameCount = selectedRecording?.frameCount ?? null

  useEffect(() => {
    setPlaying(false)
    setCurrentTime(0)
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [playbackPath])

  function syncFrame(time: number): void {
    setCurrentTime(time)
    if (fps) setCurrentFrame(Math.round(time * fps))
  }

  function togglePlay(): void {
    const el = videoRef.current
    if (!el) return
    if (el.paused) void el.play()
    else el.pause()
  }

  function seekTo(time: number): void {
    const el = videoRef.current
    if (!el) return
    el.currentTime = Math.max(0, Math.min(duration || time, time))
  }

  function stepFrame(delta: number): void {
    if (!fps) return
    const el = videoRef.current
    if (!el) return
    el.pause()
    const next = Math.max(0, currentFrame + delta)
    seekTo(next / fps)
  }

  // Resume a saved position once, the first time this recording's metadata loads.
  function handleLoadedMetadata(d: number): void {
    setDuration(d)
    const resumeAt = consumeResumeSeek()
    if (resumeAt) seekTo(resumeAt)
  }

  // Periodically remember playback position so the app can offer to resume next
  // launch. currentTime is read through a ref so the interval itself doesn't
  // reset on every timeupdate tick (which would never let it actually fire).
  const currentTimeRef = useRef(currentTime)
  currentTimeRef.current = currentTime
  useEffect(() => {
    if (!selectedRecording) return
    const id = selectedRecording.id
    const t = setInterval(() => saveResumePoint(id, currentTimeRef.current), 5000)
    return () => clearInterval(t)
  }, [selectedRecording, saveResumePoint])

  function clampZoom(z: number): number {
    return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z))
  }

  function zoomBy(delta: number): void {
    setZoom((z) => {
      const next = clampZoom(z + delta)
      if (next === ZOOM_MIN) setPan({ x: 0, y: 0 })
      return next
    })
  }

  function resetZoom(): void {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  function onCanvasMouseDown(e: ReactMouseEvent): void {
    if (zoom <= 1) return
    dragState.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
  }

  function onCanvasMouseMove(e: ReactMouseEvent): void {
    if (!dragState.current) return
    const dx = e.clientX - dragState.current.x
    const dy = e.clientY - dragState.current.y
    setPan({ x: dragState.current.panX + dx, y: dragState.current.panY + dy })
  }

  function onCanvasMouseUp(): void {
    dragState.current = null
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if (tab !== 'player' || !selectedRecording || isTypingTarget(e.target)) return
      switch (e.key) {
        case ' ':
          e.preventDefault()
          togglePlay()
          break
        case 'ArrowLeft':
          e.preventDefault()
          if (e.shiftKey) seekTo(currentTime - 1)
          else stepFrame(-1)
          break
        case 'ArrowRight':
          e.preventDefault()
          if (e.shiftKey) seekTo(currentTime + 1)
          else stepFrame(1)
          break
        case 'r':
        case 'R':
          setLoop((v) => !v)
          break
        default:
          break
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, selectedRecording, currentTime, currentFrame, fps, duration])

  const marks = fps ? videoNotes.map((n) => n.frame / fps) : []

  // Image items in a Play All queue have no natural "end" event, so advance
  // after a fixed dwell time instead.
  const [dwellLeft, setDwellLeft] = useState<number | null>(null)
  useEffect(() => {
    setDwellLeft(null)
    if (!isImage || !playQueue) return
    const DWELL_SECONDS = 4
    setDwellLeft(DWELL_SECONDS)
    const start = Date.now()
    const tick = setInterval(() => {
      const left = DWELL_SECONDS - (Date.now() - start) / 1000
      if (left <= 0) {
        clearInterval(tick)
        playQueueNext()
      } else {
        setDwellLeft(left)
      }
    }, 200)
    return () => clearInterval(tick)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isImage, playbackPath, playQueue?.index])

  const badge = selectedRecording ? badgeFor(selectedRecording) : null

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ height: 52, display: 'flex', alignItems: 'center', gap: 10, padding: '0 16px', borderBottom: '1px solid var(--border)', flex: 'none' }}>
        {selectedRecording && badge ? (
          <>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: badge.color, color: '#fff', flex: 'none' }}>
              {badge.label}
            </span>
            <span style={{ fontSize: 16, fontWeight: 600, flex: 'none' }}>{patient?.name ?? selectedRecording.fileName}</span>
            <span style={{ fontSize: 13, color: 'var(--text-muted)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {patient ? selectedRecording.fileName : ''}
            </span>
            {playbackLoading ? <span style={{ fontSize: 13, color: 'var(--text-muted)', flex: 'none' }}>Preparing…</span> : null}
          </>
        ) : (
          <span style={{ fontSize: 15, color: 'var(--text-muted)' }}>No recording selected</span>
        )}
        <div style={{ flex: 1 }} />
        <button
          className="btn"
          disabled={!selectedRecording}
          onClick={() => selectedRecording && window.api.projector.open(selectedRecording.id)}
          title="Open this recording in a separate window for a second monitor or projector"
          style={{ flex: 'none' }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="12" rx="1" />
            <path d="M8 20h8M12 16v4" />
          </svg>
          Projector
        </button>
        <MoreToolsMenu />
      </div>

      {playQueue ? (
        <PlayAllBanner
          playlistName={playQueue.playlistName}
          position={playQueue.index + 1}
          total={playQueue.items.length}
          dwellLeft={isImage ? dwellLeft : null}
          onPrev={playQueuePrev}
          onNext={playQueueNext}
          onStop={stopPlayAll}
        />
      ) : null}

      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <div
          style={{ flex: 1, background: '#000', position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 0 }}
          onMouseDown={onCanvasMouseDown}
          onMouseMove={onCanvasMouseMove}
          onMouseUp={onCanvasMouseUp}
          onMouseLeave={onCanvasMouseUp}
        >
          {selectedRecording ? (
            <div
              style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: 'center center',
                cursor: zoom > 1 ? 'grab' : 'default'
              }}
            >
              {playbackPath && isImage ? (
                <img src={toFileUrl(playbackPath)} alt={selectedRecording.fileName} draggable={false} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
              ) : playbackPath ? (
                <video
                  ref={videoRef}
                  src={toFileUrl(playbackPath)}
                  loop={loop}
                  style={{ maxWidth: '100%', maxHeight: '100%' }}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onLoadedMetadata={(e) => handleLoadedMetadata(e.currentTarget.duration)}
                  onTimeUpdate={(e) => syncFrame(e.currentTarget.currentTime)}
                  onSeeked={(e) => syncFrame(e.currentTarget.currentTime)}
                  onEnded={() => {
                    if (playQueue && !loop) playQueueNext()
                  }}
                />
              ) : (
                <div style={{ color: 'var(--text-muted)' }}>Preparing video…</div>
              )}
            </div>
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: 15 }}>Select a recording from the left to begin.</div>
          )}

          {selectedRecording ? (
            <div style={{ position: 'absolute', top: 10, left: 12, display: 'flex', flexDirection: 'column', gap: 6, pointerEvents: 'none' }}>
              <div style={{ fontSize: 12, color: '#9fe0c0', fontFamily: 'Consolas, monospace' }}>
                {frameCount ? `Frame ${currentFrame} / ${frameCount}` : null}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, pointerEvents: 'auto' }}>
                <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => zoomBy(-ZOOM_STEP)} disabled={zoom <= ZOOM_MIN} title="Zoom out">
                  −
                </button>
                <span style={{ fontSize: 11, color: 'var(--text-muted)', width: 40, textAlign: 'center' }}>{Math.round(zoom * 100)}%</span>
                <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => zoomBy(ZOOM_STEP)} disabled={zoom >= ZOOM_MAX} title="Zoom in">
                  +
                </button>
                {zoom > 1 ? (
                  <button className="icon-btn" style={{ width: 24, height: 24, fontSize: 10 }} onClick={resetZoom} title="Reset zoom">
                    1:1
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        {compareOpen ? <ComparePanel patientId={selectedPatientId} /> : null}
      </div>

      {!isImage ? (
        <Transport
          playing={playing}
          onTogglePlay={togglePlay}
          currentTime={currentTime}
          duration={duration}
          onSeek={seekTo}
          loop={loop}
          onToggleLoop={() => setLoop((v) => !v)}
          frame={currentFrame}
          frameCount={frameCount}
          marks={marks}
          disabled={!selectedRecording || !playbackPath}
        />
      ) : null}
    </div>
  )
}
