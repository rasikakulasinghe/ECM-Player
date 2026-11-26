import { useEffect, useState } from 'react'
import { toFileUrl } from './lib/fileUrl'
import { badgeFor } from './lib/badge'
import type { PatientTreeNode, Recording } from '@shared/types'

function findPatientName(patients: PatientTreeNode[], recordingId: number): string | null {
  for (const p of patients) {
    for (const a of p.assessments) {
      if (a.recordings.some((r) => r.id === recordingId)) return p.name
    }
  }
  return null
}

/** A second, chrome-light window for showing the current recording large on a projector or second monitor. */
export default function ProjectorWindow({ recordingId }: { recordingId: number }): JSX.Element {
  const [recording, setRecording] = useState<Recording | null>(null)
  const [patientName, setPatientName] = useState<string | null>(null)
  const [path, setPath] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      const [rec, patients] = await Promise.all([window.api.library.getRecording(recordingId), window.api.library.getPatientTree()])
      setRecording(rec)
      setPatientName(findPatientName(patients, recordingId))
      const result = await window.api.playback.ensurePlayable(recordingId)
      setPath(result.path)
    })()
  }, [recordingId])

  const badge = recording ? badgeFor(recording) : null
  const found = recording ? { recording, patientName: patientName ?? 'Linked file' } : null

  return (
    <div style={{ height: '100vh', width: '100vw', background: '#000', display: 'flex', flexDirection: 'column', color: 'var(--text)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', background: 'var(--bg-titlebar)' }}>
        {badge ? (
          <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: badge.color, color: '#fff' }}>{badge.label}</span>
        ) : null}
        <span style={{ fontSize: 15, fontWeight: 600 }}>{found?.patientName ?? 'Projector'}</span>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{found?.recording.fileName ?? ''}</span>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12, color: 'var(--text-faint)' }}>ECM Player — Projector</span>
      </div>
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 0 }}>
        {path && found?.recording.kind === 'image' ? (
          <img src={toFileUrl(path)} alt={found.recording.fileName} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
        ) : path ? (
          <video src={toFileUrl(path)} controls loop style={{ maxWidth: '100%', maxHeight: '100%' }} />
        ) : (
          <div style={{ color: 'var(--text-muted)' }}>Loading…</div>
        )}
      </div>
    </div>
  )
}
