// Guide §7: the one toolbar above both compare pictures, and each picture's header.
import type { ReactNode } from 'react'
import type { Recording } from '@shared/types'
import { patientIdForRecording, useAppStore } from '../state/store'
import { cardBadge } from '../lib/fileCard'
import { usePatientMask } from '../lib/usePatientMask'

function Icon({ d }: { d: string }): JSX.Element {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

const LINKED_PATH = 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'
const UNLINKED_PATH = 'M10 14a4 4 0 0 0 5.7 0l1-1M14 10a4 4 0 0 0-5.7 0l-1 1M4 4l16 16'

interface CompareToolbarProps {
  linked: boolean
  /** A recording is on the right side (Linked and Swap need one). */
  hasRight: boolean
  /** "Offset +0.00 s" while linked, else which side is active. */
  status: string
  onToggleLink: () => void
  onSwap: () => void
  /** A recording is on the left (the magnifier and Draw need one). */
  hasLeft: boolean
  zoomOn: boolean
  onZoom: () => void
  /** The brightness / contrast button with its popover (owned by the stage). */
  brightness: ReactNode
  drawOn: boolean
  onDraw: () => void
  canCapture: boolean
  onCapture: () => void
  canCaptureBoth: boolean
  onCaptureBoth: () => void
  onClose: () => void
}

export default function CompareToolbar(props: CompareToolbarProps): JSX.Element {
  const { linked, hasRight, status, hasLeft, zoomOn, drawOn } = props
  return (
    <div className="cmp-toolbar" role="toolbar" aria-label="Compare">
      <button
        type="button"
        className="cmp-btn"
        aria-pressed={linked}
        disabled={!hasRight}
        onClick={props.onToggleLink}
        title={linked ? 'Linked: one Play runs both, keeping the time gap (L unlinks)' : 'Unlinked: each side has its own play bar (L links)'}
      >
        <Icon d={linked ? LINKED_PATH : UNLINKED_PATH} />
        {linked ? 'Linked' : 'Unlinked'}
      </button>
      <button type="button" className="cmp-btn" disabled={!hasRight} onClick={props.onSwap} title="Swap left and right">
        <Icon d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />
        Swap
      </button>
      <div className="cmp-status" role="status">
        {status}
      </div>
      <button type="button" className="cmp-btn" disabled={!hasLeft} aria-pressed={zoomOn} onClick={props.onZoom} title="Zoom the active side (Z)" aria-label="Zoom (Z)">
        <Icon d="M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M20 20l-4.9-4.9" />
      </button>
      {props.brightness}
      <button type="button" className="cmp-btn" disabled={!hasLeft} aria-pressed={drawOn} onClick={props.onDraw} title="Draw on the active side (D)">
        <Icon d="M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3" />
        Draw
      </button>
      <button type="button" className="cmp-btn" disabled={!props.canCapture} onClick={props.onCapture} title="Save the active side's frame (C)" aria-label="Save the active side's frame (C)">
        <Icon d="M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7" />C
      </button>
      <button type="button" className="cmp-btn" disabled={!props.canCaptureBoth} onClick={props.onCaptureBoth} title="Save both sides as one picture (Shift+C)" aria-label="Save both sides as one picture (Shift+C)">
        <Icon d="M3 6h8v12H3zM13 6h8v12h-8z" />
        Both
      </button>
      <button type="button" className="cmp-btn" onClick={props.onClose} title="Close compare (Esc or Ctrl+D)">
        <span aria-hidden="true">✕</span> Close compare
      </button>
    </div>
  )
}

interface ComparePaneHeaderProps {
  recording: Recording | null
  side: 'Left' | 'Right'
  /** The "Active" chip: the side your keys act on, while the sides are unlinked. */
  active: boolean
  /** Shows the "pick a different recording" button. */
  onChange?: () => void
}

/** A compare side's header: badge, "file name · patient", Active, Left / Right. */
export function ComparePaneHeader({ recording, side, active, onChange }: ComparePaneHeaderProps): JSX.Element {
  const mask = usePatientMask()
  // The displayed tree, whose names are already hidden while Hide patient names is on.
  const patients = useAppStore((s) => s.patients)
  const borrowed = useAppStore((s) => s.compareBorrowed.some((b) => b.recordingId === recording?.id))
  const patientId = recording ? patientIdForRecording(patients, recording) : null
  const shownPatient = borrowed ? 'On this PC' : patients.find((p) => p.id === patientId)?.name
  const label = recording ? mask([mask(recording.fileName), shownPatient].filter(Boolean).join(' · ')) : 'No recording'
  const badge = recording ? cardBadge(recording) : null
  return (
    <div className="cmp-pane-header">
      {badge ? (
        <span className="file-badge" style={{ background: badge.color, padding: '3px 7px', fontSize: 11 }}>
          {badge.label}
        </span>
      ) : null}
      <span className="file-line" title={label} style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>
        {label}
      </span>
      {active ? <span style={{ flex: 'none', padding: '2px 8px', borderRadius: 10, background: '#1f7f99', color: '#fff', fontSize: 12, fontWeight: 700 }}>Active</span> : null}
      {onChange ? (
        <button
          type="button"
          className="cmp-btn"
          style={{ height: 28, minWidth: 30, padding: 0, flex: 'none' }}
          title="Pick a different recording for the right side"
          aria-label="Pick a different recording for the right side"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onChange}
        >
          <Icon d="M4 7h13l-3-3M20 17H7l3 3" />
        </button>
      ) : null}
      <span style={{ flex: 'none', fontSize: 12, color: 'var(--text-faint)' }}>{side}</span>
    </div>
  )
}
