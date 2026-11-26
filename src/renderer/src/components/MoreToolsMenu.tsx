import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useAppStore } from '../state/store'
import type { StudyType } from '@shared/types'

const STUDY_TYPES: { value: StudyType; label: string }[] = [
  { value: 'ECHO', label: 'Echo' },
  { value: 'CATH', label: 'Cath' },
  { value: null, label: 'Unclassified' }
]

export default function MoreToolsMenu(): JSX.Element {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const compareOpen = useAppStore((s) => s.compareOpen)
  const toggleCompare = useAppStore((s) => s.toggleCompare)
  const loadPatients = useAppStore((s) => s.loadPatients)

  useEffect(() => {
    if (!open) return
    function onClickOutside(e: MouseEvent): void {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onClickOutside)
    return () => window.removeEventListener('mousedown', onClickOutside)
  }, [open])

  async function setStudyType(studyType: StudyType): Promise<void> {
    if (!selectedRecording) return
    await window.api.library.setStudyType(selectedRecording.id, studyType)
    await loadPatients()
    setOpen(false)
  }

  return (
    <div ref={ref} style={{ position: 'relative', flex: 'none' }}>
      <button className="btn" onClick={() => setOpen((v) => !v)} title="More tools">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
        More tools
      </button>
      {open ? (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            marginTop: 6,
            width: 220,
            background: 'var(--bg-panel)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            boxShadow: '0 12px 28px rgba(0,0,0,.45)',
            padding: 6,
            zIndex: 30,
            display: 'flex',
            flexDirection: 'column',
            gap: 2
          }}
        >
          <button
            onClick={() => {
              toggleCompare()
              setOpen(false)
            }}
            style={menuItemStyle}
          >
            {compareOpen ? '✓ Compare' : 'Compare with another file…'}
          </button>
          <div style={{ height: 1, background: 'var(--border)', margin: '4px 2px' }} />
          <div style={{ fontSize: 11, color: 'var(--text-faint)', padding: '4px 10px', textTransform: 'uppercase', letterSpacing: '.04em' }}>
            Set study type
          </div>
          {STUDY_TYPES.map((t) => (
            <button
              key={t.label}
              disabled={!selectedRecording}
              onClick={() => void setStudyType(t.value)}
              style={{ ...menuItemStyle, fontWeight: selectedRecording?.studyType === t.value ? 700 : 400 }}
            >
              {selectedRecording?.studyType === t.value ? `✓ ${t.label}` : t.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

const menuItemStyle: CSSProperties = {
  textAlign: 'left',
  padding: '8px 10px',
  borderRadius: 6,
  border: 'none',
  background: 'transparent',
  color: 'var(--text)',
  fontSize: 13.5
}
