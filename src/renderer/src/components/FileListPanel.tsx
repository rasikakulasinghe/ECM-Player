import { useMemo, useState } from 'react'
import { useAppStore } from '../state/store'
import { toFileUrl } from '../lib/fileUrl'
import { badgeFor } from '../lib/badge'
import type { Recording } from '@shared/types'

type Filter = 'all' | 'video' | 'image'
type ViewMode = 'grid2' | 'grid1' | 'list'

export default function FileListPanel(): JSX.Element | null {
  const patients = useAppStore((s) => s.patients)
  const selectedPatientId = useAppStore((s) => s.selectedPatientId)
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const selectRecording = useAppStore((s) => s.selectRecording)
  const [filter, setFilter] = useState<Filter>('all')
  const [view, setView] = useState<ViewMode>('grid2')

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
      <div style={{ padding: '14px 14px 6px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1, fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
          Folder
        </div>
        <div style={{ display: 'flex', gap: 2 }}>
          {(
            [
              { id: 'grid1', d: 'M5 5h14v14H5z' },
              { id: 'grid2', d: 'M5 5h6v14H5zM13 5h6v14h-6z' },
              { id: 'list', d: 'M5 6h14M5 12h14M5 18h14' }
            ] as { id: ViewMode; d: string }[]
          ).map((v) => (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              title={v.id === 'grid1' ? 'Large thumbnails' : v.id === 'grid2' ? 'Thumbnail grid' : 'List'}
              style={{
                width: 26,
                height: 26,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 6,
                border: 'none',
                background: view === v.id ? 'var(--accent)' : 'var(--bg-button)',
                color: view === v.id ? '#06222b' : 'var(--text-muted)'
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d={v.d} />
              </svg>
            </button>
          ))}
        </div>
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
      <div
        style={{
          flex: 1,
          overflow: 'auto',
          padding: '0 10px 10px',
          display: view === 'list' ? 'flex' : 'grid',
          flexDirection: view === 'list' ? 'column' : undefined,
          gridTemplateColumns: view === 'grid2' ? '1fr 1fr' : view === 'grid1' ? '1fr' : undefined,
          gap: 8
        }}
      >
        {recordings.map((r) => {
          const active = selectedRecording?.id === r.id
          const badge = badgeFor(r)
          if (view === 'list') {
            return (
              <div
                key={r.id}
                role="button"
                tabIndex={0}
                onClick={() => selectRecording(r, patient.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 8px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  background: active ? 'rgba(47,163,191,.18)' : 'transparent'
                }}
              >
                <span style={{ fontSize: 9, fontWeight: 700, padding: '2px 6px', borderRadius: 4, background: badge.color, color: '#fff', flex: 'none' }}>
                  {badge.label}
                </span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.fileName}</span>
                {r.duration ? <span style={{ fontSize: 11, color: 'var(--text-muted)', flex: 'none' }}>{r.duration.toFixed(1)}s</span> : null}
              </div>
            )
          }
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
              {active ? (
                <span style={{ position: 'absolute', top: 4, right: 4, width: 18, height: 18, borderRadius: '50%', background: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <svg width="9" height="9" viewBox="0 0 24 24" fill="#06222b">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </span>
              ) : null}
              <span
                style={{
                  position: 'absolute',
                  top: 4,
                  left: 4,
                  fontSize: 9,
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: 4,
                  background: badge.color,
                  color: '#fff'
                }}
              >
                {badge.label}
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
