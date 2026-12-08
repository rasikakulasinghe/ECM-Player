import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../state/store'
import { useModalDialog } from '../lib/useModalDialog'
import type { Mark, PatientTreeNode, PlaylistSummary, Recording, VideoNote } from '@shared/types'
import Masked from './Masked'
import { maskForDisplay, usePatientMask } from '../lib/usePatientMask'
import { matchTitles, searchTitles } from '../lib/searchTitles'

// The Ctrl+K "search everything" modal -- distinct from the in-player file
// search in SidePanel/Search.tsx. Per the spec, its index is built entirely
// from state the renderer already has loaded (patients/playlists/marks/
// videoNotes) rather than a new DB query path. One real consequence: the
// `videoNotes` store slice only ever holds notes for the currently-open
// recording (lazy-loaded per recording), so the "Video notes" group here can
// only ever surface matches on whichever recording is open right now, not a
// true library-wide note search.

const GROUP_CAP = 5

type Entry =
  | { kind: 'patient'; key: string; title: string; subtitle: string; action: () => void }
  | { kind: 'file'; key: string; title: string; subtitle: string; action: () => void }
  | { kind: 'note'; key: string; title: string; subtitle: string; action: () => void }
  | { kind: 'bookmark'; key: string; title: string; subtitle: string; action: () => void }
  | { kind: 'playlist'; key: string; title: string; subtitle: string; action: () => void }

interface Group {
  label: string
  entries: Entry[]
  totalMatches: number
}

function flattenRecordings(patients: PatientTreeNode[]): { recording: Recording; patientId: string; patientName: string }[] {
  const out: { recording: Recording; patientId: string; patientName: string }[] = []
  for (const p of patients) {
    for (const a of p.assessments) {
      for (const r of a.recordings) out.push({ recording: r, patientId: p.id, patientName: p.name })
    }
  }
  return out
}

export default function SearchEverything(): JSX.Element | null {
  const open = useAppStore((s) => s.searchOpen)
  const closeSearch = useAppStore((s) => s.closeSearch)
  const patients = useAppStore((s) => s.patients)
  const playlists = useAppStore((s) => s.playlists)
  const marks = useAppStore((s) => s.marks)
  const videoNotes = useAppStore((s) => s.videoNotes)
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const recentRecordingIds = useAppStore((s) => s.recentRecordingIds)
  const setTab = useAppStore((s) => s.setTab)
  const setQuery = useAppStore((s) => s.setQuery)
  const selectRecording = useAppStore((s) => s.selectRecording)
  const selectPlaylist = useAppStore((s) => s.selectPlaylist)

  const [query, setLocalQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (open) {
      setLocalQuery('')
      setActiveIndex(0)
      setTimeout(() => inputRef.current?.focus(), 0)
    }
  }, [open])

  const allRecordings = useMemo(() => flattenRecordings(patients), [patients])
  // `patients` is already masked in the store; the other texts are masked here (CR-1).
  const mask = usePatientMask()
  const shown = useMemo(
    () => searchTitles(open ? { files: allRecordings, playlists, notes: videoNotes, bookmarks: marks } : { files: [], playlists: [], notes: [], bookmarks: [] }, mask),
    [open, allRecordings, playlists, videoNotes, marks, mask]
  )

  function goToPatient(patientName: string): void {
    setTab('player')
    // Force the search side panel open on its 'search' tab -- `togglePanel`
    // would instead CLOSE it if it was already open on that tab.
    useAppStore.setState({ panelOpen: true, sideTab: 'search' })
    setQuery(patientName)
    closeSearch()
  }

  function goToRecording(recording: Recording, patientId: string): void {
    setTab('player')
    selectRecording(recording, patientId)
    closeSearch()
  }

  function goToNote(note: VideoNote): void {
    setTab('player')
    useAppStore.getState().requestSeekToFrame(note.frame, note.recordingId)
    closeSearch()
  }

  function goToMark(mark: Mark): void {
    if (mark.kind === 'patient') {
      const patient = patients.find((p) => p.id === mark.refId)
      if (patient) goToPatient(patient.name)
      return
    }
    const recId = Number(mark.refId)
    const found = allRecordings.find((r) => r.recording.id === recId)
    if (found) goToRecording(found.recording, found.patientId)
  }

  function goToPlaylist(playlist: PlaylistSummary): void {
    setTab('playlists')
    void selectPlaylist(playlist.id)
    closeSearch()
  }

  const groups = useMemo<Group[]>(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []

    const patientMatches = patients.filter((p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q))
    const fileMatches = matchTitles(shown.files, q)
    const noteMatches = matchTitles(shown.notes, q)
    const bookmarkMatches = matchTitles(shown.bookmarks, q)
    const playlistMatches = matchTitles(shown.playlists, q)

    return [
      {
        label: 'Patients',
        totalMatches: patientMatches.length,
        entries: patientMatches.slice(0, GROUP_CAP).map((p) => ({
          kind: 'patient' as const,
          key: `patient-${p.id}`,
          title: p.name,
          subtitle: `ID ${p.id}`,
          action: () => goToPatient(p.name)
        }))
      },
      {
        label: 'Files',
        totalMatches: fileMatches.length,
        entries: fileMatches.slice(0, GROUP_CAP).map(({ item: f, title }) => ({
          kind: 'file' as const,
          key: `file-${f.recording.id}`,
          title,
          subtitle: f.patientName,
          action: () => goToRecording(f.recording, f.patientId)
        }))
      },
      {
        label: 'Video notes',
        totalMatches: noteMatches.length,
        entries: noteMatches.slice(0, GROUP_CAP).map(({ item: n, title }) => ({
          kind: 'note' as const,
          key: `note-${n.id}`,
          title,
          subtitle: selectedRecording ? `${maskForDisplay(selectedRecording.fileName)} — frame ${n.frame}` : `Frame ${n.frame}`,
          action: () => goToNote(n)
        }))
      },
      {
        label: 'Bookmarks',
        totalMatches: bookmarkMatches.length,
        entries: bookmarkMatches.slice(0, GROUP_CAP).map(({ item: m, title }) => ({
          kind: 'bookmark' as const,
          key: `mark-${m.id}`,
          title: title || (m.kind === 'patient' ? 'Patient bookmark' : 'File bookmark'),
          subtitle: m.kind === 'patient' ? 'Patient bookmark' : 'File bookmark',
          action: () => goToMark(m)
        }))
      },
      {
        label: 'Playlists',
        totalMatches: playlistMatches.length,
        entries: playlistMatches.slice(0, GROUP_CAP).map(({ item: p, title }) => ({
          kind: 'playlist' as const,
          key: `playlist-${p.id}`,
          title,
          subtitle: `${p.itemCount} item${p.itemCount === 1 ? '' : 's'}`,
          action: () => goToPlaylist(p)
        }))
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    ]
  }, [query, patients, shown, selectedRecording])

  const flatEntries = useMemo(() => groups.flatMap((g) => g.entries), [groups])

  const recentFiles = useMemo(
    () =>
      recentRecordingIds
        .map((id) => allRecordings.find((r) => r.recording.id === id))
        .filter((r): r is { recording: Recording; patientId: string; patientName: string } => !!r)
        .slice(0, 6),
    [recentRecordingIds, allRecordings]
  )
  const recentPatients = useMemo(() => {
    const seen = new Set<string>()
    const out: PatientTreeNode[] = []
    for (const r of recentFiles) {
      if (seen.has(r.patientId)) continue
      const patient = patients.find((p) => p.id === r.patientId)
      if (patient) {
        seen.add(r.patientId)
        out.push(patient)
      }
    }
    return out.slice(0, 5)
  }, [recentFiles, patients])

  // Its input focuses itself on open, so don't move focus to the panel.
  const dialog = useModalDialog({ onClose: closeSearch, open, focusPanelOnOpen: false, ariaLabel: 'Search' })

  if (!open) return null

  function onKeyDown(e: React.KeyboardEvent): void {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex((i) => Math.min(i + 1, Math.max(0, flatEntries.length - 1)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      flatEntries[activeIndex]?.action()
    }
  }

  const rowStyle = (active: boolean): React.CSSProperties => ({
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    padding: '8px 10px',
    borderRadius: 8,
    cursor: 'pointer',
    background: active ? 'rgba(47,163,191,.16)' : 'transparent'
  })

  let flatIndex = -1

  return (
    <div
      {...dialog.backdropProps}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', paddingTop: '10vh', zIndex: 60 }}
    >
      <div
        {...dialog.panelProps}
        style={{ outline: 'none', width: 640, maxHeight: '70vh', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 20px 60px rgba(0,0,0,.5)' }}
      >
        <div style={{ padding: 14, borderBottom: '1px solid var(--border)' }}>
          <div style={{ height: 44, padding: '0 12px', display: 'flex', alignItems: 'center', gap: 10, borderRadius: 8, border: '2px solid var(--accent)', background: 'var(--bg-input)' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-faint)" strokeWidth={2} strokeLinecap="round" style={{ flex: 'none' }}>
              <path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M16 16l5 5" />
            </svg>
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                setLocalQuery(e.target.value)
                setActiveIndex(0)
              }}
              onKeyDown={onKeyDown}
              placeholder="Search patients, files, notes, bookmarks and playlists…"
              aria-label="Search everything"
              style={{ flex: 1, background: 'transparent', border: 'none', color: 'var(--text)', fontSize: 16, outline: 'none' }}
            />
          </div>
        </div>

        <div style={{ flex: 1, overflow: 'auto', padding: '10px 14px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!query.trim() ? (
            <>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 6 }}>
                  Recently opened
                </div>
                {recentFiles.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '4px 10px' }}>Nothing opened yet.</div>
                ) : (
                  recentFiles.map((f) => (
                    <div key={f.recording.id} role="button" tabIndex={0} onClick={() => goToRecording(f.recording, f.patientId)} onKeyDown={(e) => activateOnKey(e, () => goToRecording(f.recording, f.patientId))} style={rowStyle(false)}>
                      <div style={{ fontSize: 14, fontWeight: 600 }}><Masked text={f.recording.fileName} /></div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{f.patientName}</div>
                    </div>
                  ))
                )}
              </div>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 6 }}>
                  Recent patients
                </div>
                {recentPatients.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '4px 10px' }}>No recent patients.</div>
                ) : (
                  recentPatients.map((p) => (
                    <div key={p.id} role="button" tabIndex={0} onClick={() => goToPatient(p.name)} onKeyDown={(e) => activateOnKey(e, () => goToPatient(p.name))} style={rowStyle(false)}>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{p.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>ID {p.id}</div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            groups.map((group) =>
              group.entries.length === 0 ? null : (
                <div key={group.label}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 6 }}>
                    {group.label}
                  </div>
                  {group.entries.map((entry) => {
                    // Its own value per row: a handler reading `flatIndex` would see the last row's (CR-16).
                    const index = ++flatIndex
                    const active = index === activeIndex
                    return (
                      <div key={entry.key} role="button" tabIndex={0} onClick={entry.action} onKeyDown={(e) => activateOnKey(e, entry.action)} onMouseEnter={() => setActiveIndex(index)} style={rowStyle(active)}>
                        <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{entry.title}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{entry.subtitle}</div>
                      </div>
                    )
                  })}
                  {group.totalMatches > group.entries.length ? (
                    <div style={{ fontSize: 12, color: 'var(--text-faint)', padding: '4px 10px' }}>+{group.totalMatches - group.entries.length} more</div>
                  ) : null}
                </div>
              )
            )
          )}
          {query.trim() && flatEntries.length === 0 ? (
            <div style={{ fontSize: 14, color: 'var(--text-muted)', padding: '20px 10px', textAlign: 'center' }}>No matches for &ldquo;{query}&rdquo;.</div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/** Enter/Space activate a div[role=button] row, like a native button. */
function activateOnKey(e: React.KeyboardEvent, action: () => void): void {
  if (e.key !== 'Enter' && e.key !== ' ') return
  e.preventDefault()
  action()
}
