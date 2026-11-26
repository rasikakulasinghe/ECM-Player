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
const ZOOM_TOGGLE = 2

const BRIGHTNESS_DEFAULT = 100
const CONTRAST_DEFAULT = 100
const BRIGHTNESS_MIN = 50
const BRIGHTNESS_MAX = 150
const CONTRAST_MIN = 50
const CONTRAST_MAX = 150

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
  const showToast = useAppStore((s) => s.showToast)

  const patient = patients.find((p) => p.id === selectedPatientId)
  const isImage = selectedRecording?.kind === 'image'

  const videoRef = useRef<HTMLVideoElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const stageContainerRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [loop, setLoop] = useState(false)

  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const dragState = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)

  const [brightness, setBrightness] = useState(BRIGHTNESS_DEFAULT)
  const [contrast, setContrast] = useState(CONTRAST_DEFAULT)
  const [bcOpen, setBcOpen] = useState(false)
  const bcPopoverRef = useRef<HTMLDivElement>(null)

  const [isFullscreen, setIsFullscreen] = useState(false)

  const fps = selectedRecording?.fps ?? null
  const frameCount = selectedRecording?.frameCount ?? null
  const filterCss = `brightness(${brightness}%) contrast(${contrast}%)`

  useEffect(() => {
    setPlaying(false)
    setCurrentTime(0)
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setBrightness(BRIGHTNESS_DEFAULT)
    setContrast(CONTRAST_DEFAULT)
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

  function toggleZoom(): void {
    if (zoom > ZOOM_MIN) {
      resetZoom()
    } else {
      setZoom(ZOOM_TOGGLE)
      setPan({ x: 0, y: 0 })
    }
  }

  async function toggleFullscreen(): Promise<void> {
    if (!selectedRecording) return
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen()
      } catch (err) {
        showToast(`Could not exit full screen: ${(err as Error).message}`)
      }
      return
    }
    const el = stageContainerRef.current
    if (!el) return
    try {
      await el.requestFullscreen()
    } catch (err) {
      showToast(`Could not enter full screen: ${(err as Error).message}`)
    }
  }

  function resetBrightnessContrast(): void {
    setBrightness(BRIGHTNESS_DEFAULT)
    setContrast(CONTRAST_DEFAULT)
  }

  function captureFrame(): void {
    if (!selectedRecording) return

    let source: HTMLVideoElement | HTMLImageElement | null
    let width: number
    let height: number
    let frame: number

    if (isImage) {
      source = imgRef.current
      if (!source) {
        showToast('No image to capture.')
        return
      }
      width = source.naturalWidth
      height = source.naturalHeight
      frame = 0
    } else {
      source = videoRef.current
      if (!source) {
        showToast('No video to capture.')
        return
      }
      width = source.videoWidth
      height = source.videoHeight
      // Use the <video> element's own currentTime, not the store's currentFrame
      // (which only updates on timeupdate/seeked and can lag the painted frame).
      frame = fps ? Math.round(source.currentTime * fps) : 0
    }

    if (!width || !height) {
      showToast('Nothing to capture yet.')
      return
    }

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      showToast('Could not prepare the capture.')
      return
    }

    try {
      // Bake in the on-screen brightness/contrast adjustment so the saved PNG
      // matches what's actually visible, not the raw source frame.
      ctx.filter = filterCss
      ctx.drawImage(source, 0, 0, width, height)

      canvas.toBlob((blob) => {
        if (!blob) {
          showToast('Could not create the capture image.')
          return
        }
        void blob
          .arrayBuffer()
          .then((buf) => window.api.library.saveCapture(selectedRecording.id, frame, buf))
          .then(({ path }) => showToast(`Saved frame to ${path}`))
          .catch((err) => showToast(`Could not save frame: ${(err as Error).message}`))
      }, 'image/png')
    } catch (err) {
      showToast(`Could not capture this frame: ${(err as Error).message}`)
    }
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
        case 'z':
        case 'Z':
          toggleZoom()
          break
        case 'f':
        case 'F':
          void toggleFullscreen()
          break
        case 'c':
        case 'C':
          captureFrame()
          break
        default:
          break
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, selectedRecording, currentTime, currentFrame, fps, duration, zoom, brightness, contrast, isImage])

  // Ctrl+wheel zoom, centered on the pointer position, clamped to ZOOM_MIN/MAX.
  // Reads zoom/pan directly from component state (re-attaching on change) and
  // issues setZoom/setPan once each as plain values -- never nests one setter
  // inside the other's updater callback, which would double-apply under
  // <React.StrictMode>'s dev-mode double-invoke of updater functions.
  useEffect(() => {
    const el = stageContainerRef.current
    if (!el) return
    const container = el
    function onWheel(e: WheelEvent): void {
      if (!e.ctrlKey) return
      e.preventDefault()
      if (tab !== 'player' || !selectedRecording) return
      if (e.deltaY === 0) return

      const sOld = zoom
      const sNew = clampZoom(sOld + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP))
      if (sNew === sOld) return

      if (sNew === ZOOM_MIN) {
        setZoom(sNew)
        setPan({ x: 0, y: 0 })
        return
      }

      const rect = container.getBoundingClientRect()
      const qx = e.clientX - rect.left - rect.width / 2
      const qy = e.clientY - rect.top - rect.height / 2
      const panX = qx - (sNew / sOld) * (qx - pan.x)
      const panY = qy - (sNew / sOld) * (qy - pan.y)
      setZoom(sNew)
      setPan({ x: panX, y: panY })
    }
    container.addEventListener('wheel', onWheel, { passive: false })
    return () => container.removeEventListener('wheel', onWheel)
  }, [tab, selectedRecording, zoom, pan])

  // Sync local fullscreen state off the browser event (covers Esc-driven exits
  // too), and reset a zoomed/panned view so the stage's changed pixel
  // dimensions don't leave the content visibly shifted.
  useEffect(() => {
    function onFullscreenChange(): void {
      setIsFullscreen(document.fullscreenElement === stageContainerRef.current)
      if (zoom > ZOOM_MIN) setPan({ x: 0, y: 0 })
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [zoom])

  // Brightness/contrast popover: click-outside-to-close, same pattern as MoreToolsMenu.
  useEffect(() => {
    if (!bcOpen) return
    function onClickOutside(e: MouseEvent): void {
      if (bcPopoverRef.current && !bcPopoverRef.current.contains(e.target as Node)) setBcOpen(false)
    }
    window.addEventListener('mousedown', onClickOutside)
    return () => window.removeEventListener('mousedown', onClickOutside)
  }, [bcOpen])

  // Layered Esc handling for this component's own view-state layers: the
  // brightness/contrast popover, then full screen, then zoom -- one layer per
  // press. Attached with `capture: true` and, when a layer is actually
  // closed, stops the event with `stopImmediatePropagation` so it never also
  // reaches App.tsx's own (bubble-phase) Escape handler. When the Settings
  // dialog is open, this does nothing and lets that bubble-phase handler close
  // it first, per the frozen Esc-layering order. When none of this
  // component's layers are open, it does nothing and lets the keypress fall
  // through exactly as before (e.g. clearing search in App.tsx).
  useEffect(() => {
    function onKeyDownCapture(e: KeyboardEvent): void {
      if (e.key !== 'Escape') return
      if (useAppStore.getState().settingsOpen) return

      if (bcOpen) {
        setBcOpen(false)
        e.stopImmediatePropagation()
        return
      }
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {})
        e.stopImmediatePropagation()
        return
      }
      if (zoom > ZOOM_MIN) {
        resetZoom()
        e.stopImmediatePropagation()
        return
      }
    }
    window.addEventListener('keydown', onKeyDownCapture, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDownCapture, { capture: true })
  }, [bcOpen, zoom])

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

        <div ref={bcPopoverRef} style={{ position: 'relative', flex: 'none' }}>
          <button
            className="btn"
            disabled={!selectedRecording}
            onClick={() => setBcOpen((v) => !v)}
            title="Brightness & contrast"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" />
            </svg>
            Brightness
          </button>
          {bcOpen ? (
            <div
              style={{
                position: 'absolute',
                top: '100%',
                right: 0,
                marginTop: 6,
                width: 240,
                background: 'var(--bg-panel)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                boxShadow: '0 12px 28px rgba(0,0,0,.45)',
                padding: 14,
                zIndex: 30,
                display: 'flex',
                flexDirection: 'column',
                gap: 10
              }}
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, color: 'var(--text-muted)' }}>
                Brightness {brightness}%
                <input
                  type="range"
                  min={BRIGHTNESS_MIN}
                  max={BRIGHTNESS_MAX}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, color: 'var(--text-muted)' }}>
                Contrast {contrast}%
                <input
                  type="range"
                  min={CONTRAST_MIN}
                  max={CONTRAST_MAX}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                />
              </label>
              <button className="btn" onClick={resetBrightnessContrast} style={{ alignSelf: 'flex-start' }}>
                Reset
              </button>
            </div>
          ) : null}
        </div>

        <button
          className="btn"
          disabled={!selectedRecording}
          onClick={() => void toggleFullscreen()}
          title="Full screen (F / double-click)"
          style={{ flex: 'none' }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" />
          </svg>
          {isFullscreen ? 'Exit full screen' : 'Full screen'}
        </button>

        <button
          className="btn"
          disabled={!selectedRecording || !playbackPath}
          onClick={captureFrame}
          title="Save current frame as PNG (C)"
          style={{ flex: 'none' }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
            <circle cx="12" cy="13" r="4" />
          </svg>
          Save frame
        </button>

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
          ref={stageContainerRef}
          style={{ flex: 1, background: '#000', position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 0 }}
          onMouseDown={onCanvasMouseDown}
          onMouseMove={onCanvasMouseMove}
          onMouseUp={onCanvasMouseUp}
          onMouseLeave={onCanvasMouseUp}
          onDoubleClick={() => void toggleFullscreen()}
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
                filter: filterCss,
                cursor: zoom > 1 ? 'grab' : 'default'
              }}
            >
              {playbackPath && isImage ? (
                <img
                  ref={imgRef}
                  src={toFileUrl(playbackPath)}
                  alt={selectedRecording.fileName}
                  draggable={false}
                  style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                />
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
