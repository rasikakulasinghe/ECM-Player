import { useState } from 'react'
import { useAppStore } from '../state/store'

const SHORTCUTS: [string, string][] = [
  ['Space', 'Play / pause'],
  ['← / →', 'Step one frame'],
  ['Shift + ← / →', 'Seek one second'],
  ['R', 'Toggle repeat'],
  ['P', 'Add the open recording to the playlist selected in the Lists tab'],
  ['Z', 'Toggle zoom (100% / 2x)'],
  ['Ctrl + wheel', 'Zoom in/out centered at the pointer'],
  ['F / double-click', 'Toggle full screen'],
  ['C', 'Save the current frame as a PNG beside the recording (compare mode: from whichever pane is active)'],
  ['L', 'Compare mode: link/unlink both panes’ playback'],
  ['[ / ]', 'Compare mode: switch the active pane'],
  ['Shift + C', 'Compare mode: save both panes as one PNG beside the recording'],
  ['Esc', 'Close this dialog, then (in order) the brightness/contrast popover, full screen, or zoom, then clear search']
]

type Section = 'general' | 'shortcuts' | 'about'

export default function SettingsModal(): JSX.Element | null {
  const settingsOpen = useAppStore((s) => s.settingsOpen)
  const closeSettings = useAppStore((s) => s.closeSettings)
  const settings = useAppStore((s) => s.settings)
  const chooseRootFolder = useAppStore((s) => s.chooseRootFolder)
  const rescan = useAppStore((s) => s.rescan)
  const scanning = useAppStore((s) => s.scanning)
  const [section, setSection] = useState<Section>('general')

  if (!settingsOpen) return null

  return (
    <div
      onClick={closeSettings}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 40 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ width: 560, maxHeight: '80%', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ flex: 1, fontSize: 17, fontWeight: 600 }}>Settings</div>
          <button className="icon-btn" onClick={closeSettings} aria-label="Close">
            &#10005;
          </button>
        </div>
        <div style={{ display: 'flex', borderBottom: '1px solid var(--border)' }}>
          {(['general', 'shortcuts', 'about'] as Section[]).map((s) => (
            <button
              key={s}
              onClick={() => setSection(s)}
              style={{
                padding: '10px 16px',
                border: 'none',
                background: 'transparent',
                color: section === s ? 'var(--accent-light)' : 'var(--text-muted)',
                borderBottom: section === s ? '2px solid var(--accent)' : '2px solid transparent',
                fontSize: 14,
                fontWeight: 600,
                textTransform: 'capitalize'
              }}
            >
              {s}
            </button>
          ))}
        </div>
        <div style={{ padding: 20, overflow: 'auto' }}>
          {section === 'general' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Data folder</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-input)', fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {settings.rootFolder ?? 'No folder selected'}
                </div>
                <button className="btn" onClick={() => void chooseRootFolder()}>
                  Browse&hellip;
                </button>
              </div>
              <button className="btn" disabled={!settings.rootFolder || scanning} onClick={() => void rescan()}>
                {scanning ? 'Scanning…' : 'Rescan library'}
              </button>
            </div>
          ) : null}

          {section === 'shortcuts' ? (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
              <tbody>
                {SHORTCUTS.map(([key, desc]) => (
                  <tr key={key}>
                    <td style={{ padding: '8px 0', width: 160 }}>
                      <span style={{ fontFamily: 'Consolas, monospace', padding: '2px 8px', borderRadius: 4, border: '1px solid var(--border)' }}>{key}</span>
                    </td>
                    <td style={{ padding: '8px 0', color: 'var(--text-muted)' }}>{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}

          {section === 'about' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14 }}>
              <div style={{ fontSize: 18, fontWeight: 700 }}>ECM Player</div>
              <div style={{ color: 'var(--text-muted)' }}>Every loop, every frame, every detail.</div>
              <div style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                Not for primary diagnosis — a review and teaching tool, not a clinical diagnostic device.
              </div>
              <div>
                Developed by{' '}
                <a href="mailto:rasikakulasinghe@gmail.com" target="_blank" rel="noreferrer">
                  rasikakulasinghe@gmail.com
                </a>
                {' · '}
                <a href="https://www.rasikakulasinghe.com" target="_blank" rel="noreferrer">
                  www.rasikakulasinghe.com
                </a>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
