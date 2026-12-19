import { useAppStore, type Tab } from '../state/store'
import { onTablistKeyDown } from '../lib/tablistKeys'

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

const TAB_IDS = TABS.map((t) => t.id)
export const MAIN_TABPANEL_ID = 'main-tabpanel'
export const mainTabId = (id: Tab): string => `main-tab-${id}`

export default function TabBar(): JSX.Element {
  const tab = useAppStore((s) => s.tab)
  const setTab = useAppStore((s) => s.setTab)

  // ARIA note: tablist semantics (role="tab" + aria-selected, roving
  // tabIndex, arrow keys via onTablistKeyDown) fit because setTab always
  // leaves exactly one tab selected. SideRail looks similar but deliberately
  // uses nav + aria-current/aria-expanded instead, since its togglePanel can
  // deselect every item -- don't "unify" the two.
  return (
    <div
      role="tablist"
      aria-label="Main sections"
      onKeyDown={(e) =>
        // Manual activation: switching main tabs unmounts the Player (and any
        // unsaved drawings), so arrows only move focus; Enter/Space selects.
        onTablistKeyDown(e, { ids: TAB_IDS, current: tab, tabElementId: mainTabId, activation: 'manual', select: setTab })
      }
      style={{ display: 'flex', alignSelf: 'stretch', gap: 2 }}>
      {TABS.map((t) => {
        const active = t.id === tab
        return (
          <button type="button"
            key={t.id}
            role="tab"
            id={mainTabId(t.id)}
            aria-selected={active}
            aria-controls={MAIN_TABPANEL_ID}
            tabIndex={active ? 0 : -1}
            onClick={(e) => {
              setTab(t.id)
              // A mouse click shouldn't leave focus parked on the tab, where
              // arrow keys would move between tabs instead of stepping frames.
              if (e.detail > 0) e.currentTarget.blur()
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '0 14px',
              height: '100%',
              background: 'transparent',
              border: 'none',
              borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
              color: active ? 'var(--text)' : 'var(--text-muted)',
              fontSize: 15,
              fontWeight: 600
            }}
          >
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 26,
                height: 26,
                borderRadius: 6,
                background: active ? 'var(--accent)' : 'transparent',
                color: active ? '#fff' : 'inherit'
              }}
            >
              {t.icon}
            </span>
            {t.label}
          </button>
        )
      })}
    </div>
  )
}
