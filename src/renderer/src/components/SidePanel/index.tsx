import { useAppStore, type SideTab } from '../../state/store'
import Search from './Search'
import Sources from './Sources'
import Bookmarks from './Bookmarks'
import VideoNotes from './VideoNotes'
import Lists from './Lists'

export const SIDE_PANEL_CONTENT_ID = 'side-panel-content'

export const sideRailItemId = (tab: SideTab): string => `side-rail-${tab}`

export default function SidePanel(): JSX.Element | null {
  const panelOpen = useAppStore((s) => s.panelOpen)
  const sideTab = useAppStore((s) => s.sideTab)

  if (!panelOpen) return null

  return (
    <div
      id={SIDE_PANEL_CONTENT_ID}
      role="region"
      aria-labelledby={sideRailItemId(sideTab)}
      tabIndex={-1}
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
      {sideTab === 'sources' ? <Sources /> : null}
      {sideTab === 'bookmarks' ? <Bookmarks /> : null}
      {sideTab === 'notes' ? <VideoNotes /> : null}
      {sideTab === 'lists' ? <Lists /> : null}
    </div>
  )
}
