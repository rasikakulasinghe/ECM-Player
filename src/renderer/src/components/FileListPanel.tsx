import { useMemo, useState } from 'react'
import { useAppStore } from '../state/store'
import { toFileUrl } from '../lib/fileUrl'
import type { Recording } from '@shared/types'

type Filter = 'all' | 'video' | 'image'

export default function FileListPanel(): JSX.Element | null {
  const patients = useAppStore((s) => s.patients)
  const selectedPatientId = useAppStore((s) => s.selectedPatientId)
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const selectRecording = useAppStore((s) => s.selectRecording)
  const [filter, setFilter] = useState<Filter>('all')

  const patient = patients.find((p) => p.id === selectedPatientId)

  const recordings = useMemo<Recording[]>(() => {
    if (!patient) return []
    const all = patient.assessments.flatMap((a) => a.recordings)
    if (filter === 'all') return all
    return all.filter((r) => r.kind === filter)
  }, [patient, filter])

  if (!patient) return null

  return (
    <div style={{ width: 260, flex: 'none', background: 'var(--bg-panel)', borderLeft: '1px solid var(--border)', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ padding: '14px 14px 6px', fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
        Folder
      </div>
      <div style={{ padding: '0 14px 10px', fontSize: 16, fontWeight: 600 }}>{patient.name}</div>
      <div style={{ display: 'flex', gap: 6, padding: '0 14px 10px' }}>
        {(['all', 'video', 'image'] as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            style={{
              height: 30,
              padding: '0 10px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: filter === f ? 'var(--accent-bg)' : 'transparent',
              color: filter === f ? 'var(--accent-light)' : 'var(--text-muted)',
              fontSize: 12,
              fontWeight: 600,
              textTransform: 'capitalize'
            }}
          >
            {f}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, overflow: 'auto', padding: '0 10px 10px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {recordings.map((r) => {
          const active = selectedRecording?.id === r.id
          return (
            <div
              key={r.id}
              role="button"
              tabIndex={0}
              onClick={() => selectRecording(r, patient.id)}
              style={{
                borderRadius: 8,
                overflow: 'hidden',
                border: active ? '2px solid var(--accent)' : '1px solid var(--border)',
                background: '#000',
                cursor: 'pointer',
                aspectRatio: '4 / 3',
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              {r.thumbPath ? (
                <img src={toFileUrl(r.thumbPath)} alt={r.fileName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                <span style={{ color: 'var(--text-faint)', fontSize: 11 }}>No preview</span>
              )}
              <span
                style={{
                  position: 'absolute',
                  top: 4,
                  left: 4,
                  fontSize: 9,
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: 4,
                  background: r.kind === 'image' ? '#b9842f' : '#5a4fb0',
                  color: '#fff'
                }}
              >
                {r.studyType ?? (r.kind === 'image' ? 'IMG' : 'VIDEO')}
              </span>
              {r.duration ? (
                <span style={{ position: 'absolute', bottom: 4, right: 4, fontSize: 10, color: '#fff', background: 'rgba(0,0,0,.6)', padding: '1px 4px', borderRadius: 4 }}>
                  {r.duration.toFixed(1)}s
                </span>
              ) : null}
            </div>
          )
        })}
        {recordings.length === 0 ? <div style={{ gridColumn: '1 / -1', padding: 20, color: 'var(--text-muted)', fontSize: 13 }}>No files match this filter.</div> : null}
      </div>
    </div>
  )
}
