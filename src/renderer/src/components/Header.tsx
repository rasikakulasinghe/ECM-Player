import TabBar from './TabBar'
import { useAppStore } from '../state/store'

export default function Header(): JSX.Element {
  const query = useAppStore((s) => s.query)
  const setQuery = useAppStore((s) => s.setQuery)
  const openSettings = useAppStore((s) => s.openSettings)

  return (
    <div
      style={{
        height: 60,
        background: 'var(--bg-header)',
        borderBottom: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        padding: '0 16px',
        gap: 10,
        flex: 'none'
      }}
    >
      <TabBar />
      <div style={{ width: 1, height: 28, background: 'var(--border)', margin: '0 6px' }} />
      <div
        style={{
          height: 40,
          width: 300,
          padding: '0 10px 0 12px',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          borderRadius: 8,
          border: '1px solid var(--border)',
          background: 'var(--bg-input)'
        }}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="var(--text-faint)" strokeWidth={2} strokeLinecap="round" style={{ flex: 'none' }}>
          <path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M16 16l5 5" />
        </svg>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search patients…"
          aria-label="Search patients"
          style={{ flex: 1, background: 'transparent', border: 'none', color: 'var(--text)', fontSize: 14.5, outline: 'none' }}
        />
      </div>
      <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
        <button className="btn" disabled title="Coming in a later phase">
          Import&hellip;
        </button>
        <button className="btn" disabled title="Coming in a later phase">
          Export&hellip;
        </button>
        <div style={{ width: 1, height: 26, background: 'var(--border)', margin: '0 2px' }} />
        <button className="icon-btn" onClick={openSettings} title="Settings" aria-label="Settings">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinejoin="round">
            <path d="M19.27 10.60 L21.54 10.89 L21.54 13.11 L19.27 13.40 L18.13 16.15 L19.53 17.96 L17.96 19.53 L16.15 18.13 L13.40 19.27 L13.11 21.54 L10.89 21.54 L10.60 19.27 L7.85 18.13 L6.04 19.53 L4.47 17.96 L5.87 16.15 L4.73 13.40 L2.46 13.11 L2.46 10.89 L4.73 10.60 L5.87 7.85 L4.47 6.04 L6.04 4.47 L7.85 5.87 L10.60 4.73 L10.89 2.46 L13.11 2.46 L13.40 4.73 L16.15 5.87 L17.96 4.47 L19.53 6.04 L18.13 7.85Z" />
            <circle cx="12" cy="12" r="3.2" />
          </svg>
        </button>
      </div>
    </div>
  )
}
