import { useAppStore, type Tab } from '../state/store'

const TABS: { id: Tab; label: string; icon: JSX.Element }[] = [
  {
    id: 'player',
    label: 'Video Player',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 5h18v12H3zM10 8.5v5l4.5-2.5zM8 21h8M12 17v4" />
      </svg>
    )
  },
  {
    id: 'playlists',
    label: 'Playlists Manager',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 6h12M4 12h12M4 18h7M15 15v6l5-3z" />
      </svg>
    )
  },
  {
    id: 'converter',
    label: 'Converter',
    icon: (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5" />
      </svg>
    )
  }
]

export default function TabBar(): JSX.Element {
  const tab = useAppStore((s) => s.tab)
  const setTab = useAppStore((s) => s.setTab)

  // ARIA note: tablist semantics (role="tab" + aria-selected) fit because
  // setTab always leaves exactly one tab selected (arrow-key/roving-tabindex
  // support is still missing -- see deferred-work.md). SideRail looks similar but
  // deliberately uses nav + aria-current/aria-expanded instead, since its
  // togglePanel can deselect every item -- don't "unify" the two.
  return (
    <div role="tablist" aria-label="Main sections" style={{ display: 'flex', alignSelf: 'stretch', gap: 2 }}>
      {TABS.map((t) => {
        const active = t.id === tab
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={active}
            onClick={() => setTab(t.id)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '0 14px',
              height: '100%',
              background: active ? 'var(--bg-app)' : 'transparent',
              border: 'none',
              borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
              color: active ? 'var(--text)' : 'var(--text-muted)',
              fontSize: 15,
              fontWeight: 600
            }}
          >
            <span style={{ display: 'flex', color: active ? 'var(--accent-light)' : 'inherit' }}>{t.icon}</span>
            {t.label}
          </button>
        )
      })}
    </div>
  )
}
