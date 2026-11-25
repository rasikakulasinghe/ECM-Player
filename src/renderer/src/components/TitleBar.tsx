import type { CSSProperties } from 'react'

export default function TitleBar(): JSX.Element {
  return (
    <div
      style={{
        height: 32,
        background: 'var(--bg-titlebar)',
        display: 'flex',
        alignItems: 'center',
        paddingLeft: 14,
        gap: 10,
        fontSize: 13,
        color: 'var(--text-muted)',
        flex: 'none',
        // @ts-expect-error -- Electron-specific CSS property for draggable titlebars.
        WebkitAppRegion: 'drag'
      }}
    >
      <span style={{ display: 'flex', borderRadius: 5, boxShadow: '0 0 0 1px rgba(255,255,255,.16)' }}>
        <svg width="18" height="18" viewBox="0 0 100 100" aria-hidden="true" style={{ flex: 'none', display: 'block' }}>
          <rect width="100" height="100" rx="23" fill="#0C2340" />
          <path
            d="M17 31 V24 A7 7 0 0 1 24 17 H31 M69 17 H76 A7 7 0 0 1 83 24 V31 M83 69 V76 A7 7 0 0 1 76 83 H69 M31 83 H24 A7 7 0 0 1 17 76 V69"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={7.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <g transform="translate(50 52) scale(1.22) translate(-50 -52)">
            <path
              d="M50 70 C30 57.5 27.5 45.5 32.5 39.5 C37.5 33.5 46 34 50 40.5 C54 34 62.5 33.5 67.5 39.5 C72.5 45.5 70 57.5 50 70 Z"
              fill="#3CC8F2"
            />
            <path d="M47 44.5 L47 58.5 L59 51.5 Z" fill="#0C2340" stroke="#0C2340" strokeWidth={1.5} strokeLinejoin="round" />
          </g>
        </svg>
      </span>
      <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        <span style={{ fontWeight: 700, color: '#fff' }}>ECM</span>{' '}
        <span style={{ color: '#3CC8F2' }}>Player</span>
        <span style={{ color: '#AFC0D6' }}> &nbsp;&middot;&nbsp; Every loop, every frame, every detail.</span>
      </span>
      <div style={{ display: 'flex', height: '100%', WebkitAppRegion: 'no-drag' } as CSSProperties}>
        <button
          onClick={() => window.api.windowControls.minimize()}
          aria-label="Minimize"
          style={windowBtnStyle}
        >
          &ndash;
        </button>
        <button
          onClick={() => window.api.windowControls.maximize()}
          aria-label="Maximize"
          style={windowBtnStyle}
        >
          &#9633;
        </button>
        <button
          onClick={() => window.api.windowControls.close()}
          aria-label="Close"
          style={{ ...windowBtnStyle, color: 'inherit' }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'var(--danger)'
            e.currentTarget.style.color = '#fff'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'transparent'
            e.currentTarget.style.color = 'inherit'
          }}
        >
          &#10005;
        </button>
      </div>
    </div>
  )
}

const windowBtnStyle: CSSProperties = {
  width: 46,
  height: '100%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'transparent',
  border: 'none',
  color: 'var(--text-muted)',
  fontSize: 14
}
