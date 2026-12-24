import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../state/store'
import { useModalDialog } from '../lib/useModalDialog'
import type { Mark, PatientTreeNode, PlaylistSummary, Recording, VideoNote } from '@shared/types'
import { activateOnKey } from '../lib/activateOnKey'
import { maskForDisplay, usePatientMask } from '../lib/usePatientMask'
import { matchTitles, searchTitles } from '../lib/searchTitles'
import { useExtraRecordings } from '../lib/useExtraRecordings'

// The Ctrl+K "search everything" modal -- distinct from the in-player file
// search in SidePanel/Search.tsx. Its index is the state the renderer already
// has (patients/playlists/marks), plus every video note, read once when it
// opens (F89: the store only holds the open recording's notes).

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
  const missingVersion = useAppStore((s) => s.missingVersion)
  const recentRecordingIds = useAppStore((s) => s.recentRecordingIds)
  const setTab = useAppStore((s) => s.setTab)
  const selectRecording = useAppStore((s) => s.selectRecording)
  const selectPlaylist = useAppStore((s) => s.selectPlaylist)

  const [query, setLocalQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()
  // Every recording's notes (F89); the open recording's until they arrive, or if they can't be read.
  const [allNotes, setAllNotes] = useState<VideoNote[] | null>(null)

  useEffect(() => {
    if (open) {
      setLocalQuery('')
      setActiveIndex(0)
      setTimeout(() => inputRef.current?.focus(), 0)
      setAllNotes(null)
    }
  }, [open])
  // Again when missing files changed what is hidden.
  useEffect(() => {
    if (open) {
      let cancelled = false
      window.api.videoNotes
        .listAll()
        .then((notes) => {
          if (!cancelled) setAllNotes(notes)
        })
        .catch(() => undefined)
      return () => {
        cancelled = true
      }
    }
  }, [open, missingVersion])
  const notes = allNotes ?? videoNotes

  const allRecordings = useMemo(() => flattenRecordings(patients), [patients])
  // Notes and bookmarks can be on recordings only in a linked folder.
  const markedIds = useMemo(() => (open ? [...notes.map((n) => n.recordingId), ...marks.filter((m) => m.kind === 'file').map((m) => Number(m.refId))] : []), [open, notes, marks])
  const extraRecordings = useExtraRecordings(markedIds)
  const recordingsById = useMemo(() => {
    const map = new Map<number, { fileName: string; patientName: string | null }>()
    for (const [id, r] of extraRecordings) map.set(id, { fileName: r.fileName, patientName: null })
    for (const r of allRecordings) map.set(r.recording.id, { fileName: r.recording.fileName, patientName: r.patientName })
    return map
  }, [allRecordings, extraRecordings])
  /** Each bookmark with what it marks: the patient's name, or the file and its patient. */
  const bookmarks = useMemo(
    () =>
      marks.map((m) => {
        if (m.kind === 'patient') return { ...m, about: [patients.find((p) => p.id === m.refId)?.name ?? '', m.refId].filter(Boolean) }
        const file = recordingsById.get(Number(m.refId))
        return { ...m, about: file ? [file.fileName, file.patientName ?? ''].filter(Boolean) : [] }
      }),
    [marks, patients, recordingsById]
  )
  // `patients` is already masked in the store; the other texts are masked here (CR-1).
  const mask = usePatientMask()
  // Apart: a name looked up for a bookmark must not mask every file name again.
  const shownFiles = useMemo(() => searchTitles({ files: open ? allRecordings : [], playlists: open ? playlists : [], notes: [], bookmarks: [] }, mask), [open, allRecordings, playlists, mask])
  const shownMarks = useMemo(() => searchTitles({ files: [], playlists: [], notes: open ? notes : [], bookmarks: open ? bookmarks : [] }, mask), [open, notes, bookmarks, mask])
  const shown = useMemo(() => ({ files: shownFiles.files, playlists: shownFiles.playlists, notes: shownMarks.notes, bookmarks: shownMarks.bookmarks }), [shownFiles, shownMarks])

  function goToPatient(patientId: string): void {
    if (useAppStore.getState().goToPatient(patientId)) closeSearch()
  }

  function goToRecording(recording: Recording, patientId: string): void {
    setTab('player')
    selectRecording(recording, patientId)
    closeSearch()
  }

  const gone = (): void => useAppStore.getState().showToast('This is no longer in the library.')

  /** Opens a recording the patient tree may not hold (one only in a linked folder) by its id, then `then`. */
  function openRecordingById(recordingId: number, then?: () => void): void {
    const found = allRecordings.find((r) => r.recording.id === recordingId)
    if (found) {
      setTab('player')
      selectRecording(found.recording, found.patientId, then)
      closeSearch()
      return
    }
    window.api.library
      .getRecording(recordingId)
      .then((recording) => {
        if (!recording) return gone()
        setTab('player')
        selectRecording(recording, null, then)
        closeSearch()
      })
      .catch(gone)
  }

  function goToNote(note: VideoNote): void {
    const seek = (): void => useAppStore.getState().requestSeekToFrame(note.frame, note.recordingId)
    if (useAppStore.getState().selectedRecording?.id === note.recordingId) {
      setTab('player')
      seek()
      closeSearch()
      return
    }
    openRecordingById(note.recordingId, seek)
  }

  function goToMark(mark: Mark): void {
    if (mark.kind === 'patient') {
      // F89: a bookmark whose target is gone says so instead of doing nothing.
      goToPatient(mark.refId)
      return
    }
    openRecordingById(Number(mark.refId))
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
          action: () => goToPatient(p.id)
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
          subtitle: (() => {
            const file = recordingsById.get(n.recordingId)?.fileName
            return file ? `${maskForDisplay(file)} — frame ${n.frame}` : `Frame ${n.frame}`
          })(),
          action: () => goToNote(n)
        }))
      },
      {
        label: 'Bookmarks',
        totalMatches: bookmarkMatches.length,
        entries: bookmarkMatches.slice(0, GROUP_CAP).map(({ item: m, title, also }) => ({
          kind: 'bookmark' as const,
          key: `mark-${m.id}`,
          title: title || (m.kind === 'patient' ? 'Patient bookmark' : 'File bookmark'),
          subtitle: [m.kind === 'patient' ? 'Patient bookmark' : 'File bookmark', ...(m.kind === 'patient' ? (also ?? []).slice(0, 1) : (also ?? []))].join(' · '),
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
  }, [query, patients, shown, allRecordings, recordingsById])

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

  // F89: with no query the recent rows are the list -- reachable with the arrow keys like results.
  const recentGroups = useMemo<Group[]>(
    () => [
      {
        label: 'Recently opened',
        totalMatches: recentFiles.length,
        entries: recentFiles.map((f) => ({
          kind: 'file' as const,
          key: `recent-file-${f.recording.id}`,
          title: maskForDisplay(f.recording.fileName),
          subtitle: f.patientName,
          action: () => goToRecording(f.recording, f.patientId)
        }))
      },
      {
        label: 'Recent patients',
        totalMatches: recentPatients.length,
        entries: recentPatients.map((p) => ({
          kind: 'patient' as const,
          key: `recent-patient-${p.id}`,
          title: p.name,
          subtitle: `ID ${p.id}`,
          action: () => goToPatient(p.id)
        }))
      }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recentFiles, recentPatients]
  )
  const sections = query.trim() ? groups : recentGroups
  const flatEntries = useMemo(() => sections.flatMap((g) => g.entries), [sections])
  // F89: a shorter list never leaves the highlight past its end.
  const current = Math.min(activeIndex, Math.max(0, flatEntries.length - 1))
  const optionId = (index: number): string => `${listId}-option-${index}`

  // The arrow keys keep the highlighted row in view (N120); the mouse is over it already.
  const movedByKey = useRef(false)
  useEffect(() => {
    if (movedByKey.current) document.getElementById(`${listId}-option-${current}`)?.scrollIntoView({ block: 'nearest' })
    movedByKey.current = false
  }, [current, listId])
  // Typing highlights the first result: back to the top.
  useEffect(() => {
    // In braces: scrollTo gives a promise in newer Chromium, which React would call as the clean-up and crash.
    document.getElementById(listId)?.scrollTo(0, 0)
  }, [query, listId])
  const pointer = useRef<{ x: number; y: number } | null>(null)

  // Its input focuses itself on open, so don't move focus to the panel.
  const dialog = useModalDialog({ onClose: closeSearch, open, focusPanelOnOpen: false, ariaLabel: 'Search' })

  if (!open) return null

  function onKeyDown(e: React.KeyboardEvent): void {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      movedByKey.current = true
      setActiveIndex(Math.min(current + 1, Math.max(0, flatEntries.length - 1)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      movedByKey.current = true
      setActiveIndex(Math.max(current - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      flatEntries[current]?.action()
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
              role="combobox"
              aria-expanded={flatEntries.length > 0}
              aria-controls={listId}
              aria-activedescendant={flatEntries.length > 0 ? optionId(current) : undefined}
              style={{ flex: 1, background: 'transparent', border: 'none', color: 'var(--text)', fontSize: 16, outline: 'none' }}
            />
          </div>
        </div>

        <div id={listId} role="listbox" aria-label="Results" style={{ flex: 1, overflow: 'auto', padding: '10px 14px 16px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {sections.map((group) =>
            group.entries.length === 0 && query.trim() ? null : (
              <div key={group.label} role="group" aria-label={group.label}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 6 }}>
                  {group.label}
                </div>
                {group.entries.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '4px 10px' }}>
                    {group.label === 'Recently opened' ? 'Nothing opened yet.' : 'No recent patients.'}
                  </div>
                ) : null}
                {group.entries.map((entry) => {
                  // Its own value per row: a handler reading `flatIndex` would see the last row's (CR-16).
                  const index = ++flatIndex
                  const active = index === current
                  return (
                    <div
                      key={entry.key}
                      id={optionId(index)}
                      role="option"
                      aria-selected={active}
                      tabIndex={-1}
                      onClick={entry.action}
                      onKeyDown={(e) => activateOnKey(e, entry.action)}
                      onMouseMove={(e) => {
                        // Not when the list scrolled under a still pointer: the highlight belongs to the arrow keys then.
                        const last = pointer.current
                        pointer.current = { x: e.clientX, y: e.clientY }
                        if (last && (last.x !== e.clientX || last.y !== e.clientY)) setActiveIndex(index)
                      }}
                      style={rowStyle(active)}
                    >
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
          )}
          {query.trim() && flatEntries.length === 0 ? (
            <div style={{ fontSize: 14, color: 'var(--text-muted)', padding: '20px 10px', textAlign: 'center' }}>No matches for &ldquo;{query}&rdquo;.</div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
