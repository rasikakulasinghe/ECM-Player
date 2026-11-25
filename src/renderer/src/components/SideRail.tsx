import { useAppStore, type SideTab } from '../state/store'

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

  const badgeFor = (id: SideTab): number | null => {
    if (id === 'bookmarks') return marksCount || null
    if (id === 'notes') return notesCount || null
    if (id === 'lists') return playlistsCount || null
    return null
  }

  return (
    <div
      role="tablist"
      aria-orientation="vertical"
      aria-label="Side panel"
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
      {ITEMS.map((item) => {
        const active = panelOpen && sideTab === item.id
        const badge = badgeFor(item.id)
        return (
          <div
            key={item.id}
            role="tab"
            aria-selected={active}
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
    </div>
  )
}
