import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAppStore } from '../state/store'
import { toFileUrl } from '../lib/fileUrl'
import { badgeFor } from '../lib/badge'
import type { Recording, StudyType } from '@shared/types'
import Masked from './Masked'
import { maskForDisplay } from '../lib/usePatientMask'
import { RECORDING_DRAG_TYPE } from '../lib/dragTypes'

type Kind = 'all' | 'video' | 'image'
type StudyFilter = 'all' | 'ECHO' | 'CATH'
type Layout = '1' | '2' | 'list'
type Size = 's' | 'm' | 'l'

interface PersistedView {
  layout: Layout
  size: Size
  collapsed: boolean
}

const STORAGE_KEY = 'ecm.fileListView'

const DEFAULT_VIEW: PersistedView = { layout: '2', size: 'm', collapsed: false }

function loadPersistedView(): PersistedView {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_VIEW
    const parsed = JSON.parse(raw) as Partial<PersistedView>
    const layout: Layout = parsed.layout === '1' || parsed.layout === '2' || parsed.layout === 'list' ? parsed.layout : DEFAULT_VIEW.layout
    const size: Size = parsed.size === 's' || parsed.size === 'm' || parsed.size === 'l' ? parsed.size : DEFAULT_VIEW.size
    const collapsed = typeof parsed.collapsed === 'boolean' ? parsed.collapsed : DEFAULT_VIEW.collapsed
    return { layout, size, collapsed }
  } catch {
    return DEFAULT_VIEW
  }
}

// Panel width (px) by (layout, size), per mockup lookup table.
const PANEL_WIDTH: Record<Layout, Record<Size, number>> = {
  '1': { s: 270, m: 320, l: 400 },
  '2': { s: 330, m: 430, l: 540 },
  list: { s: 300, m: 340, l: 390 }
}

function gapFor(layout: Layout, size: Size): number {
  if (layout === 'list') return 6
  return size === 's' ? 8 : 10
}

const LAYOUT_OPTIONS: { id: Layout; title: string; d: string }[] = [
  { id: '1', title: 'Single column', d: 'M5 5h14v14H5z' },
  { id: '2', title: 'Double column', d: 'M5 5h6v14H5zM13 5h6v14h-6z' },
  { id: 'list', title: 'List', d: 'M5 6h14M5 12h14M5 18h14' }
]

const SIZE_OPTIONS: { id: Size; title: string; label: string }[] = [
  { id: 's', title: 'Small icons', label: 'S' },
  { id: 'm', title: 'Medium icons', label: 'M' },
  { id: 'l', title: 'Large icons', label: 'L' }
]

const STUDY_FILTERS: { id: StudyFilter; label: string; dot?: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'ECHO', label: 'Echo', dot: 'var(--badge-echo)' },
  { id: 'CATH', label: 'Cath', dot: 'var(--badge-cath)' }
]

const KIND_FILTERS: { id: Kind; label: string; dot?: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'video', label: 'Videos', dot: 'var(--badge-video)' },
  { id: 'image', label: 'Images', dot: 'var(--badge-img)' }
]

function PillButton({
  active,
  onClick,
  title,
  children
}: {
  active: boolean
  onClick: () => void
  title: string
  children: ReactNode
}): JSX.Element {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-pressed={active}
      style={{
        width: 26,
        height: 26,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 6,
        border: active ? '2px solid var(--accent-light)' : '2px solid transparent',
        background: active ? 'var(--accent)' : 'var(--bg-button)',
        color: active ? '#06222b' : 'var(--text-muted)',
        fontSize: 11,
        fontWeight: 700
      }}
    >
      {children}
    </button>
  )
}

function FilterButton({
  active,
  onClick,
  label,
  dot
}: {
  active: boolean
  onClick: () => void
  label: string
  dot?: string
}): JSX.Element {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      style={{
        height: 28,
        padding: '0 10px',
        borderRadius: 6,
        border: active ? '1px solid var(--accent-light)' : '1px solid var(--border)',
        background: active ? 'var(--accent-bg)' : 'transparent',
        color: active ? 'var(--accent-light)' : 'var(--text-muted)',
        fontSize: 12,
        fontWeight: active ? 700 : 600,
        display: 'flex',
        alignItems: 'center',
        gap: 6
      }}
    >
      {dot ? <span style={{ width: 7, height: 7, borderRadius: '50%', background: dot, flex: 'none' }} /> : null}
      {active ? '✓ ' : null}
      {label}
    </button>
  )
}

const STUDY_TYPE_CHOICES: { value: StudyType; label: string }[] = [
  { value: 'ECHO', label: 'Echo' },
  { value: 'CATH', label: 'Cath' },
  { value: null, label: 'Unclassified' }
]

/** Right-click (or Shift+F10 / the Menu key) on a recording: set its study type. */
function StudyTypeMenu({ recording, x, y, onClose }: { recording: Recording; x: number; y: number; onClose: () => void }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const loadPatients = useAppStore((s) => s.loadPatients)
  const showToast = useAppStore((s) => s.showToast)
  const items = (): HTMLButtonElement[] => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])

  useEffect(() => {
    items()[0]?.focus()
    function onDown(e: MouseEvent): void {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [onClose])

  async function choose(studyType: StudyType): Promise<void> {
    onClose()
    try {
      await window.api.library.setStudyType(recording.id, studyType)
      await loadPatients()
    } catch (err) {
      showToast(`Could not set the study type: ${(err as Error).message}`)
    }
  }

  function onKeyDown(e: React.KeyboardEvent): void {
    const list = items()
    const i = list.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    } else if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault()
      list[i === -1 ? 0 : (i + 1) % list.length]?.focus()
    } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault()
      list[i === -1 ? list.length - 1 : (i - 1 + list.length) % list.length]?.focus()
    }
  }

  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Set study type"
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        position: 'fixed',
        top: Math.max(8, Math.min(y, window.innerHeight - 150)),
        left: Math.max(8, Math.min(x, window.innerWidth - 208)),
        width: 200,
        background: 'var(--bg-panel)',
        border: '1px solid var(--border)',
        borderRadius: 8,
        boxShadow: '0 12px 28px rgba(0,0,0,.45)',
        padding: 6,
        zIndex: 40,
        display: 'flex',
        flexDirection: 'column',
        gap: 2
      }}
    >
      <div style={{ fontSize: 11, color: 'var(--text-faint)', padding: '4px 10px', textTransform: 'uppercase', letterSpacing: '.04em' }}>Set study type</div>
      {STUDY_TYPE_CHOICES.map((t) => {
        const current = recording.studyType === t.value
        return (
          <button
            key={t.label}
            role="menuitemradio"
            aria-checked={current}
            className="menu-item"
            onClick={() => void choose(t.value)}
            style={{ fontWeight: current ? 700 : 400 }}
          >
            {current ? `✓ ${t.label}` : t.label}
          </button>
        )
      })}
    </div>
  )
}

export default function FileListPanel(): JSX.Element | null {
  const patients = useAppStore((s) => s.patients)
  const thumbVersion = useAppStore((s) => s.thumbVersion)
  const selectedPatientId = useAppStore((s) => s.selectedPatientId)
  const selectedRecording = useAppStore((s) => s.selectedRecording)
  const selectRecording = useAppStore((s) => s.selectRecording)
  const compareOpen = useAppStore((s) => s.compareOpen)
  const showToast = useAppStore((s) => s.showToast)

  const [kind, setKind] = useState<Kind>('all')
  const [studyType, setStudyType] = useState<StudyFilter>('all')
  const [view, setView] = useState<PersistedView>(() => loadPersistedView())
  // Ctrl+click two thumbnails here to open them side by side in Compare mode.
  const [multiSelect, setMultiSelect] = useState<Recording[]>([])
  // Right-click menu on a recording (set its study type); `el` gets focus back when it closes.
  const [typeMenu, setTypeMenu] = useState<{ recording: Recording; x: number; y: number; el: HTMLElement } | null>(null)
  function openTypeMenu(e: React.MouseEvent<HTMLElement>, r: Recording): void {
    e.preventDefault()
    const el = e.currentTarget
    // From the keyboard (Shift+F10 / Menu key) there is no pointer position: open at the item.
    const rect = el.getBoundingClientRect()
    const fromKeyboard = e.clientX === 0 && e.clientY === 0
    setTypeMenu({ recording: r, x: fromKeyboard ? rect.left + 8 : e.clientX, y: fromKeyboard ? rect.bottom : e.clientY, el })
  }
  const typeMenuElRef = useRef<HTMLElement | null>(null)
  typeMenuElRef.current = typeMenu?.el ?? null
  const closeTypeMenu = useMemo(
    () => (): void => {
      typeMenuElRef.current?.focus()
      setTypeMenu(null)
    },
    []
  )
  // Guide §10: drag a thumbnail onto a playlist's name (Lists panel) to add it.
  function startRecordingDrag(e: React.DragEvent, r: Recording): void {
    e.dataTransfer.setData(RECORDING_DRAG_TYPE, String(r.id))
    e.dataTransfer.effectAllowed = 'copy'
  }

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(view))
    } catch {
      // ignore storage failures (e.g. private browsing / quota)
    }
  }, [view])

  const patient = patients.find((p) => p.id === selectedPatientId)

  const allRecordings = useMemo<Recording[]>(() => {
    if (!patient) return []
    return patient.assessments.flatMap((a) => a.recordings)
  }, [patient])

  const recordings = useMemo<Recording[]>(() => {
    return allRecordings.filter((r) => {
      if (kind !== 'all' && r.kind !== kind) return false
      if (studyType !== 'all' && r.studyType !== studyType) return false
      return true
    })
  }, [allRecordings, kind, studyType])

  if (!patient) return null

  const { layout, size, collapsed } = view
  const setLayout = (layout: Layout): void => setView((v) => ({ ...v, layout }))
  const setSize = (size: Size): void => setView((v) => ({ ...v, size }))
  const setCollapsed = (collapsed: boolean): void => setView((v) => ({ ...v, collapsed }))

  const filtersActive = kind !== 'all' || studyType !== 'all'
  const clearFilters = (): void => {
    setKind('all')
    setStudyType('all')
  }

  function onThumbnailClick(e: React.MouseEvent, r: Recording): void {
    if (!e.ctrlKey && !e.metaKey) {
      setMultiSelect([])
      selectRecording(r, patient!.id)
      return
    }
    const next = multiSelect.some((m) => m.id === r.id) ? multiSelect.filter((m) => m.id !== r.id) : [...multiSelect, r].slice(-2)
    if (next.length === 2) {
      setMultiSelect([])
      // Only once the main recording actually opens (unsaved drawings may hold the switch).
      selectRecording(next[0], patient!.id, () => {
        useAppStore.getState().chooseCompareRecording(next[1])
        showToast('Opened both in Compare.')
      })
    } else {
      setMultiSelect(next)
    }
  }

  if (collapsed) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => setCollapsed(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setCollapsed(false)
          }
        }}
        title="Show file list"
        style={{
          width: 44,
          flex: 'none',
          background: 'var(--bg-panel)',
          borderLeft: '1px solid var(--border)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
          padding: '14px 0',
          cursor: 'pointer'
        }}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ color: 'var(--text-muted)' }}
        >
          <path d="M15 18l-6-6 6-6" />
        </svg>
        <span
          style={{
            writingMode: 'vertical-rl',
            transform: 'rotate(180deg)',
            fontSize: 12,
            fontWeight: 600,
            color: 'var(--text-muted)',
            letterSpacing: '.04em'
          }}
        >
          Files ({recordings.length})
        </span>
      </div>
    )
  }

  const width = PANEL_WIDTH[layout][size]
  const gap = gapFor(layout, size)

  return (
    <div data-tour="file-list" style={{ width, flex: 'none', background: 'var(--bg-panel)', borderLeft: '1px solid var(--border)', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ padding: '14px 14px 6px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1, fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>
          Folder
        </div>
        <button
          onClick={() => setCollapsed(true)}
          title="Hide file list"
          style={{
            width: 26,
            height: 26,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 6,
            border: 'none',
            background: 'var(--bg-button)',
            color: 'var(--text-muted)'
          }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 18l6-6-6-6" />
          </svg>
        </button>
      </div>

      <div style={{ padding: '0 14px 10px', display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ display: 'flex', gap: 2 }}>
          {LAYOUT_OPTIONS.map((opt) => (
            <PillButton key={opt.id} active={layout === opt.id} onClick={() => setLayout(opt.id)} title={opt.title}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <path d={opt.d} />
              </svg>
            </PillButton>
          ))}
        </div>
        <div style={{ width: 1, height: 18, background: 'var(--border)' }} />
        <div style={{ display: 'flex', gap: 2 }}>
          {SIZE_OPTIONS.map((opt) => (
            <PillButton key={opt.id} active={size === opt.id} onClick={() => setSize(opt.id)} title={opt.title}>
              {opt.label}
            </PillButton>
          ))}
        </div>
      </div>

      <div style={{ padding: '0 14px 10px', fontSize: 16, fontWeight: 600 }}>{patient.name}</div>

      <div style={{ display: 'flex', gap: 6, padding: '0 14px 8px' }}>
        {STUDY_FILTERS.map((f) => (
          <FilterButton key={f.id} active={studyType === f.id} onClick={() => setStudyType(f.id)} label={f.label} dot={f.dot} />
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6, padding: '0 14px 10px' }}>
        {KIND_FILTERS.map((f) => (
          <FilterButton key={f.id} active={kind === f.id} onClick={() => setKind(f.id)} label={f.label} dot={f.dot} />
        ))}
      </div>

      {filtersActive ? (
        <div style={{ padding: '0 14px 10px', fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span>
            Showing {recordings.length} of {allRecordings.length}
          </span>
          <span>—</span>
          <button
            onClick={clearFilters}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              color: 'var(--accent-light)',
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
              textDecoration: 'underline'
            }}
          >
            Clear filters
          </button>
        </div>
      ) : null}

      {multiSelect.length === 1 ? (
        <div style={{ padding: '0 14px 8px', fontSize: 11.5, color: 'var(--mark-green)' }}>1 selected -- Ctrl+click one more to open them in Compare.</div>
      ) : null}

      <div
        style={{
          flex: 1,
          overflow: 'auto',
          padding: '0 10px 10px',
          display: layout === 'list' ? 'flex' : 'grid',
          flexDirection: layout === 'list' ? 'column' : undefined,
          gridTemplateColumns: layout === '2' ? 'repeat(2, minmax(0,1fr))' : layout === '1' ? 'minmax(0,1fr)' : undefined,
          gap
        }}
      >
        {recordings.map((r) => {
          const active = selectedRecording?.id === r.id
          const multiSelected = multiSelect.some((m) => m.id === r.id)
          const badge = badgeFor(r)
          if (layout === 'list') {
            return (
              <div
                key={r.id}
                role="button"
                tabIndex={0}
                onClick={(e) => onThumbnailClick(e, r)}
                onContextMenu={(e) => openTypeMenu(e, r)}
                draggable
                onDragStart={(e) => startRecordingDrag(e, r)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 8px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  background: active ? 'rgba(47,163,191,.18)' : multiSelected ? 'rgba(127,224,168,.15)' : 'transparent',
                  outline: multiSelected ? '1px dashed var(--mark-green)' : 'none'
                }}
              >
                <span style={{ fontSize: 9, fontWeight: 700, padding: '2px 6px', borderRadius: 4, background: badge.color, color: '#fff', flex: 'none' }}>
                  {badge.label}
                </span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}><Masked text={r.fileName} /></span>
                {r.duration ? <span style={{ fontSize: 11, color: 'var(--text-muted)', flex: 'none' }}>{r.duration.toFixed(1)}s</span> : null}
              </div>
            )
          }
          return (
            <div
              key={r.id}
              role="button"
              tabIndex={0}
              onClick={(e) => onThumbnailClick(e, r)}
              onContextMenu={(e) => openTypeMenu(e, r)}
              draggable
              onDragStart={(e) => startRecordingDrag(e, r)}
              style={{
                borderRadius: 8,
                overflow: 'hidden',
                border: active ? '2px solid var(--accent)' : multiSelected ? '2px dashed var(--mark-green)' : '1px solid var(--border)',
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
                <img src={toFileUrl(r.thumbPath, thumbVersion)} alt={maskForDisplay(r.fileName)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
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
      {typeMenu ? <StudyTypeMenu recording={typeMenu.recording} x={typeMenu.x} y={typeMenu.y} onClose={closeTypeMenu} /> : null}
    </div>
  )
}
