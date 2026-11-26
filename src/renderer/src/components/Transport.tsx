interface TransportProps {
  playing: boolean
  onTogglePlay: () => void
  currentTime: number
  duration: number
  onSeek: (time: number) => void
  loop: boolean
  onToggleLoop: () => void
  frame: number
  frameCount: number | null
  marks: number[] // tick positions, in seconds
  disabled: boolean
}

function formatTime(t: number): string {
  if (!Number.isFinite(t)) return '00:00.00'
  const m = Math.floor(t / 60)
  const s = (t % 60).toFixed(2).padStart(5, '0')
  return `${String(m).padStart(2, '0')}:${s}`
}

export default function Transport(props: TransportProps): JSX.Element {
  const { playing, onTogglePlay, currentTime, duration, onSeek, loop, onToggleLoop, frame, frameCount, marks, disabled } = props

  return (
    <div style={{ padding: '10px 20px 16px', display: 'flex', flexDirection: 'column', gap: 8, opacity: disabled ? 0.5 : 1 }}>
      <div style={{ position: 'relative', height: 20, display: 'flex', alignItems: 'center' }}>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.001}
          value={currentTime}
          disabled={disabled}
          onChange={(e) => onSeek(Number(e.target.value))}
          style={{ width: '100%' }}
        />
        {marks.map((t, i) => (
          <div
            key={i}
            title={formatTime(t)}
            style={{
              position: 'absolute',
              left: duration ? `${(t / duration) * 100}%` : 0,
              top: '50%',
              width: 2,
              height: 10,
              transform: 'translate(-1px,-50%)',
              background: 'var(--mark-pink)',
              pointerEvents: 'none'
            }}
          />
        ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <button
          className="btn btn-primary"
          disabled={disabled}
          onClick={onTogglePlay}
          style={{ height: 44, padding: '0 22px', justifyContent: 'center', fontSize: 15 }}
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {playing ? '❚❚' : '▶'} {playing ? 'Pause' : 'Play'}
        </button>
        <button
          className="btn"
          disabled={disabled}
          onClick={onToggleLoop}
          title="Repeat (R)"
          style={{ position: 'relative' }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3" />
          </svg>
          Repeat
          {loop ? <span style={{ position: 'absolute', top: 4, right: 4, width: 6, height: 6, borderRadius: '50%', background: 'var(--accent-light)' }} /> : null}
        </button>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
          {formatTime(currentTime)} / {formatTime(duration)}
          {frameCount ? (
            <span style={{ marginLeft: 10 }}>
              Frame {frame} / {frameCount}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  )
}
