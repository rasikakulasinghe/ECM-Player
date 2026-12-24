import { useEffect, useRef, useState } from 'react'
import type { Recording } from '@shared/types'
import { useAppStore } from '../../state/store'
import MaskedInput from '../MaskedInput'
import { usePatientMask } from '../../lib/usePatientMask'
import { matchingShown } from '../../lib/maskedEdit'
import { idsToLookUp, lookUpRecordings } from '../../lib/bookmarkLookup'
import { reportFailure } from '../../lib/reportFailure'
import { cleanIpcError } from '../../lib/ipcError'
import { createDebouncedSaver } from '../../lib/debouncedSaver'

export default function Bookmarks(): JSX.Element {
  const marks = useAppStore((s) => s.marks)
  const loadMarks = useAppStore((s) => s.loadMarks)
  const updateMark = useAppStore((s) => s.updateMark)
  const removeMark = useAppStore((s) => s.removeMark)
  const addMark = useAppStore((s) => s.addMark)
  const selectedPatientId = useAppStore((s) => s.selectedPatientId)
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const patients = useAppStore((s) => s.patients)

  const [undo, setUndo] = useState<{ kind: 'patient' | 'file'; refId: string; note: string } | null>(null)
  const [sort, setSort] = useState<'az' | 'newest'>('newest')
  const [search, setSearch] = useState('')
  const mask = usePatientMask()
  const hideNames = useAppStore((s) => s.settings.hidePatientNames)
  // It may hold a name typed before names were hidden (N73).
  useEffect(() => setSearch(''), [hideNames])
  const goToPatient = useAppStore((s) => s.goToPatient)
  const selectRecording = useAppStore((s) => s.selectRecording)
  const setTab = useAppStore((s) => s.setTab)

  useEffect(() => {
    void loadMarks()
  }, [loadMarks])

  // Note text being typed, saved after a pause or on blur -- not one database write per keystroke (E-54).
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const saver = useRef(createDebouncedSaver<number>(500)).current
  const mounted = useRef(true)
  function saveNote(id: number, value: string): void {
    reportFailure(
      updateMark(id, value).then(() => {
        if (!mounted.current) return
        setDrafts((d) => {
          if (d[id] !== value) return d
          const next = { ...d }
          delete next[id]
          return next
        })
      }),
      'Could not save the reminder.'
    )
  }
  function typeNote(id: number, value: string): void {
    setDrafts((d) => ({ ...d, [id]: value }))
    saver.schedule(id, () => saveNote(id, value))
  }
  function flushNote(id: number): void {
    saver.flush(id)
  }
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      saver.flushAll()
    }
  }, [saver])

  // A bookmarked recording that is only in a linked folder is not in the patient tree: look it up by id (A-32).
  const [extraRecordings, setExtraRecordings] = useState<Record<string, Recording>>({})
  // Each id is looked up once: one that is no longer in the library would otherwise be asked for without end (CR-15).
  const lookedUp = useRef(new Set<string>())
  useEffect(() => {
    lookUpRecordings(
      idsToLookUp(marks, patients, lookedUp.current),
      lookedUp.current,
      (id) => window.api.library.getRecording(id),
      (id, rec) => setExtraRecordings((prev) => ({ ...prev, [id]: rec }))
    )
  }, [marks, patients])

  useEffect(() => {
    if (!undo) return
    const t = setTimeout(() => setUndo(null), 6000)
    return () => clearTimeout(t)
  }, [undo])

  function labelFor(kind: 'patient' | 'file', refId: string): string {
    if (kind === 'patient') {
      return patients.find((p) => p.id === refId)?.name ?? `Patient ${refId}`
    }
    for (const patient of patients) {
      for (const assessment of patient.assessments) {
        const rec = assessment.recordings.find((r) => String(r.id) === refId)
        if (rec) return rec.fileName
      }
    }
    return extraRecordings[refId]?.fileName ?? `File ${refId}`
  }

  /** Guide §9 "Open: click a bookmark's name". */
  function openMark(kind: 'patient' | 'file', refId: string): void {
    if (kind === 'patient') {
      goToPatient(refId)
      return
    }
    for (const patient of patients) {
      for (const assessment of patient.assessments) {
        const rec = assessment.recordings.find((r) => String(r.id) === refId)
        if (rec) {
          setTab('player')
          selectRecording(rec, patient.id)
          return
        }
      }
    }
    const extra = extraRecordings[refId]
    if (extra) {
      setTab('player')
      selectRecording(extra, null)
      return
    }
    useAppStore.getState().showToast('This recording is no longer in the library. You can remove the bookmark with ✕.')
  }

  // Guide §9: A–Z / Newest order, and a search over names and reminders.
  const q = search.trim().toLowerCase()
  const labelled = marks.map((m) => ({ m, label: mask(labelFor(m.kind, m.refId)) }))
  const shown = matchingShown(labelled, q, mask, ({ m, label }) => [label, m.note])
    .sort((a, b) => (sort === 'az' ? a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true }) : b.m.createdAt.localeCompare(a.m.createdAt)))

  async function handleRemove(id: number, kind: 'patient' | 'file', refId: string, note: string): Promise<void> {
    // Undo brings back what was on screen; a pending save must not run after the delete.
    const shown = drafts[id] ?? note
    saver.cancel(id)
    try {
      await removeMark(id)
      // Only once it is gone: an Undo after a failed delete would add a second bookmark.
      setUndo({ kind, refId, note: shown })
    } catch (err) {
      useAppStore.getState().showToast(cleanIpcError(err) || 'Could not delete the bookmark.', 4000)
      if (drafts[id] !== undefined) saveNote(id, drafts[id])
    }
  }

  const patientBookmarked = selectedPatientId ? marks.some((m) => m.kind === 'patient' && m.refId === selectedPatientId) : false
  const fileBookmarked = selectedRecording ? marks.some((m) => m.kind === 'file' && m.refId === String(selectedRecording.id)) : false

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '14px 14px 10px 16px', fontSize: 18, fontWeight: 600 }}>Bookmarks</div>
      <div style={{ padding: '0 14px 8px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ flex: 1, fontSize: 14, color: 'var(--text-muted)' }}>
          {marks.length} bookmark{marks.length === 1 ? '' : 's'}
        </span>
        <button
          type="button"
          className="btn"
          style={{ height: 26, padding: '0 8px', fontSize: 12 }}
          onClick={() => setSort((s) => (s === 'az' ? 'newest' : 'az'))}
          title="Change the order"
        >
          {sort === 'az' ? 'A–Z' : 'Newest'}
        </button>
      </div>
      <div style={{ padding: '0 14px 10px 16px' }}>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search names and reminders…"
          aria-label="Search bookmarks"
          style={{ width: '100%', boxSizing: 'border-box', height: 32, padding: '0 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 13.5, outline: 'none' }}
        />
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {marks.length === 0 ? (
          <div style={{ padding: '20px 8px', fontSize: 15, color: 'var(--text-muted)', textAlign: 'center' }}>
            No bookmarks yet. Bookmark the current patient or file below, or use the ribbon in the search list.
          </div>
        ) : shown.length === 0 ? (
          <div style={{ padding: '20px 8px', fontSize: 15, color: 'var(--text-muted)', textAlign: 'center' }}>No bookmark matches "{search}".</div>
        ) : (
          shown.map(({ m, label }) => (
            <div key={m.id} style={{ padding: 10, borderRadius: 8, background: 'var(--bg-button)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: 4,
                    background: m.kind === 'patient' ? '#2fa3bf' : '#5a4fb0',
                    color: '#fff'
                  }}
                >
                  {m.kind === 'patient' ? 'PATIENT' : 'FILE'}
                </span>
                <button
                  type="button"
                  onClick={() => openMark(m.kind, m.refId)}
                  title={`Open ${label}`}
                  style={{ flex: 1, minWidth: 0, textAlign: 'left', border: 0, padding: 0, background: 'transparent', color: 'var(--text)', cursor: 'pointer', fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                >
                  {label}
                </button>
                <button type="button"
                  onClick={() => void handleRemove(m.id, m.kind, m.refId, m.note)}
                  title="Delete"
                  aria-label={`Delete ${label}`}
                  style={{ width: 28, height: 28, border: 'none', background: 'transparent', color: 'var(--text-muted)', borderRadius: 6 }}
                >
                  &#10005;
                </button>
              </div>
              <MaskedInput
                aria-label={`Reminder for ${label}`}
                value={drafts[m.id] ?? m.note}
                onValue={(value) => typeNote(m.id, value)}
                onBlur={() => flushNote(m.id)}
                placeholder="Add a note…"
                style={{ width: '100%', boxSizing: 'border-box', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 13.5, outline: 'none' }}
              />
            </div>
          ))
        )}
      </div>

      {undo ? (
        <div style={{ margin: 10, padding: '8px 10px', borderRadius: 8, background: 'var(--bg-button)', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <span style={{ flex: 1 }}>Bookmark deleted.</span>
          <button type="button"
            className="btn"
            style={{ height: 30, padding: '0 10px' }}
            onClick={() => {
              // F84: bookmarked again meanwhile -- Undo must not add a second one.
              const again = useAppStore.getState().marks.some((m) => m.kind === undo.kind && m.refId === undo.refId)
              if (again) useAppStore.getState().showToast('It is bookmarked again already.')
              else reportFailure(addMark(undo.kind, undo.refId, undo.note), 'Could not restore the bookmark.')
              setUndo(null)
            }}
          >
            Undo
          </button>
        </div>
      ) : null}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 10, borderTop: '1px solid var(--border)' }}>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '0 2px' }}>Bookmark what&apos;s open now</div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button"
            className="btn"
            disabled={!selectedPatientId || patientBookmarked}
            onClick={() => selectedPatientId && reportFailure(addMark('patient', selectedPatientId, ''), 'Could not add the bookmark.')}
            style={{ flex: 1, justifyContent: 'center' }}
          >
            {patientBookmarked ? '✓ Patient' : '+ Patient'}
          </button>
          <button type="button"
            className="btn"
            disabled={!selectedRecording || fileBookmarked}
            onClick={() => selectedRecording && reportFailure(addMark('file', String(selectedRecording.id), ''), 'Could not add the bookmark.')}
            style={{ flex: 1, justifyContent: 'center' }}
          >
            {fileBookmarked ? '✓ File' : '+ File'}
          </button>
        </div>
      </div>
    </div>
  )
}
