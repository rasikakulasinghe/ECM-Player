import { useAppStore, type SideTab } from '../state/store'
import { SIDE_PANEL_CONTENT_ID, sideRailItemId } from './SidePanel'
import { SETTINGS_MODAL_ID } from './SettingsModal'

const ITEMS: { id: SideTab; label: string; d: string }[] = [
  { id: 'search', label: 'Search', d: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M16 16l5 5' },
  { id: 'bookmarks', label: 'Bookmarks', d: 'M6 3h12v18l-6-4.5L6 21z' },
  { id: 'notes', label: 'Video notes', d: 'M4 5h16v12H4zM8 21h8M12 17v4' },
  { id: 'lists', label: 'Lists', d: 'M4 6h12M4 12h12M4 18h7M15 15v6l5-3z' }
]

export default function SideRail(): JSX.Element {
  const sideTab = useAppStore((s) => s.sideTab)
  const panelOpen = useAppStore((s) => s.panelOpen)
  const togglePanel = useAppStore((s) => s.togglePanel)
  const marksCount = useAppStore((s) => s.marks.length)
  const notesCount = useAppStore((s) => s.videoNotes.length)
  const playlistsCount = useAppStore((s) => s.playlists.length)
  const openSettings = useAppStore((s) => s.openSettings)
  const settingsOpen = useAppStore((s) => s.settingsOpen)

  const badgeFor = (id: SideTab): number | null => {
    if (id === 'bookmarks') return marksCount || null
    if (id === 'notes') return notesCount || null
    if (id === 'lists') return playlistsCount || null
    return null
  }

  return (
    <div
      style={{
        width: 84,
        flex: 'none',
        background: 'var(--bg-rail)',
        borderRight: '1px solid var(--border)',
        padding: '8px 0',
        display: 'flex',
        flexDirection: 'column',
        gap: 2
      }}
    >
      <nav aria-label="Side panel" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {ITEMS.map((item) => {
          const active = panelOpen && sideTab === item.id
          const badge = badgeFor(item.id)
          return (
            <div
              key={item.id}
              id={sideRailItemId(item.id)}
              role="button"
              aria-current={active ? 'page' : undefined}
              aria-expanded={active}
              aria-controls={active ? SIDE_PANEL_CONTENT_ID : undefined}
              tabIndex={0}
              onClick={() => togglePanel(item.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') togglePanel(item.id)
              }}
              title={item.label}
              style={{
                padding: '10px 4px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                color: active ? 'var(--accent-light)' : 'var(--text-muted)',
                background: active ? 'rgba(47,163,191,.12)' : 'transparent'
              }}
            >
              <span style={{ position: 'relative' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <path d={item.d} />
                </svg>
                {badge ? (
                  <span
                    style={{
                      position: 'absolute',
                      top: -6,
                      right: -10,
                      background: 'var(--accent)',
                      color: '#fff',
                      fontSize: 10,
                      fontWeight: 700,
                      borderRadius: 999,
                      padding: '0 4px',
                      lineHeight: '14px'
                    }}
                  >
                    {badge}
                  </span>
                ) : null}
              </span>
              <div style={{ fontSize: 12, fontWeight: active ? 700 : 500, textAlign: 'center', lineHeight: 1.15 }}>
                {item.label}
              </div>
            </div>
          )
        })}
      </nav>
      <div style={{ flex: 1 }} />
      <div
        role="button"
        aria-haspopup="dialog"
        aria-expanded={settingsOpen}
        aria-controls={settingsOpen ? SETTINGS_MODAL_ID : undefined}
        tabIndex={0}
        onClick={() => openSettings()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') openSettings()
        }}
        title="Setup"
        style={{
          padding: '10px 4px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 6,
          cursor: 'pointer',
          color: 'var(--text-muted)'
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M19.27 10.60 L21.54 10.89 L21.54 13.11 L19.27 13.40 L18.13 16.15 L19.53 17.96 L17.96 19.53 L16.15 18.13 L13.40 19.27 L13.11 21.54 L10.89 21.54 L10.60 19.27 L7.85 18.13 L6.04 19.53 L4.47 17.96 L5.87 16.15 L4.73 13.40 L2.46 13.11 L2.46 10.89 L4.73 10.60 L5.87 7.85 L4.47 6.04 L6.04 4.47 L7.85 5.87 L10.60 4.73 L10.89 2.46 L13.11 2.46 L13.40 4.73 L16.15 5.87 L17.96 4.47 L19.53 6.04 L18.13 7.85Z" />
          <circle cx="12" cy="12" r="3.2" />
        </svg>
        <div style={{ fontSize: 12, fontWeight: 500, textAlign: 'center', lineHeight: 1.15 }}>Setup</div>
      </div>
    </div>
  )
}
