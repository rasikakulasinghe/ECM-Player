import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../state/store'
import { toFileUrl } from '../lib/fileUrl'
import { isTypingTarget } from '../lib/isTypingTarget'
import Transport from './Transport'
import PlayAllBanner from './PlayAllBanner'

export default function Stage(): JSX.Element {
  const selectedRecording = useAppStore((s) => s.selectedRecording)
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

  const isImage = selectedRecording?.kind === 'image'

  const videoRef = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [loop, setLoop] = useState(false)

  const fps = selectedRecording?.fps ?? null
  const frameCount = selectedRecording?.frameCount ?? null

  useEffect(() => {
    setPlaying(false)
    setCurrentTime(0)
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

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ height: 52, display: 'flex', alignItems: 'center', gap: 10, padding: '0 16px', borderBottom: '1px solid var(--border)', flex: 'none' }}>
        {selectedRecording ? (
          <>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: 'var(--accent)', color: '#06222b' }}>
              {selectedRecording.studyType ?? (selectedRecording.kind === 'image' ? 'IMG' : 'VIDEO')}
            </span>
            <span style={{ fontSize: 16, fontWeight: 600 }}>{selectedRecording.fileName}</span>
            {playbackLoading ? <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Preparing…</span> : null}
          </>
        ) : (
          <span style={{ fontSize: 15, color: 'var(--text-muted)' }}>No recording selected</span>
        )}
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

      <div style={{ flex: 1, background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 0 }}>
        {selectedRecording && playbackPath && isImage ? (
          <img src={toFileUrl(playbackPath)} alt={selectedRecording.fileName} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
        ) : selectedRecording && playbackPath ? (
          <video
            ref={videoRef}
            src={toFileUrl(playbackPath)}
            loop={loop}
            style={{ maxWidth: '100%', maxHeight: '100%' }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
            onTimeUpdate={(e) => syncFrame(e.currentTarget.currentTime)}
            onSeeked={(e) => syncFrame(e.currentTarget.currentTime)}
            onEnded={() => {
              if (playQueue && !loop) playQueueNext()
            }}
          />
        ) : selectedRecording ? (
          <div style={{ color: 'var(--text-muted)' }}>Preparing video…</div>
        ) : (
          <div style={{ color: 'var(--text-muted)', fontSize: 15 }}>Select a recording from the left to begin.</div>
        )}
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
