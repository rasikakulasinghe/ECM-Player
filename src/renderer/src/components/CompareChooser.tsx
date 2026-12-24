import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import { hevcSupported } from '../lib/hevcSupport'
import type { FolderHit, LibraryAddResult, PlaylistSummary, Recording } from '@shared/types'
import { flattenRecordings, refreshAfterMissing, useAppStore } from '../state/store'
import { useModalDialog } from '../lib/useModalDialog'
import { usePatientMask } from '../lib/usePatientMask'
import { toFileUrl } from '../lib/fileUrl'
import { cleanIpcError } from '../lib/ipcError'
import { createLatestRequest } from '../lib/latestRequest'
import { filterFolderHits } from '../lib/compareBorrow'
import CompareFoldersDialog from './CompareFoldersDialog'
import {
  buildCandidates,
  differenceWarnings,
  emptyListText,
  filterCandidates,
  isFileDrag,
  mergePcIds,
  pickAdded,
  suggestedCandidates,
  type CompareCandidate,
  type MediaFilter,
  type StudyFilter
} from '../lib/compareChooser'

type Section = 'suggested' | 'playlists' | 'patients' | 'pc'

const SECTIONS: { key: Section; label: string }[] = [
  { key: 'suggested', label: 'Suggested' },
  { key: 'playlists', label: 'Playlists' },
  { key: 'patients', label: 'Patients' },
  { key: 'pc', label: 'This PC' }
]

/**
 * Guide §7 "Compare side by side" window: pick the recording for the right side.
 * Look in Suggested / Playlists / Patients / This PC, or search everything;
 * Echo/Cath and Images/Videos narrow it; a preview plays the picked file and
 * warns about differences. Double-click, Enter or the button opens compare.
 */
export default function CompareChooser(): JSX.Element | null {
  const chooser = useAppStore((s) => s.compareChooser)
  const close = useAppStore((s) => s.closeCompareChooser)
  const choose = useAppStore((s) => s.chooseCompareRecording)
  const patients = useAppStore((s) => s.patients)
  const main = useAppStore((s) => s.selectedRecording)
  const mainPatientId = useAppStore((s) => s.selectedPatientId)
  const recentIds = useAppStore((s) => s.recentRecordingIds)
  const loadPatients = useAppStore((s) => s.loadPatients)
  const addCompareBorrowed = useAppStore((s) => s.addCompareBorrowed)
  const searchFolderCount = useAppStore((s) => s.settings.compareSearchFolders.length)
  // Re-search when the chosen folders change, not only their count.
  const searchFolderKey = useAppStore((s) => s.settings.compareSearchFolders.join('|'))
  const mask = usePatientMask()
  const thumbVersion = useAppStore((s) => s.thumbVersion)
  const missingVersion = useAppStore((s) => s.missingVersion)
  const open = !!chooser
  const dialog = useModalDialog({ onClose: close, open, focusPanelOnOpen: false })

  const [section, setSection] = useState<Section>('suggested')
  const [query, setQuery] = useState('')
  const [study, setStudy] = useState<StudyFilter>('all')
  const [media, setMedia] = useState<MediaFilter>('all')
  const [picked, setPicked] = useState<Recording | null>(null)
  const [playlists, setPlaylists] = useState<PlaylistSummary[] | null>(null)
  const [playlistId, setPlaylistId] = useState<number | null>(null)
  // The playlist's own Recording objects: a file only in a linked folder is not in the patient tree (E-85).
  const [playlistRecordings, setPlaylistRecordings] = useState<Recording[] | null>(null)
  const [patientId, setPatientId] = useState<string | null>(null)
  const [pcRecordingIds, setPcRecordingIds] = useState<number[]>([])
  // The added files' own records: listed under This PC even if the patient tree couldn't be re-read (F97).
  const [pcRecordings, setPcRecordings] = useState<Map<number, Recording>>(new Map())
  const [pcError, setPcError] = useState<string | null>(null)
  const [noteText, setNoteText] = useState<Map<number, string>>(new Map())
  const [dragOver, setDragOver] = useState(false)
  // dragenter/dragleave fire for every child, so count the depth to keep the highlight steady.
  const dragDepth = useRef(0)
  // One add (Browse or drop) at a time; the ref guards against two drops before a re-render.
  const [pcBusy, setPcBusy] = useState(false)
  const pcBusyRef = useRef(false)
  // Bumped on every open, so an add that finishes after close/reopen doesn't write into the new session.
  const openGeneration = useRef(0)
  const searchRef = useRef<HTMLInputElement>(null)
  // Guide §7 "Choose folders…": the folders dialog, and the search box's hits from those folders.
  const [foldersOpen, setFoldersOpen] = useState(false)
  const [folderHits, setFolderHits] = useState<FolderHit[]>([])
  /** The chosen folders hold more than the search looks through (N24). */
  const [folderSearchCut, setFolderSearchCut] = useState(false)
  const [foldersBusy, setFoldersBusy] = useState(false)
  /** A read of the playlists, or of the chosen one, failed; `listTry` counts Try again. */
  const [listError, setListError] = useState<string | null>(null)
  const [listTry, setListTry] = useState(0)
  const folderSearches = useRef(createLatestRequest())

  // Fresh state each time the window opens.
  useEffect(() => {
    if (!open) return
    openGeneration.current += 1
    setSection('suggested')
    setQuery('')
    setPicked(null)
    setPlaylistId(null)
    setPlaylistRecordings(null)
    setPatientId(null)
    // F97: files from an earlier compare were released when it closed; This PC starts empty.
    setPcRecordingIds([])
    setPcRecordings(new Map())
    setPcError(null)
    setDragOver(false)
    dragDepth.current = 0
    setStudy('all')
    setMedia('all')
    setFoldersOpen(false)
    setFolderHits([])
    setPlaylists(null) // re-read: playlists may have changed since last time
    searchRef.current?.focus()
  }, [open])

  // Notes are searchable too ("words in notes"); read again when what is hidden may have changed.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    window.api.videoNotes
      .listAll()
      .then((notes) => {
        if (cancelled) return
        const m = new Map<number, string>()
        for (const n of notes) m.set(n.recordingId, `${m.get(n.recordingId) ?? ''} ${n.note}`)
        setNoteText(m)
      })
      .catch(() => {
        if (!cancelled) setNoteText(new Map())
      })
    return () => {
      cancelled = true
    }
  }, [open, missingVersion])

  // Missing files changed what is hidden: the playlists' counts are read again (their contents below).
  useEffect(() => setPlaylists(null), [missingVersion])

  useEffect(() => {
    if (!open || section !== 'playlists' || playlists) return
    setListError(null)
    window.api.playlists
      .list()
      .then(setPlaylists)
      .catch((err: unknown) => setListError(cleanIpcError(err) || 'The playlists could not be read.'))
  }, [open, section, playlists, listTry])

  useEffect(() => {
    setPlaylistRecordings(null)
    setListError(null)
    if (playlistId === null) return
    let cancelled = false
    window.api.playlists
      .getTree(playlistId)
      .then((d) => {
        if (!cancelled) setPlaylistRecordings(flattenRecordings(d.items))
      })
      .catch((err: unknown) => {
        if (!cancelled) setListError(cleanIpcError(err) || 'The playlist could not be read.')
      })
    return () => {
      cancelled = true
    }
  }, [playlistId, missingVersion, listTry])

  // Typing also looks in the chosen folders (debounced; a reply to an older query is ignored).
  useEffect(() => {
    const token = folderSearches.current.begin()
    setFolderHits([])
    setFolderSearchCut(false)
    const wanted = open && searchFolderCount > 0 && query.trim().length > 0
    setFoldersBusy(wanted)
    if (!wanted) return
    const timer = window.setTimeout(() => {
      window.api.library
        .searchFolders(query)
        .then(({ hits, truncated }) => {
          if (!folderSearches.current.isLatest(token)) return
          setFolderHits(hits)
          setFolderSearchCut(truncated)
        })
        .catch(() => undefined)
        .finally(() => {
          if (folderSearches.current.isLatest(token)) setFoldersBusy(false)
        })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [open, query, searchFolderCount, searchFolderKey])

  const all = useMemo(() => buildCandidates(patients), [patients])
  const byId = useMemo(() => new Map(all.map((c) => [c.recording.id, c])), [all])

  const sectionList = useMemo<CompareCandidate[] | null>(() => {
    const fromIds = (ids: number[]): CompareCandidate[] =>
      ids
        .map((id) => byId.get(id) ?? (pcRecordings.has(id) ? { recording: pcRecordings.get(id)!, patientId: '', patientName: '', assessmentDate: null, folderName: '' } : undefined))
        .filter((c): c is CompareCandidate => !!c)
    switch (section) {
      case 'suggested':
        return suggestedCandidates(all, main, mainPatientId, recentIds)
      case 'playlists':
        return playlistId === null
          ? null
          : playlistRecordings
            ? playlistRecordings.map((r) => byId.get(r.id) ?? { recording: r, patientId: '', patientName: '', assessmentDate: null, folderName: '' })
            : []
      case 'patients':
        return patientId === null ? null : all.filter((c) => c.patientId === patientId)
      case 'pc':
        return fromIds(pcRecordingIds)
    }
  }, [section, all, byId, main, mainPatientId, recentIds, playlistId, playlistRecordings, patientId, pcRecordingIds, pcRecordings])

  // Typing searches everything; otherwise the chosen "Look in" place.
  const searching = query.trim().length > 0
  const list = useMemo(
    () => (searching ? filterCandidates(all, query, study, media, mask, noteText) : sectionList ? filterCandidates(sectionList, '', study, media, mask) : null),
    [searching, all, query, study, media, noteText, sectionList, mask]
  )
  const visible = list?.filter((c) => c.recording.id !== main?.id) ?? null
  const shownFolderHits = searching ? filterFolderHits(folderHits, query, media, study, mask).filter((h) => h.path.toLowerCase() !== main?.filePath.toLowerCase()) : []
  // A pick the current list no longer shows can't be confirmed (filters/search changed).
  const pickedVisible = !!picked && !!visible?.some((c) => c.recording.id === picked.id)
  useEffect(() => {
    if (!picked) return
    document.getElementById(`compare-opt-${picked.id}`)?.scrollIntoView({ block: 'nearest' })
  }, [picked])

  /**
   * Browse, drop and folder-search hits share this: the files join the library as borrowed (guide §7:
   * asked about when compare closes), list first under This PC, and the first is picked.
   */
  async function addPcFiles(fetch: () => Promise<LibraryAddResult>, extraError: string | null = null): Promise<void> {
    if (pcBusyRef.current) return
    pcBusyRef.current = true
    setPcBusy(true)
    setPcError(null)
    const generation = openGeneration.current
    try {
      const { recordings, skipped, borrowed } = await fetch()
      const added = pickAdded(recordings, useAppStore.getState().selectedRecording?.id ?? null)
      // Even when the window has closed meanwhile, so the store can release what it never showed.
      addCompareBorrowed(borrowed ?? [])
      if (recordings.length > 0) {
        await loadPatients().catch(() => undefined)
        // An added file may be one that was missing: its bookmark, notes and playlist rows show again.
        void refreshAfterMissing()
      }
      if (generation !== openGeneration.current) return
      if (recordings.length > 0) {
        setPcRecordings((prev) => new Map([...prev, ...recordings.map((r) => [r.id, r] as const)]))
        setPcRecordingIds((prev) => mergePcIds(prev, recordings.map((r) => r.id)))
        // The Echo/Cath and Images/Videos buttons must not hide what was just added.
        setStudy('all')
        setMedia('all')
        setPicked(added.pick)
      }
      const errors = [added.note, skipped.length ? `Couldn’t add: ${skipped.map(mask).join(', ')}.` : null, extraError].filter(Boolean)
      if (errors.length) setPcError(errors.join(' '))
    } catch (err) {
      if (generation !== openGeneration.current) return
      setPcError(cleanIpcError(err) || 'Couldn’t open the files.')
    } finally {
      pcBusyRef.current = false
      setPcBusy(false)
    }
  }

  function browsePc(): Promise<void> {
    return addPcFiles(() => window.api.library.importFiles({ borrow: true }))
  }

  // Guide §7: "drag a file from Windows Explorer onto the window". Every drag event stops here,
  // so a drop on the chooser never reaches App's Import drop.
  function onPanelDragEnter(e: DragEvent<HTMLDivElement>): void {
    e.stopPropagation()
    if (!isFileDrag(e.dataTransfer.types)) return
    dragDepth.current += 1
    setDragOver(true)
  }
  function onPanelDragOver(e: DragEvent<HTMLDivElement>): void {
    e.stopPropagation()
    if (!isFileDrag(e.dataTransfer.types)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }
  function onPanelDragLeave(e: DragEvent<HTMLDivElement>): void {
    e.stopPropagation()
    if (!isFileDrag(e.dataTransfer.types)) return
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragOver(false)
  }
  function onPanelDrop(e: DragEvent<HTMLDivElement>): void {
    e.stopPropagation()
    e.preventDefault()
    dragDepth.current = 0
    setDragOver(false)
    if (!isFileDrag(e.dataTransfer.types)) return
    if (pcBusyRef.current) {
      // F97: say why nothing happened.
      setPcError('Still adding the last files. Drop these again when that is done.')
      return
    }
    const all = Array.from(e.dataTransfer.files).map((f) => window.api.getPathForFile(f))
    const paths = all.filter((p) => !!p)
    const pathless = all.length - paths.length
    setSection('pc')
    setQuery('')
    // Virtual shell items (e.g. from a phone or zip view) have no disk path.
    if (paths.length === 0) {
      setPcError('Couldn’t add: these items aren’t files on disk')
      return
    }
    void addPcFiles(() => window.api.library.addPaths(paths, { borrow: true }), pathless ? `${pathless} item(s) aren’t files on disk.` : null)
  }

  // A folder-search hit: borrow it and show it picked under This PC.
  function addFolderHit(hit: FolderHit): void {
    if (pcBusyRef.current) return
    setSection('pc')
    setQuery('')
    void addPcFiles(() => window.api.library.addPaths([hit.path], { borrow: true }))
  }

  if (!chooser) return null

  const pickedRecording = pickedVisible && picked ? (byId.get(picked.id)?.recording ?? picked) : null
  const warnings = pickedRecording
    ? differenceWarnings(main, pickedRecording, { mainPatientId, otherPatientId: byId.get(pickedRecording.id)?.patientId ?? null })
    : []

  function confirm(r: Recording | null): void {
    if (r) choose(r)
  }

  function moveSelection(delta: number): void {
    if (!visible || visible.length === 0) return
    const i = picked ? visible.findIndex((c) => c.recording.id === picked.id) : -1
    const next = visible[Math.max(0, Math.min(visible.length - 1, i + delta))]
    setPicked(next.recording)
  }

  const listProblem = (
    <div role="alert">
      <Muted>{mask(listError ?? '')}</Muted>
      <button type="button" className="btn" style={{ marginLeft: 8 }} onClick={() => setListTry((n) => n + 1)}>
        Try again
      </button>
    </div>
  )

  const segBtn = (active: boolean): CSSProperties => ({
    height: 28,
    padding: '0 10px',
    fontSize: 12.5,
    border: '1px solid var(--border)',
    background: active ? 'var(--accent)' : 'var(--bg-input)',
    color: active ? '#fff' : 'var(--text)',
    cursor: 'pointer'
  })

  return (
    <div
      {...dialog.backdropProps}
      // A drop just outside the window is refused rather than falling through to Import.
      onDragOver={(e) => {
        // Cancel it (with a "no drop" cursor): an uncancelled file drop makes Chromium navigate to the file.
        e.stopPropagation()
        e.preventDefault()
        e.dataTransfer.dropEffect = 'none'
      }}
      onDrop={(e) => {
        e.stopPropagation()
        e.preventDefault()
      }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 55 }}>
      <div
        {...dialog.panelProps}
        onDragEnter={onPanelDragEnter}
        onDragOver={onPanelDragOver}
        onDragLeave={onPanelDragLeave}
        onDrop={onPanelDrop}
        onKeyDown={(e) => {
          dialog.panelProps.onKeyDown?.(e)
          if (e.defaultPrevented) return
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if ((e.target as HTMLElement).tagName === 'SELECT') return
            e.preventDefault()
            moveSelection(e.key === 'ArrowDown' ? 1 : -1)
          } else if (e.key === 'Enter' && pickedRecording && (e.target as HTMLElement).tagName !== 'BUTTON') {
            e.preventDefault()
            confirm(pickedRecording)
          }
        }}
        style={{
          outline: dragOver ? '2px dashed var(--accent)' : 'none',
          outlineOffset: -2,
          width: 900, maxWidth: '94vw', height: 580, maxHeight: '90vh', background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderBottom: '1px solid var(--border)' }}>
          <h2 id={dialog.titleId} style={{ margin: 0, fontSize: 16, fontWeight: 600, whiteSpace: 'nowrap' }}>
            {chooser.target === 'right' ? 'Choose the right side' : 'Compare side by side'}
          </h2>
          <input
            ref={searchRef}
            type="search"
            role="combobox"
            aria-controls="compare-options"
            aria-expanded={!!visible?.length}
            aria-autocomplete="list"
            aria-activedescendant={visible?.some((c) => c.recording.id === picked?.id) ? `compare-opt-${picked!.id}` : undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search names, IDs, dates, notes, folders…"
            aria-label="Search recordings"
            style={{ flex: 1, minWidth: 0, height: 32, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 13, padding: '0 10px' }}
          />
          <div role="group" aria-label="Study type" style={{ display: 'flex' }}>
            {(['all', 'ECHO', 'CATH'] as StudyFilter[]).map((s) => (
              <button key={s} type="button" aria-pressed={study === s} style={segBtn(study === s)} onClick={() => setStudy(s)}>
                {s === 'all' ? 'All' : s === 'ECHO' ? 'Echo' : 'Cath'}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Pictures or videos" style={{ display: 'flex' }}>
            {(['all', 'image', 'video'] as MediaFilter[]).map((m) => (
              <button key={m} type="button" aria-pressed={media === m} style={segBtn(media === m)} onClick={() => setMedia(m)}>
                {m === 'all' ? 'All' : m === 'image' ? 'Images' : 'Videos'}
              </button>
            ))}
          </div>
          <button type="button" className="icon-btn" onClick={close} aria-label="Close">
            &#10005;
          </button>
        </div>

        <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
          <nav aria-label="Look in" style={{ width: 150, flex: 'none', borderRight: '1px solid var(--border)', padding: 8, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', padding: '4px 8px' }}>Look in</div>
            {SECTIONS.map((s) => (
              <button
                key={s.key}
                type="button"
                aria-current={section === s.key && !searching ? 'true' : undefined}
                className="menu-item"
                onClick={() => {
                  setSection(s.key)
                  setQuery('')
                }}
                style={{ textAlign: 'left', fontWeight: section === s.key && !searching ? 700 : 400, background: section === s.key && !searching ? 'var(--bg-hover)' : undefined }}
              >
                {s.label}
              </button>
            ))}
          </nav>

          <div style={{ flex: 1, minWidth: 0, overflow: 'auto', padding: 8 }}>
            {!searching && section === 'playlists' && playlistId === null ? (
              listError ? (
                listProblem
              ) : playlists === null ? (
                <Muted>Loading playlists…</Muted>
              ) : playlists.length === 0 ? (
                <Muted>No playlists yet.</Muted>
              ) : (
                playlists.map((p) => (
                  <RowButton key={p.id} onClick={() => setPlaylistId(p.id)}>
                    {mask(p.name)}
                  </RowButton>
                ))
              )
            ) : !searching && section === 'patients' && patientId === null ? (
              patients.length === 0 ? (
                <Muted>No patients yet.</Muted>
              ) : (
                patients.map((p) => (
                  <RowButton key={p.id} onClick={() => setPatientId(p.id)}>
                    {mask(p.name)} <span style={{ color: 'var(--text-faint)', fontSize: 12 }}>{mask(p.id)}</span>
                  </RowButton>
                ))
              )
            ) : (
              <>
                {!searching && (section === 'playlists' || section === 'patients') ? (
                  <button type="button" className="btn" style={{ height: 28, marginBottom: 6 }} onClick={() => (section === 'playlists' ? setPlaylistId(null) : setPatientId(null))}>
                    &#8592; All {section}
                  </button>
                ) : null}
                {!searching && section === 'pc' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="btn btn-primary" style={{ height: 32 }} disabled={pcBusy} onClick={() => void browsePc()}>
                        Browse this PC…
                      </button>
                      <button type="button" className="btn" style={{ height: 32 }} onClick={() => setFoldersOpen(true)}>
                        Choose folders…
                      </button>
                    </div>
                    <Muted>
                      Pick files or drag them here from Windows Explorer; they stay where they are. When you close compare, you can add them to a patient.
                      {searchFolderCount > 0
                        ? ` The search box also looks in ${searchFolderCount === 1 ? 'one chosen folder' : `${searchFolderCount} chosen folders`}.`
                        : ' Choose folders… lets the search box look in your own folders too.'}
                    </Muted>
                    {pcBusy ? <Muted>Adding files…</Muted> : null}
                    <div role="status" style={{ fontSize: 12.5, color: 'var(--danger-text)' }}>
                      {mask(pcError ?? '')}
                    </div>
                  </div>
                ) : null}
                {!searching && section === 'playlists' && listError ? (
                  listProblem
                ) : visible && visible.length === 0 && shownFolderHits.length === 0 ? (
                  <Muted>
                    {emptyListText({ searching, foldersBusy, section, loading: section === 'playlists' && playlistRecordings === null, filteredOut: !!sectionList?.some((c) => c.recording.id !== main?.id) })}
                  </Muted>
                ) : null}
                <div id="compare-options" role="listbox" aria-label="Recordings">
                  {visible?.map((c) => {
                    const sel = picked?.id === c.recording.id
                    return (
                      <div
                        key={c.recording.id}
                        id={`compare-opt-${c.recording.id}`}
                        role="option"
                        aria-selected={sel}
                        tabIndex={sel ? 0 : -1}
                        onClick={() => setPicked(c.recording)}
                        onDoubleClick={() => confirm(c.recording)}
                        style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px', borderRadius: 6, cursor: 'pointer', background: sel ? 'var(--accent-soft, var(--bg-hover))' : undefined, outline: sel ? '1px solid var(--accent)' : 'none' }}
                      >
                        {c.recording.thumbPath ? (
                          <img src={toFileUrl(c.recording.thumbPath, thumbVersion)} alt="" style={{ width: 56, height: 40, objectFit: 'cover', borderRadius: 4, background: '#000', flex: 'none' }} />
                        ) : (
                          <div style={{ width: 56, height: 40, borderRadius: 4, background: '#000', flex: 'none' }} />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{mask(c.recording.fileName)}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            {/* F97: a row known only by its file has no patient or folder: no stray " · ". */}
                            {[mask(c.patientName), c.assessmentDate ?? mask(c.folderName)].filter(Boolean).join(' · ')}
                            {c.recording.studyType && c.recording.studyType !== 'IMG' ? ` · ${c.recording.studyType === 'ECHO' ? 'Echo' : 'Cath'}` : ''}
                            {pcRecordingIds.includes(c.recording.id) ? <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 700, color: 'var(--accent)' }}>ON THIS PC</span> : null}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
                {shownFolderHits.length > 0 ? (
                  <div role="group" aria-label="In your folders" style={{ marginTop: 10 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', padding: '4px 8px' }}>In your folders</div>
                    {shownFolderHits.map((h) => (
                      <button
                        key={h.path}
                        type="button"
                        className="menu-item"
                        disabled={pcBusy}
                        onClick={() => addFolderHit(h)}
                        style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', padding: '6px 8px' }}
                      >
                        <div style={{ width: 56, height: 40, borderRadius: 4, background: '#000', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-faint)', fontSize: 10.5 }}>
                          {h.kind === 'image' ? 'IMG' : 'VIDEO'}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{mask(h.fileName)}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {mask(h.relPath)}
                            <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 700, color: 'var(--accent)' }}>ON THIS PC</span>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : null}
                {searching && folderSearchCut ? <Muted>Not everything in your chosen folders was searched. Type more of the name, or choose a smaller folder.</Muted> : null}
              </>
            )}
          </div>

          <div style={{ width: 320, flex: 'none', borderLeft: '1px solid var(--border)', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>Preview</div>
            <Preview recording={pickedRecording} />
            {pickedRecording ? <div style={{ fontSize: 13, wordBreak: 'break-word' }}>{mask(pickedRecording.fileName)}</div> : null}
            {warnings.map((w) => (
              <div key={w} role="status" style={{ fontSize: 12.5, color: 'var(--warn-text, #d9a100)' }}>
                &#9888; {w}
              </div>
            ))}
            <div style={{ flex: 1 }} />
            <button type="button" className="btn btn-primary" disabled={!pickedRecording} onClick={() => confirm(pickedRecording)}>
              Compare side by side
            </button>
          </div>
        </div>
      </div>
      {foldersOpen ? <CompareFoldersDialog onClose={() => setFoldersOpen(false)} /> : null}
    </div>
  )
}

function Preview({ recording }: { recording: Recording | null }): JSX.Element {
  const thumbVersion = useAppStore((s) => s.thumbVersion)
  const [path, setPath] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setPath(null)
    setFailed(false)
    if (!recording) return
    if (recording.kind === 'image') {
      setPath(recording.filePath)
      return
    }
    // Wait until the user settles on a row: preparing a video can mean a full transcode.
    // Leaving the row (or closing the chooser) cancels it, so its ffmpeg run stops
    // unless something else (e.g. the Stage) is waiting on the same file.
    let cancelled = false
    let token: string | null = null
    const timer = window.setTimeout(() => {
      token = crypto.randomUUID()
      window.api.playback
        .preview(recording.id, token, hevcSupported())
        .then((r) => {
          if (!cancelled) setPath(r.path)
        })
        .catch(() => {
          // An aborted preview rejects too -- only a real failure (still current) shows as one.
          if (!cancelled) setFailed(true)
        })
    }, 450)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      // Choosing this row closes the chooser: the compare panel is about to join this same
      // run, so don't kill a nearly finished transcode only to restart it.
      if (token && useAppStore.getState().compareRecording?.id !== recording.id) window.api.playback.cancelPreview(token)
    }
  }, [recording?.id, recording?.kind, recording?.filePath])
  const box: CSSProperties = { width: '100%', height: 180, background: '#000', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }
  if (!recording) return <div style={{ ...box, color: 'var(--text-muted)', fontSize: 12.5 }}>Click a file to preview it.</div>
  if (failed) return <div style={{ ...box, color: 'var(--text-muted)', fontSize: 12.5 }}>No preview for this file.</div>
  if (!path)
    return recording.thumbPath ? (
      <div style={box}>
        <img src={toFileUrl(recording.thumbPath, thumbVersion)} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', opacity: 0.8 }} />
      </div>
    ) : (
      <div style={{ ...box, color: 'var(--text-muted)', fontSize: 12.5 }}>Preparing…</div>
    )
  return (
    <div style={box}>
      {recording.kind === 'image' ? (
        <img src={toFileUrl(path, thumbVersion)} alt="" onError={() => setFailed(true)} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
      ) : (
        <video src={toFileUrl(path)} autoPlay muted loop onError={() => setFailed(true)} style={{ maxWidth: '100%', maxHeight: '100%' }} />
      )}
    </div>
  )
}

function Muted({ children }: { children: ReactNode }): JSX.Element {
  return <div style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: '4px 8px' }}>{children}</div>
}

function RowButton({ children, onClick }: { children: ReactNode; onClick: () => void }): JSX.Element {
  return (
    <button type="button" className="menu-item" onClick={onClick} style={{ display: 'block', width: '100%', textAlign: 'left' }}>
      {children}
    </button>
  )
}
