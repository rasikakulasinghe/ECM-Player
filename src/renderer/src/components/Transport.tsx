import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { formatTime, seekPercent, sliderKeySeek, timeAtFraction } from '../lib/playerChrome'

interface TransportProps {
  /** The recording on screen: a drag on the time line ends when it changes. */
  fileId: number | null
  playing: boolean
  onTogglePlay: () => void
  currentTime: number
  duration: number
  onSeek: (time: number) => void
  loop: boolean
  onToggleLoop: () => void
  marks: number[] // tick positions, in seconds
  disabled: boolean
  /** A still picture: the bar shows, disabled, with "Still image" for the time (guide §3). */
  isImage: boolean
  /** Previous / next file arrows, shown beside Repeat while it is on; null = nothing that way (greyed out). */
  onPrevFile: (() => void) | null
  onNextFile: (() => void) | null
}

/** The play bar under the video (guide §3): Play, time line, time, Repeat. */
export default function Transport(props: TransportProps): JSX.Element {
  const { playing, onTogglePlay, currentTime, duration, onSeek, loop, onToggleLoop, marks, isImage, onPrevFile, onNextFile } = props
  const disabled = props.disabled || isImage
  const trackRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const pct = seekPercent(currentTime, duration)
  useEffect(() => {
    draggingRef.current = false
  }, [props.fileId])

  function timeAt(clientX: number): number {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return 0
    return timeAtFraction((clientX - rect.left) / rect.width, duration)
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>): void {
    if (disabled || e.button !== 0) return
    draggingRef.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    onSeek(timeAt(e.clientX))
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>): void {
    if (draggingRef.current) onSeek(timeAt(e.clientX))
  }

  function endDrag(e: ReactPointerEvent<HTMLDivElement>): void {
    if (!draggingRef.current) return
    draggingRef.current = false
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }

  // ← / → reach the Stage's own frame-step keys (one frame, Shift = one second); the
  // slider adds the usual Home / End and Page Up / Down (five seconds).
  function onSliderKeyDown(e: ReactKeyboardEvent<HTMLDivElement>): void {
    if (disabled) return
    const next = sliderKeySeek(e.key, currentTime, duration)
    if (next === null) return
    e.preventDefault()
    e.stopPropagation()
    onSeek(next)
  }

  return (
    <div className={`play-bar${disabled ? ' is-disabled' : ''}`}>
      <button
        type="button"
        className="play-bar-play"
        disabled={disabled}
        onClick={onTogglePlay}
        aria-label={playing ? 'Pause (Space)' : 'Play (Space)'}
        title={playing ? 'Pause (Space)' : 'Play (Space)'}
      >
        {playing ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="4" width="4" height="16" rx="1" />
            <rect x="14" y="4" width="4" height="16" rx="1" />
          </svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" />
          </svg>
        )}
      </button>

      <div className="seek-area">
        <div
          ref={trackRef}
          className="seek"
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label="Time line"
          aria-disabled={disabled || undefined}
          aria-valuemin={0}
          aria-valuemax={Math.round((duration || 0) * 100) / 100}
          aria-valuenow={Math.round((currentTime || 0) * 100) / 100}
          aria-valuetext={isImage ? 'Still image' : `${formatTime(currentTime)} of ${formatTime(duration)}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onKeyDown={onSliderKeyDown}
        >
          <div className="seek-track" aria-hidden="true">
            <div className="seek-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
        {/* Beside the slider, not in it: screen readers skip what is inside one. */}
        {marks.map((t, i) => (
          // Guide §8: click a note's mark on the time line to jump to it. A wider
          // transparent hit area around the thin pink line keeps it easy to hit.
          <button
            // F99: keyed by its time (index only to tell two notes at one time apart), and reachable with Tab.
            key={`${t}-${i}`}
            type="button"
            className="seek-mark"
            title={`Note at ${formatTime(t)}`}
            aria-label={`Jump to note at ${formatTime(t)}`}
            disabled={disabled}
            // Don't take focus from where it is.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSeek(t)}
            style={{ left: `${seekPercent(t, duration)}%` }}
          >
            <span aria-hidden="true" />
          </button>
        ))}
        <div className="seek-dot" aria-hidden="true" style={{ left: `${pct}%` }} />
      </div>

      <div className="play-bar-time">{isImage ? 'Still image' : `${formatTime(currentTime)} / ${formatTime(duration)}`}</div>

      <div className="play-bar-divider" aria-hidden="true" />

      <button
        type="button"
        className={`stage-tool${loop ? ' is-on' : ''}`}
        // Usable on a picture too: it is how an auto-advance countdown is stopped.
        disabled={props.disabled}
        onClick={onToggleLoop}
        aria-label="Repeat (R)"
        aria-pressed={loop}
        title="Repeat (R)"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3" />
        </svg>
      </button>

      {loop ? (
        <>
          <button
            type="button"
            className="stage-tool play-bar-step"
            disabled={!onPrevFile}
            onClick={() => onPrevFile?.()}
            aria-label="Previous file"
            title="Previous file"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 20L9 12l10-8v16zM5 19V5" />
            </svg>
          </button>
          <button
            type="button"
            className="stage-tool play-bar-step"
            disabled={!onNextFile}
            onClick={() => onNextFile?.()}
            aria-label="Next file"
            title="Next file"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 4l10 8-10 8V4zM19 5v14" />
            </svg>
          </button>
        </>
      ) : null}
    </div>
  )
}
