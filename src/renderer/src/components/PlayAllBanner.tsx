import Masked from './Masked'

interface Props {
  playlistName: string
  position: number
  total: number
  dwellLeft: number | null
  onPrev: () => void
  onNext: () => void
  onStop: () => void
}


export default function PlayAllBanner(props: Props): JSX.Element {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '8px 16px',
        background: 'var(--accent-bg)',
        borderBottom: '1px solid var(--border)',
        flex: 'none'
      }}
    >
      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent-light)' }}>▶ Playing: <Masked text={props.playlistName} /></span>
      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
        {props.position} of {props.total}
      </span>
      {props.dwellLeft !== null ? (
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Next in {Math.ceil(props.dwellLeft)}s</span>
      ) : null}
      <div style={{ flex: 1 }} />
      <button className="icon-btn" onClick={props.onPrev} title="Previous" aria-label="Previous">
        ⏮
      </button>
      <button className="icon-btn" onClick={props.onNext} title="Next" aria-label="Next">
        ⏭
      </button>
      <button className="btn" style={{ height: 32 }} onClick={props.onStop}>
        Stop
      </button>
    </div>
  )
}
