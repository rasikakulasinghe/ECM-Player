import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../../state/store'
import type { Recording, VideoNote } from '@shared/types'
import Masked from '../Masked'

function frameTime(frame: number, fps: number | null): string {
  if (!fps) return `Frame ${frame}`
  const seconds = frame / fps
  const m = Math.floor(seconds / 60)
  const s = (seconds % 60).toFixed(2).padStart(5, '0')
  return `${String(m).padStart(2, '0')}:${s}`
}

const SELECTED = { border: '1px solid var(--accent)', color: 'var(--accent-light)' }
const SMALL_BTN = { height: 26, padding: '0 8px', fontSize: 12 }

/**
 * Guide §8: notes mark one moment of a video. Click a note's pink time to
 * jump there; ＋ moves the note to the frame on screen; ✕ deletes it (with
 * Undo). This video / All videos (grouped by patient), By time / Newest, and
 * a search over the note text. Pictures have no frames, so notes are for
 * videos only.
 */
export default function VideoNotes(): JSX.Element {
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const videoNotes = useAppStore((s) => s.videoNotes)
  const addVideoNote = useAppStore((s) => s.addVideoNote)
  const updateVideoNote = useAppStore((s) => s.updateVideoNote)
  const removeVideoNote = useAppStore((s) => s.removeVideoNote)
  const moveVideoNote = useAppStore((s) => s.moveVideoNote)
  const currentFrame = useAppStore((s) => s.currentFrame)
  const patients = useAppStore((s) => s.patients)
  const selectRecording = useAppStore((s) => s.selectRecording)
  const requestSeekToFrame = useAppStore((s) => s.requestSeekToFrame)
  const setTab = useAppStore((s) => s.setTab)
  const showUndoToast = useAppStore((s) => s.showUndoToast)

  const [scope, setScope] = useState<'this' | 'all'>('this')
  const [order, setOrder] = useState<'time' | 'newest'>('time')
  const [search, setSearch] = useState('')
  const [allNotes, setAllNotes] = useState<VideoNote[]>([])
  // Note text being typed, saved after a pause (or on blur) -- not one IPC round trip + DB write per keystroke.
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const saveTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map())
  const pendingSaves = useRef<Map<number, () => void>>(new Map())
  function saveNoteText(n: VideoNote, value: string): void {
    const timer = saveTimers.current.get(n.id)
    if (timer) clearTimeout(timer)
    saveTimers.current.delete(n.id)
    pendingSaves.current.delete(n.id)
    const onThisVideo = useAppStore.getState().selectedRecording?.id === n.recordingId
    const done = (): void => {
      if (!mounted.current) return
      setDrafts((d) => {
        if (d[n.id] !== value) return d
        const next = { ...d }
        delete next[n.id]
        return next
      })
    }
    if (onThisVideo) void updateVideoNote(n.id, value).then(done)
    else {
      setAllNotes((list) => list.map((x) => (x.id === n.id ? { ...x, note: value } : x)))
      void window.api.videoNotes.update(n.id, value).then(done)
    }
  }
  function typeNote(n: VideoNote, value: string): void {
    setDrafts((d) => ({ ...d, [n.id]: value }))
    const timer = saveTimers.current.get(n.id)
    if (timer) clearTimeout(timer)
    pendingSaves.current.set(n.id, () => saveNoteText(n, value))
    saveTimers.current.set(
      n.id,
      setTimeout(() => saveNoteText(n, value), 500)
    )
  }
  // Closing the panel mid-typing still saves what was typed, once: each save clears its own timer
  // and pending entry first, so the 500 ms timer cannot fire a second save later (E-55).
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    const pending = pendingSaves.current
    return () => {
      mounted.current = false
      ;[...pending.values()].forEach((save) => save())
    }
  }, [])

  // The "All videos" list re-reads whenever this recording's notes change (add/edit/move/delete).
  useEffect(() => {
    if (scope !== 'all') return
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
  }, [scope, videoNotes])

  const recordingInfo = useMemo(() => {
    const map = new Map<number, { recording: Recording; patientId: string; patientName: string }>()
    for (const p of patients) for (const a of p.assessments) for (const r of a.recordings) map.set(r.id, { recording: r, patientId: p.id, patientName: p.name })
    return map
  }, [patients])

  const q = search.trim().toLowerCase()
  const sortNotes = (notes: VideoNote[]): VideoNote[] =>
    [...notes]
      .filter((n) => !q || n.note.toLowerCase().includes(q))
      .sort((a, b) => (order === 'time' ? a.recordingId - b.recordingId || a.frame - b.frame : b.createdAt.localeCompare(a.createdAt)))

  /** Jump to a note: open its recording first if it's another one, then seek once it has loaded. */
  function jumpTo(n: VideoNote): void {
    setTab('player')
    if (selectedRecording?.id !== n.recordingId) {
      const info = recordingInfo.get(n.recordingId)
      if (!info) {
        useAppStore.getState().showToast('This recording is no longer in the library. You can delete the note with ✕.')
        return
      }
      selectRecording(info.recording, info.patientId, () => requestSeekToFrame(n.frame, n.recordingId))
      return
    }
    requestSeekToFrame(n.frame, n.recordingId)
  }

  async function handleRemove(n: VideoNote): Promise<void> {
    // What is on screen (possibly typed but not yet saved) is what Undo brings back; the pending save must not run after the delete (E-55).
    const text = drafts[n.id] ?? n.note
    const timer = saveTimers.current.get(n.id)
    if (timer) clearTimeout(timer)
    saveTimers.current.delete(n.id)
    pendingSaves.current.delete(n.id)
    setDrafts((d) => {
      if (!(n.id in d)) return d
      const next = { ...d }
      delete next[n.id]
      return next
    })
    await removeVideoNote(n.id)
    if (scope === 'all') setAllNotes((list) => list.filter((x) => x.id !== n.id))
    showUndoToast('Note deleted.', () => {
      void window.api.videoNotes.add(n.recordingId, n.frame, text).then(() => {
        const cur = useAppStore.getState().selectedRecording
        if (cur) void useAppStore.getState().loadVideoNotes(cur.id)
        void window.api.videoNotes.listAll().then(setAllNotes).catch(() => undefined)
      })
    })
  }

  function noteRow(n: VideoNote, fps: number | null, showFile: boolean): JSX.Element {
    const onThisVideo = selectedRecording?.id === n.recordingId
    const info = recordingInfo.get(n.recordingId)
    return (
      <div key={n.id} style={{ padding: 10, borderRadius: 8, background: 'var(--bg-button)', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            onClick={() => jumpTo(n)}
            title="Jump to this moment"
            style={{ fontSize: 12, fontWeight: 700, padding: '2px 6px', borderRadius: 4, border: 0, cursor: 'pointer', background: 'var(--mark-pink)', color: '#fff' }}
          >
            {frameTime(n.frame, fps)}
          </button>
          <span style={{ flex: 1, minWidth: 0, fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {showFile && info ? <Masked text={info.recording.fileName} /> : `Frame ${n.frame}`}
          </span>
          {onThisVideo ? (
            <button
              type="button"
              onClick={() => void moveVideoNote(n.id, currentFrame)}
              className="btn"
              title={`Move this note to the frame on screen (${frameTime(currentFrame, fps)})`}
              aria-label="Move note to the frame on screen"
              disabled={n.frame === currentFrame}
              style={{ height: 26, padding: '0 8px', fontSize: 12 }}
            >
              Move here
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void handleRemove(n)}
            title="Delete"
            aria-label="Delete note"
            style={{ width: 28, height: 28, border: 'none', background: 'transparent', color: 'var(--text-muted)', borderRadius: 6 }}
          >
            &#10005;
          </button>
        </div>
        <input
          value={drafts[n.id] ?? n.note}
          onChange={(e) => typeNote(n, e.target.value)}
          onBlur={(e) => {
            if (drafts[n.id] !== undefined) saveNoteText(n, e.target.value)
          }}
          placeholder="Add a note…"
          aria-label="Note text"
          style={{ width: '100%', boxSizing: 'border-box', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 13.5, outline: 'none' }}
        />
      </div>
    )
  }

  // All videos: grouped by patient, then by recording order within.
  const grouped = useMemo(() => {
    const groups = new Map<string, { name: string; notes: VideoNote[] }>()
    for (const n of sortNotes(allNotes)) {
      const info = recordingInfo.get(n.recordingId)
      const key = info?.patientId ?? '?'
      if (!groups.has(key)) groups.set(key, { name: info?.patientName ?? 'Unknown patient', notes: [] })
      groups.get(key)!.notes.push(n)
    }
    return [...groups.entries()]
  }, [allNotes, recordingInfo, order, q])

  const isVideo = selectedRecording?.kind === 'video'
  const thisList = sortNotes(videoNotes)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '14px 14px 8px 16px', fontSize: 18, fontWeight: 600 }}>Video notes</div>
      <div style={{ padding: '0 14px 8px 16px', display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <div role="group" aria-label="Which notes" style={{ display: 'flex', gap: 4 }}>
          <button type="button" className="btn" aria-pressed={scope === 'this'} style={{ ...SMALL_BTN, ...(scope === 'this' ? SELECTED : {}) }} onClick={() => setScope('this')}>
            This video
          </button>
          <button type="button" className="btn" aria-pressed={scope === 'all'} style={{ ...SMALL_BTN, ...(scope === 'all' ? SELECTED : {}) }} onClick={() => setScope('all')}>
            All videos
          </button>
        </div>
        <div role="group" aria-label="Order" style={{ display: 'flex', gap: 4 }}>
          <button type="button" className="btn" aria-pressed={order === 'time'} style={{ ...SMALL_BTN, ...(order === 'time' ? SELECTED : {}) }} onClick={() => setOrder('time')}>
            By time
          </button>
          <button type="button" className="btn" aria-pressed={order === 'newest'} style={{ ...SMALL_BTN, ...(order === 'newest' ? SELECTED : {}) }} onClick={() => setOrder('newest')}>
            Newest
          </button>
        </div>
      </div>
      <div style={{ padding: '0 14px 10px 16px' }}>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search notes…"
          aria-label="Search notes"
          style={{ width: '100%', boxSizing: 'border-box', height: 32, padding: '0 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 13.5, outline: 'none' }}
        />
      </div>

      <div style={{ flex: 1, overflow: 'auto', padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {scope === 'this' ? (
          !selectedRecording ? (
            <div style={{ padding: '20px 8px', fontSize: 15, color: 'var(--text-muted)' }}>Open a recording to add video notes.</div>
          ) : (
            <>
              <div style={{ padding: '0 6px 4px', fontSize: 13, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                <Masked text={selectedRecording.fileName} />
              </div>
              {thisList.length === 0 ? (
                <div style={{ padding: '20px 8px', fontSize: 15, color: 'var(--text-muted)', textAlign: 'center' }}>
                  {q ? `No note matches "${search}".` : isVideo ? 'No notes on this recording yet.' : 'Pictures have no frames, so notes are for videos only.'}
                </div>
              ) : (
                thisList.map((n) => noteRow(n, selectedRecording.fps, false))
              )}
            </>
          )
        ) : grouped.length === 0 ? (
          <div style={{ padding: '20px 8px', fontSize: 15, color: 'var(--text-muted)', textAlign: 'center' }}>{q ? `No note matches "${search}".` : 'No video notes yet.'}</div>
        ) : (
          grouped.map(([patientId, g]) => (
            <div key={patientId} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ padding: '6px 6px 0', fontSize: 13, fontWeight: 700 }}>{g.name}</div>
              {g.notes.map((n) => noteRow(n, recordingInfo.get(n.recordingId)?.recording.fps ?? null, true))}
            </div>
          ))
        )}
      </div>

      {selectedRecording && isVideo ? (
        <div style={{ padding: 10, borderTop: '1px solid var(--border)' }}>
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={() => void addVideoNote(selectedRecording.id, currentFrame, '')}
          >
            + Add note at {frameTime(currentFrame, selectedRecording.fps)}
          </button>
        </div>
      ) : null}
    </div>
  )
}
