import { useEffect, useState, type CSSProperties } from 'react'
import { useAppStore } from '../state/store'
import TabBar from './TabBar'
import { projectorToggle } from '../lib/projectorMirror'

const noDrag = { WebkitAppRegion: 'no-drag' } as CSSProperties

export default function TitleBar(): JSX.Element {
  const openSettings = useAppStore((s) => s.openSettings)
  const openSearch = useAppStore((s) => s.openSearch)
  const openImport = useAppStore((s) => s.openImport)
  const openExport = useAppStore((s) => s.openExport)
  const activePlaylistId = useAppStore((s) => s.activePlaylistId)
  const projectorOpen = useAppStore((s) => s.projectorOpen)
  const hasRecording = useAppStore((s) => !!s.selectedRecording)
  const toggleProjector = useAppStore((s) => s.toggleProjector)
  const projectorBlank = useAppStore((s) => s.projectorBlank)
  const toggleProjectorBlank = useAppStore((s) => s.toggleProjectorBlank)
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    // F99: a change event that comes first wins over the initial answer, which may be stale by then.
    let changed = false
    const unsubscribe = window.api.windowControls.onMaximizedChange((value) => {
      changed = true
      setMaximized(value)
    })
    window.api.windowControls
      .isMaximized()
      .then((value) => {
        if (!changed) setMaximized(value)
      })
      .catch(() => undefined)
    return unsubscribe
  }, [])

  return (
    <div style={{ flex: 'none', display: 'flex', flexDirection: 'column' }}>
      {/* Row 1: the title strip (logo, name, tagline, window buttons). It is the window's drag region. */}
      <div
        style={{
          height: 'var(--titlebar-height)',
          background: 'var(--bg-titlebar)',
          display: 'flex',
          alignItems: 'center',
          paddingLeft: 12,
          gap: 8,
          fontSize: 12.5,
          color: 'var(--text-muted)',
          flex: 'none',
          // @ts-expect-error -- Electron-specific CSS property for draggable titlebars.
          WebkitAppRegion: 'drag'
        }}
      >
        <span style={{ display: 'flex', borderRadius: 4, boxShadow: '0 0 0 1px rgba(255,255,255,.16)', flex: 'none' }}>
          <svg width="16" height="16" viewBox="0 0 100 100" aria-hidden="true" style={{ flex: 'none', display: 'block' }}>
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
        <span style={{ flex: 'none', whiteSpace: 'nowrap', fontSize: 13.5 }}>
          <span style={{ fontWeight: 700, color: '#fff' }}>ECM</span> <span style={{ color: '#3CC8F2' }}>Player</span>
        </span>
        <span style={{ flex: 'none', whiteSpace: 'nowrap', color: 'var(--text-faint)' }}>&middot; Every loop, every frame, every detail.</span>
        <div style={{ flex: 1 }} />
        <div style={{ display: 'flex', height: '100%', ...noDrag }}>
          <button type="button" onClick={() => window.api.windowControls.minimize()} aria-label="Minimize" title="Minimize" style={windowBtnStyle}>
            &ndash;
          </button>
          <button type="button" onClick={() => window.api.windowControls.maximize()} aria-label={maximized ? 'Restore' : 'Maximize'} title={maximized ? 'Restore' : 'Maximize'} style={windowBtnStyle}>
            {maximized ? '\u2750' : '\u25a1'}
          </button>
          <button
            type="button"
            onClick={() => window.api.windowControls.close()}
            aria-label="Close"
            title="Close"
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

      {/* Row 2: the navigation row (tabs, search, Import / Export, settings). */}
      <div
        style={{
          height: 'var(--navbar-height)',
          background: 'var(--bg-titlebar)',
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          padding: '0 12px',
          gap: 14,
          fontSize: 13,
          color: 'var(--text-muted)',
          flex: 'none',
          ...noDrag
        }}
      >
        <div style={{ display: 'flex', alignSelf: 'stretch', ...noDrag }}>
          <TabBar />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, ...noDrag }}>
          <button type="button"
            data-tour="search"
            onClick={openSearch}
            title="Search patients, files, notes, bookmarks and playlists (Ctrl+K)"
            aria-label="Search everything (Ctrl+K)"
            style={{
              height: 32,
              width: 260,
              padding: '0 10px 0 12px',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--bg-input)',
              color: 'var(--text-faint)',
              fontSize: 13.5
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" style={{ flex: 'none' }}>
              <path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M16 16l5 5" />
            </svg>
            <span style={{ flex: 1, textAlign: 'left', whiteSpace: 'nowrap' }}>Search everything&hellip;</span>
            <span style={{ font: '11px Consolas, monospace', padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border)', color: 'var(--text-muted)' }}>
              Ctrl K
            </span>
          </button>
        </div>
        <div style={{ flex: 1 }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, ...noDrag }}>
          {projectorOpen ? (
            <button
              type="button"
              className="nav-toggle is-blank"
              onClick={toggleProjectorBlank}
              title={projectorBlank ? 'Show the projector screen again (K)' : 'Blank the projector screen (K)'}
              aria-label="Blank projector (K)"
              aria-pressed={projectorBlank}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 5h18v12H3zM8 21h8M12 17v4M3 3l18 18" />
              </svg>
            </button>
          ) : null}
          <button
            type="button"
            className={`nav-toggle${projectorOpen ? ' is-on' : ''}`}
            onClick={toggleProjector}
            disabled={projectorToggle(projectorOpen, hasRecording) === null}
            title={projectorOpen ? 'Close the projector window (U)' : hasRecording ? 'Open the projector window (U)' : 'Projector: open a recording first'}
            aria-label="Projector (U)"
            aria-pressed={projectorOpen}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 5h18v12H3zM8 21h8M12 17v4" />
            </svg>
          </button>
          <div data-tour="import-export" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="btn" onClick={() => openImport()} title="Import an export folder" style={{ height: 32, padding: '0 12px', fontSize: 13.5 }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
              </svg>
              Import&hellip;
            </button>
            <button type="button"
              className="btn"
              onClick={() => openExport(activePlaylistId)}
              title="Export playlists to a folder"
              style={{ height: 32, padding: '0 12px', fontSize: 13.5 }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 15V3M7 8l5-5 5 5M5 21h14" />
              </svg>
              Export&hellip;
            </button>
          </div>
          <div style={{ width: 1, height: 22, background: 'var(--border)' }} />
          <button type="button" className="icon-btn" onClick={() => openSettings()} title="Settings" aria-label="Settings" style={{ background: 'transparent' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinejoin="round">
              <path d="M19.27 10.60 L21.54 10.89 L21.54 13.11 L19.27 13.40 L18.13 16.15 L19.53 17.96 L17.96 19.53 L16.15 18.13 L13.40 19.27 L13.11 21.54 L10.89 21.54 L10.60 19.27 L7.85 18.13 L6.04 19.53 L4.47 17.96 L5.87 16.15 L4.73 13.40 L2.46 13.11 L2.46 10.89 L4.73 10.60 L5.87 7.85 L4.47 6.04 L6.04 4.47 L7.85 5.87 L10.60 4.73 L10.89 2.46 L13.11 2.46 L13.40 4.73 L16.15 5.87 L17.96 4.47 L19.53 6.04 L18.13 7.85Z" />
              <circle cx="12" cy="12" r="3.2" />
            </svg>
          </button>
        </div>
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
