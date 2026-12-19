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
      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent-light)' }}>Playing: <Masked text={props.playlistName} /></span>
      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
        {props.position} of {props.total}
      </span>
      {props.dwellLeft !== null ? (
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Next in {Math.ceil(props.dwellLeft)}s</span>
      ) : null}
      <div style={{ flex: 1 }} />
      {/* F99: no previous at the first item; at the last, Next ends Play all (store), and says so. Icons, not emoji. */}
      <button type="button" className="icon-btn" onClick={props.onPrev} disabled={props.position <= 1} title="Previous" aria-label="Previous">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M6 5h2v14H6zM20 5v14L9 12z" />
        </svg>
      </button>
      <button
        type="button"
        className="icon-btn"
        onClick={props.onNext}
        title={props.position >= props.total ? 'Next (the last one: ends Play all)' : 'Next'}
        aria-label={props.position >= props.total ? 'Next, ends Play all' : 'Next'}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M16 5h2v14h-2zM4 5v14l11-7z" />
        </svg>
      </button>
      <button type="button" className="btn" style={{ height: 32 }} onClick={props.onStop}>
        Stop
      </button>
    </div>
  )
}
