import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import type { PlaylistSummary, Recording } from '@shared/types'
import { flattenRecordings, useAppStore } from '../state/store'
import { useModalDialog } from '../lib/useModalDialog'
import { usePatientMask } from '../lib/usePatientMask'
import { toFileUrl } from '../lib/fileUrl'
import { cleanIpcError } from '../lib/ipcError'
import {
  buildCandidates,
  differenceWarnings,
  filterCandidates,
  isFileDrag,
  mergePcIds,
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
  const mask = usePatientMask()
  const open = !!chooser
  const dialog = useModalDialog({ onClose: close, open, focusPanelOnOpen: false })

  const [section, setSection] = useState<Section>('suggested')
  const [query, setQuery] = useState('')
  const [study, setStudy] = useState<StudyFilter>('all')
  const [media, setMedia] = useState<MediaFilter>('all')
  const [picked, setPicked] = useState<Recording | null>(null)
  const [playlists, setPlaylists] = useState<PlaylistSummary[] | null>(null)
  const [playlistId, setPlaylistId] = useState<number | null>(null)
  const [playlistRecordingIds, setPlaylistRecordingIds] = useState<number[] | null>(null)
  const [patientId, setPatientId] = useState<string | null>(null)
  const [pcRecordingIds, setPcRecordingIds] = useState<number[]>([])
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

  // Fresh state each time the window opens.
  useEffect(() => {
    if (!open) return
    openGeneration.current += 1
    setSection('suggested')
    setQuery('')
    setPicked(null)
    setPlaylistId(null)
    setPlaylistRecordingIds(null)
    setPatientId(null)
    setPcError(null)
    setDragOver(false)
    dragDepth.current = 0
    setStudy('all')
    setMedia('all')
    setPlaylists(null) // re-read: playlists may have changed since last time
    searchRef.current?.focus()
    // Notes are searchable too ("words in notes").
    window.api.videoNotes
      .listAll()
      .then((notes) => {
        const m = new Map<number, string>()
        for (const n of notes) m.set(n.recordingId, `${m.get(n.recordingId) ?? ''} ${n.note}`)
        setNoteText(m)
      })
      .catch(() => setNoteText(new Map()))
  }, [open])

  useEffect(() => {
    if (!open || section !== 'playlists' || playlists) return
    window.api.playlists
      .list()
      .then(setPlaylists)
      .catch(() => setPlaylists([]))
  }, [open, section, playlists])

  useEffect(() => {
    setPlaylistRecordingIds(null)
    if (playlistId === null) return
    let cancelled = false
    window.api.playlists
      .getTree(playlistId)
      .then((d) => {
        if (!cancelled) setPlaylistRecordingIds(flattenRecordings(d.items).map((r) => r.id))
      })
      .catch(() => {
        if (!cancelled) setPlaylistRecordingIds([])
      })
    return () => {
      cancelled = true
    }
  }, [playlistId])

  const all = useMemo(() => buildCandidates(patients), [patients])
  const byId = useMemo(() => new Map(all.map((c) => [c.recording.id, c])), [all])

  const sectionList = useMemo<CompareCandidate[] | null>(() => {
    const fromIds = (ids: number[]): CompareCandidate[] => ids.map((id) => byId.get(id)).filter((c): c is CompareCandidate => !!c)
    switch (section) {
      case 'suggested':
        return suggestedCandidates(all, main, mainPatientId, recentIds)
      case 'playlists':
        return playlistId === null ? null : playlistRecordingIds ? fromIds(playlistRecordingIds) : []
      case 'patients':
        return patientId === null ? null : all.filter((c) => c.patientId === patientId)
      case 'pc':
        return fromIds(pcRecordingIds)
    }
  }, [section, all, byId, main, mainPatientId, recentIds, playlistId, playlistRecordingIds, patientId, pcRecordingIds])

  // Typing searches everything; otherwise the chosen "Look in" place.
  const searching = query.trim().length > 0
  const list = useMemo(
    () => (searching ? filterCandidates(all, query, study, media, noteText, mask) : sectionList ? filterCandidates(sectionList, '', study, media) : null),
    [searching, all, query, study, media, noteText, sectionList, mask]
  )
  const visible = list?.filter((c) => c.recording.id !== main?.id) ?? null
  // A pick the current list no longer shows can't be confirmed (filters/search changed).
  const pickedVisible = !!picked && !!visible?.some((c) => c.recording.id === picked.id)
  useEffect(() => {
    if (!picked) return
    document.getElementById(`compare-opt-${picked.id}`)?.scrollIntoView({ block: 'nearest' })
  }, [picked])

  /** Browse and drop share this: the files join the library, list first under This PC, and the first is picked. */
  async function addPcFiles(fetch: () => Promise<{ recordings: Recording[]; skipped: string[] }>, extraError: string | null = null): Promise<void> {
    if (pcBusyRef.current) return
    pcBusyRef.current = true
    setPcBusy(true)
    setPcError(null)
    const generation = openGeneration.current
    try {
      const { recordings, skipped } = await fetch()
      if (generation !== openGeneration.current) return
      if (recordings.length > 0) {
        await loadPatients().catch(() => undefined)
        if (generation !== openGeneration.current) return
        setPcRecordingIds((prev) => mergePcIds(prev, recordings.map((r) => r.id)))
        setPicked(recordings[0])
      }
      const errors = [skipped.length ? `Couldn’t add: ${skipped.map(mask).join(', ')}` : null, extraError].filter(Boolean)
      if (errors.length) setPcError(errors.join('. '))
    } catch (err) {
      if (generation !== openGeneration.current) return
      setPcError(cleanIpcError(err) || 'Couldn’t open the files.')
    } finally {
      pcBusyRef.current = false
      setPcBusy(false)
    }
  }

  function browsePc(): Promise<void> {
    return addPcFiles(() => window.api.library.importFiles())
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
    if (!isFileDrag(e.dataTransfer.types) || pcBusyRef.current) return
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
    void addPcFiles(() => window.api.library.addPaths(paths), pathless ? `${pathless} item(s) aren’t files on disk` : null)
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
              playlists === null ? (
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
                    <div>
                      <button type="button" className="btn btn-primary" style={{ height: 32 }} disabled={pcBusy} onClick={() => void browsePc()}>
                        Browse this PC…
                      </button>
                    </div>
                    <Muted>Files you pick or drag here from Windows Explorer are added to the library (the files themselves stay where they are) so they can play here.</Muted>
                    {pcBusy ? <Muted>Adding files…</Muted> : null}
                    <div role="status" style={{ fontSize: 12.5, color: 'var(--danger-text)' }}>
                      {pcError ?? ''}
                    </div>
                  </div>
                ) : null}
                {visible && visible.length === 0 ? (
                  <Muted>{searching ? 'Nothing matches.' : section === 'suggested' ? 'No suggestions yet — try Patients or the search box.' : section === 'pc' ? '' : 'Nothing here.'}</Muted>
                ) : null}
                <div role="listbox" aria-label="Recordings" aria-activedescendant={pickedRecording ? `compare-opt-${pickedRecording.id}` : undefined}>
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
                          <img src={toFileUrl(c.recording.thumbPath)} alt="" style={{ width: 56, height: 40, objectFit: 'cover', borderRadius: 4, background: '#000', flex: 'none' }} />
                        ) : (
                          <div style={{ width: 56, height: 40, borderRadius: 4, background: '#000', flex: 'none' }} />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{mask(c.recording.fileName)}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            {mask(c.patientName)} · {c.assessmentDate ?? mask(c.folderName)}
                            {c.recording.studyType && c.recording.studyType !== 'IMG' ? ` · ${c.recording.studyType === 'ECHO' ? 'Echo' : 'Cath'}` : ''}
                            {pcRecordingIds.includes(c.recording.id) ? <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 700, color: 'var(--accent)' }}>ON THIS PC</span> : null}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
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
    </div>
  )
}

function Preview({ recording }: { recording: Recording | null }): JSX.Element {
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
        .preview(recording.id, token)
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
        <img src={toFileUrl(recording.thumbPath)} alt="" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', opacity: 0.8 }} />
      </div>
    ) : (
      <div style={{ ...box, color: 'var(--text-muted)', fontSize: 12.5 }}>Preparing…</div>
    )
  return (
    <div style={box}>
      {recording.kind === 'image' ? (
        <img src={toFileUrl(path)} alt="" onError={() => setFailed(true)} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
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
