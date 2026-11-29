import { useState } from 'react'
import { useAppStore } from '../../state/store'
import Masked from '../Masked'

function frameTime(frame: number, fps: number | null): string {
  if (!fps) return `Frame ${frame}`
  const seconds = frame / fps
  const m = Math.floor(seconds / 60)
  const s = (seconds % 60).toFixed(2).padStart(5, '0')
  return `${String(m).padStart(2, '0')}:${s}`
}

export default function VideoNotes(): JSX.Element {
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const videoNotes = useAppStore((s) => s.videoNotes)
  const addVideoNote = useAppStore((s) => s.addVideoNote)
  const updateVideoNote = useAppStore((s) => s.updateVideoNote)
  const removeVideoNote = useAppStore((s) => s.removeVideoNote)
  const currentFrame = useAppStore((s) => s.currentFrame)

  const [undo, setUndo] = useState<{ frame: number; note: string } | null>(null)

  if (!selectedRecording) {
    return (
      <div style={{ padding: '24px 16px', fontSize: 15, color: 'var(--text-muted)' }}>
        Open a recording to add video notes.
      </div>
    )
  }

  async function handleRemove(id: number, frame: number, note: string): Promise<void> {
    setUndo({ frame, note })
    await removeVideoNote(id)
    setTimeout(() => setUndo((u) => (u?.frame === frame ? null : u)), 6000)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '14px 14px 10px 16px', fontSize: 18, fontWeight: 600 }}>Video notes</div>
      <div style={{ padding: '0 14px 10px 16px', fontSize: 13, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        <Masked text={selectedRecording.fileName} />
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {videoNotes.length === 0 ? (
          <div style={{ padding: '20px 8px', fontSize: 15, color: 'var(--text-muted)', textAlign: 'center' }}>
            No notes on this recording yet.
          </div>
        ) : (
          videoNotes.map((n) => (
            <div key={n.id} style={{ padding: 10, borderRadius: 8, background: 'var(--bg-button)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, padding: '2px 6px', borderRadius: 4, background: 'var(--accent-bg)', color: 'var(--accent-light)' }}>
                  {frameTime(n.frame, selectedRecording.fps)}
                </span>
                <span style={{ flex: 1, fontSize: 12, color: 'var(--text-muted)' }}>Frame {n.frame}</span>
                <button
                  onClick={() => void handleRemove(n.id, n.frame, n.note)}
                  title="Delete"
                  style={{ width: 28, height: 28, border: 'none', background: 'transparent', color: 'var(--text-muted)', borderRadius: 6 }}
                >
                  &#10005;
                </button>
              </div>
              <input
                value={n.note}
                onChange={(e) => void updateVideoNote(n.id, e.target.value)}
                placeholder="Add a note…"
                style={{ width: '100%', boxSizing: 'border-box', height: 34, padding: '0 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-input)', color: 'var(--text)', fontSize: 13.5, outline: 'none' }}
              />
            </div>
          ))
        )}
      </div>

      {undo ? (
        <div style={{ margin: 10, padding: '8px 10px', borderRadius: 8, background: 'var(--bg-button)', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <span style={{ flex: 1 }}>Note deleted.</span>
          <button
            className="btn"
            style={{ height: 30, padding: '0 10px' }}
            onClick={() => {
              void addVideoNote(selectedRecording.id, undo.frame, undo.note)
              setUndo(null)
            }}
          >
            Undo
          </button>
        </div>
      ) : null}

      <div style={{ padding: 10, borderTop: '1px solid var(--border)' }}>
        <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center' }} onClick={() => void addVideoNote(selectedRecording.id, currentFrame, '')}>
          + Add note at {frameTime(currentFrame, selectedRecording.fps)}
        </button>
      </div>
    </div>
  )
}
