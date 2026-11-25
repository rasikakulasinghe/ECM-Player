import { useAppStore } from '../../state/store'
import Search from './Search'
import Bookmarks from './Bookmarks'
import VideoNotes from './VideoNotes'
import Lists from './Lists'

export default function SidePanel(): JSX.Element | null {
  const panelOpen = useAppStore((s) => s.panelOpen)
  const sideTab = useAppStore((s) => s.sideTab)

  if (!panelOpen) return null

  return (
    <div
      style={{
        width: 300,
        flex: 'none',
        background: 'var(--bg-panel)',
        borderRight: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0
      }}
    >
      {sideTab === 'search' ? <Search /> : null}
      {sideTab === 'bookmarks' ? <Bookmarks /> : null}
      {sideTab === 'notes' ? <VideoNotes /> : null}
      {sideTab === 'lists' ? <Lists /> : null}
    </div>
  )
}
