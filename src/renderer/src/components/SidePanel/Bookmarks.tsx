import { useEffect, useState } from 'react'
import { useAppStore } from '../../state/store'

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

  useEffect(() => {
    void loadMarks()
  }, [loadMarks])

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
    return `File ${refId}`
  }

  async function handleRemove(id: number, kind: 'patient' | 'file', refId: string, note: string): Promise<void> {
    setUndo({ kind, refId, note })
    await removeMark(id)
  }

  const patientBookmarked = selectedPatientId ? marks.some((m) => m.kind === 'patient' && m.refId === selectedPatientId) : false
  const fileBookmarked = selectedRecording ? marks.some((m) => m.kind === 'file' && m.refId === String(selectedRecording.id)) : false

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '14px 14px 10px 16px', fontSize: 18, fontWeight: 600 }}>Bookmarks</div>
      <div style={{ padding: '0 14px 10px 16px', fontSize: 14, color: 'var(--text-muted)' }}>
        {marks.length} bookmark{marks.length === 1 ? '' : 's'}
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {marks.length === 0 ? (
          <div style={{ padding: '20px 8px', fontSize: 15, color: 'var(--text-muted)', textAlign: 'center' }}>
            No bookmarks yet. Bookmark the current patient or file below.
          </div>
        ) : (
          marks.map((m) => (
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
                <div style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {labelFor(m.kind, m.refId)}
                </div>
                <button
                  onClick={() => void handleRemove(m.id, m.kind, m.refId, m.note)}
                  title="Delete"
                  style={{ width: 28, height: 28, border: 'none', background: 'transparent', color: 'var(--text-muted)', borderRadius: 6 }}
                >
                  &#10005;
                </button>
              </div>
              <input
                value={m.note}
                onChange={(e) => void updateMark(m.id, e.target.value)}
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
          <button
            className="btn"
            style={{ height: 30, padding: '0 10px' }}
            onClick={() => {
              void addMark(undo.kind, undo.refId, undo.note)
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
          <button
            className="btn"
            disabled={!selectedPatientId || patientBookmarked}
            onClick={() => selectedPatientId && void addMark('patient', selectedPatientId, '')}
            style={{ flex: 1, justifyContent: 'center' }}
          >
            {patientBookmarked ? '✓ Patient' : '+ Patient'}
          </button>
          <button
            className="btn"
            disabled={!selectedRecording || fileBookmarked}
            onClick={() => selectedRecording && void addMark('file', String(selectedRecording.id), '')}
            style={{ flex: 1, justifyContent: 'center' }}
          >
            {fileBookmarked ? '✓ File' : '+ File'}
          </button>
        </div>
      </div>
    </div>
  )
}
