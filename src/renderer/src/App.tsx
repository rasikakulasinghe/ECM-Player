import { useEffect } from 'react'
import { useAppStore } from './state/store'
import TitleBar from './components/TitleBar'
import SideRail from './components/SideRail'
import SidePanel from './components/SidePanel'
import Stage from './components/Stage'
import FileListPanel from './components/FileListPanel'
import SettingsModal from './components/SettingsModal'
import ComingSoon from './components/ComingSoon'
import Playlists from './components/Playlists'
import ResumeDialog from './components/ResumeDialog'
import { isTypingTarget } from './lib/isTypingTarget'

export default function App(): JSX.Element {
  const tab = useAppStore((s) => s.tab)
  const loadSettings = useAppStore((s) => s.loadSettings)
  const loadPatients = useAppStore((s) => s.loadPatients)
  const loadMarks = useAppStore((s) => s.loadMarks)
  const openSettings = useAppStore((s) => s.openSettings)
  const settings = useAppStore((s) => s.settings)
  const loadPlaylists = useAppStore((s) => s.loadPlaylists)
  const toast = useAppStore((s) => s.toast)
  const checkResumePrompt = useAppStore((s) => s.checkResumePrompt)

  useEffect(() => {
    void (async () => {
      await loadSettings()
      await loadPatients()
      await loadMarks()
      await loadPlaylists()
      if (!useAppStore.getState().settings.rootFolder) openSettings()
      else checkResumePrompt()
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if (e.key === '?' || (e.key === 'h' && (e.metaKey || e.ctrlKey))) {
        openSettings()
        return
      }
      if (e.key === 'Escape') {
        const state = useAppStore.getState()
        if (state.settingsOpen) state.closeSettings()
        else if (state.query) state.setQuery('')
        return
      }
      if (isTypingTarget(e.target)) return
      if ((e.key === 'p' || e.key === 'P') && useAppStore.getState().tab === 'player') {
        e.preventDefault()
        void useAppStore.getState().addCurrentRecordingToActivePlaylist()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openSettings])

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', background: 'var(--bg-app)', color: 'var(--text)' }}>
      <TitleBar />
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {tab === 'player' ? (
          <>
            <SideRail />
            <SidePanel />
            <Stage />
            <FileListPanel />
          </>
        ) : null}
        {tab === 'playlists' ? <Playlists /> : null}
        {tab === 'converter' ? <ComingSoon title="Converter" /> : null}
      </div>
      <div
        style={{
          height: 26,
          flex: 'none',
          borderTop: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          padding: '0 12px',
          fontSize: 12,
          color: 'var(--text-muted)',
          gap: 6
        }}
      >
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: settings.rootFolder ? '#1f9d55' : '#9fb0c0' }} />
        <span>{settings.rootFolder ? 'ecm-player.sqlite connected' : 'No folder selected'}</span>
        <span>&middot; Folder: {settings.rootFolder ?? '—'}</span>
        <span style={{ flex: 1 }} />
        <span>Space play &middot; &larr;/&rarr; frame &middot; F full screen &middot; ? shortcuts</span>
      </div>
      <SettingsModal />
      <ResumeDialog />
      {toast ? (
        <div
          style={{
            position: 'fixed',
            bottom: 40,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'var(--bg-button)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: '10px 16px',
            fontSize: 14,
            boxShadow: '0 8px 24px rgba(0,0,0,.4)',
            zIndex: 50
          }}
        >
          {toast}
        </div>
      ) : null}
    </div>
  )
}
