import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { nextComparePick } from '../lib/fileStep'
import { cleanIpcError } from '../lib/ipcError'
import { useAppStore } from '../state/store'
import { toFileUrl } from '../lib/fileUrl'
import { captureChip, cardBadge, cardMeta, tileLabel } from '../lib/fileCard'
import type { Recording, StudyType } from '@shared/types'
import Masked from './Masked'
import { maskForDisplay, usePatientMask } from '../lib/usePatientMask'
import { activateOnKey } from '../lib/activateOnKey'
import { RECORDING_DRAG_TYPE } from '../lib/dragTypes'
import { revealScrollTop, type Span } from '../lib/revealScroll'
import { matchesFileFilters, stillListed, type KindFilter as Kind, type StudyFilter } from '../lib/fileStep'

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

/** List-card thumbnail width (px) by size; the height follows at 4:3. */
const LIST_THUMB_WIDTH: Record<Size, number> = { s: 56, m: 72, l: 96 }

const LAYOUT_OPTIONS: { id: Layout; title: string; d: string }[] = [
  { id: '1', title: 'Single column', d: 'M7 4h10v16H7z' },
  { id: '2', title: 'Double column', d: 'M3 5h8v14H3zM13 5h8v14h-8z' },
  { id: 'list', title: 'List', d: 'M4 5h5v5H4zM4 14h5v5H4zM13 7.5h7M13 16.5h7' }
]

// Three squares of growing size.
const SIZE_OPTIONS: { id: Size; title: string; d: string }[] = [
  { id: 's', title: 'Small icons', d: 'M9.5 9.5h5v5h-5z' },
  { id: 'm', title: 'Medium icons', d: 'M7.5 7.5h9v9h-9z' },
  { id: 'l', title: 'Large icons', d: 'M4.5 4.5h15v15h-15z' }
]

const STUDY_FILTERS: { id: StudyFilter; label: string; dot?: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'ECHO', label: 'Echo', dot: 'var(--badge-echo)' },
  { id: 'CATH', label: 'Cath', dot: 'var(--badge-cath)' }
]

const KIND_FILTERS: { id: Kind; label: string; dot?: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Images', dot: 'var(--badge-img)' },
  { id: 'video', label: 'Videos', dot: 'var(--text)' }
]

/** One choice in a segmented control. */
function SegButton({
  active,
  onClick,
  title,
  children
}: {
  active: boolean
  onClick: () => void
  title?: string
  children: ReactNode
}): JSX.Element {
  return (
    <button type="button" className="seg-btn" onClick={onClick} title={title} aria-label={title} aria-pressed={active}>
      {children}
    </button>
  )
}

function IconSegments<T extends string>({
  label,
  options,
  value,
  onChange
}: {
  label: string
  options: { id: T; title: string; d: string }[]
  value: T
  onChange: (id: T) => void
}): JSX.Element {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((opt) => (
        <SegButton key={opt.id} active={value === opt.id} onClick={() => onChange(opt.id)} title={opt.title}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={opt.d} />
          </svg>
        </SegButton>
      ))}
    </div>
  )
}

function FilterSegments<T extends string>({
  label,
  options,
  value,
  onChange
}: {
  label: string
  options: { id: T; label: string; dot?: string }[]
  value: T
  onChange: (id: T) => void
}): JSX.Element {
  return (
    <div className="seg seg-fill" role="group" aria-label={label}>
      {options.map((f) => (
        <SegButton key={f.id} active={value === f.id} onClick={() => onChange(f.id)}>
          {f.dot ? <span className="seg-dot" aria-hidden="true" style={{ background: f.dot }} /> : null}
          {f.label}
        </SegButton>
      ))}
    </div>
  )
}

/** The play dot on the item that is playing. */
function PlayDot(): JSX.Element {
  return (
    <span className="file-play-dot" aria-hidden="true">
      <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
        <path d="M7 5l12 7-12 7z" />
      </svg>
    </span>
  )
}

function Thumb({ recording, version }: { recording: Recording; version: number }): JSX.Element {
  return recording.thumbPath ? (
    <img src={toFileUrl(recording.thumbPath, version)} alt={maskForDisplay(recording.fileName)} draggable={false} />
  ) : (
    <span className="file-no-thumb">No preview</span>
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
  const setStudyType = useAppStore((s) => s.setStudyType)
  const showToast = useAppStore((s) => s.showToast)
  const items = (): HTMLButtonElement[] => Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [])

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
      await setStudyType(recording.id, studyType)
    } catch (err) {
      showToast(`Could not set the study type: ${cleanIpcError(err)}`)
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
          <button type="button"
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
  const showToast = useAppStore((s) => s.showToast)
  const mask = usePatientMask()

  const kind = useAppStore((s) => s.fileKindFilter)
  const studyType = useAppStore((s) => s.fileStudyFilter)
  const setKind = useAppStore((s) => s.setFileKindFilter)
  const setStudyType = useAppStore((s) => s.setFileStudyFilter)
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

  // A file picked for Compare belongs to the patient it was picked under (CR-30).
  useEffect(() => setMultiSelect([]), [selectedPatientId])
  // F98: nor does it survive a filter change -- compare must not open with a file the user can't see.
  useEffect(() => setMultiSelect([]), [kind, studyType])
  // F98: on the left the panel's edge and arrows face the other way.
  const onLeft = useAppStore((s) => s.settings.fileListPosition === 'left')
  const edge = onLeft ? { borderRight: '1px solid var(--border)' } : { borderLeft: '1px solid var(--border)' }
  // "Show" points into the window, "hide" towards the panel's own edge.
  const showArrow = onLeft ? 'M9 18l6-6-6-6' : 'M15 18l-6-6 6-6'
  const hideArrow = onLeft ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6'

  const patient = patients.find((p) => p.id === selectedPatientId)

  const allRecordings = useMemo<Recording[]>(() => {
    if (!patient) return []
    return patient.assessments.flatMap((a) => a.recordings)
  }, [patient])

  const recordings = useMemo<Recording[]>(() => {
    return allRecordings.filter((r) => matchesFileFilters(r, kind, studyType))
  }, [allRecordings, kind, studyType])
  useEffect(() => setMultiSelect((picked) => stillListed(picked, recordings)), [recordings])

  // Keep the open recording in view, with the one after it below it where both fit: auto-advance,
  // Play all and the file arrows move the selection with no click here. Also re-run on any change
  // to what the list shows (reopened, side, layout, size, filters, patient, files added or arriving).
  const listRef = useRef<HTMLDivElement>(null)
  // Where a smooth scroll still running is heading: measure from there, not from a mid-animation position.
  const scrollTargetRef = useRef<number | null>(null)
  // React 18 has no onScrollEnd prop. The list exists only while a patient is shown and the panel is open.
  const listShown = !!patient && !view.collapsed
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const done = (): void => {
      scrollTargetRef.current = null
    }
    list.addEventListener('scrollend', done)
    return () => list.removeEventListener('scrollend', done)
  }, [listShown])
  const selectedId = selectedRecording?.id ?? null
  const selectedListed = selectedId !== null && recordings.some((r) => r.id === selectedId)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const list = listRef.current
      const item = list?.querySelector<HTMLElement>('[aria-current="true"]')
      // A list that left the page (panel hidden) or already reached the target has no scroll running.
      if (!list || (scrollTargetRef.current !== null && Math.abs(list.scrollTop - scrollTargetRef.current) < 1)) scrollTargetRef.current = null
      if (!list || !item) return
      const listTop = list.getBoundingClientRect().top - list.scrollTop
      const span = (el: Element): Span => {
        const r = el.getBoundingClientRect()
        return { top: r.top - listTop, bottom: r.bottom - listTop }
      }
      const from = scrollTargetRef.current ?? list.scrollTop
      const next = item.nextElementSibling
      const top = revealScrollTop({ top: from, bottom: from + list.clientHeight }, span(item), next ? span(next) : null, 8)
      if (top === null) return
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      scrollTargetRef.current = reduce ? null : top
      list.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' })
    })
    return () => cancelAnimationFrame(frame)
  }, [selectedId, selectedListed, recordings.length, selectedPatientId, onLeft, view.layout, view.size, view.collapsed, kind, studyType])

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

  function onThumbnailClick(e: { ctrlKey: boolean; metaKey: boolean }, r: Recording): void {
    if (!e.ctrlKey && !e.metaKey) {
      setMultiSelect([])
      selectRecording(r, patient!.id)
      return
    }
    const { picked, open } = nextComparePick(multiSelect, r)
    setMultiSelect(picked)
    if (open) {
      // Only once the main recording actually opens (unsaved drawings may hold the switch).
      selectRecording(open[0], patient!.id, () => {
        useAppStore.getState().chooseCompareRecording(open[1])
        showToast('Opened both in Compare.')
      })
    }
  }

  if (collapsed) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => setCollapsed(false)}
        onKeyDown={(e) => activateOnKey(e, () => setCollapsed(false))}
        title="Show file list"
        aria-label={`Show file list (${recordings.length} files)`}
        aria-expanded={false}
        style={{
          width: 44,
          flex: 'none',
          background: 'var(--bg-panel)',
          ...edge,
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
          aria-hidden="true"
        >
          <path d={showArrow} />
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
  const visitDates = new Map(patient.assessments.map((a) => [a.id, a.date]))

  return (
    <div data-tour="file-list" style={{ width, flex: 'none', background: 'var(--bg-panel)', ...edge, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ padding: '14px 12px 10px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em' }}>Patient folder</div>
          <div title={patient.name} style={{ fontSize: 17, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {patient.name}
          </div>
        </div>
        <button type="button" className="icon-btn" onClick={() => setCollapsed(true)} title="Hide file list" aria-label="Hide file list" aria-expanded={true} style={{ flex: 'none' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={hideArrow} />
          </svg>
        </button>
      </div>

      <div style={{ padding: '0 12px 8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
        <IconSegments label="Layout" options={LAYOUT_OPTIONS} value={layout} onChange={setLayout} />
        <IconSegments label="Size" options={SIZE_OPTIONS} value={size} onChange={setSize} />
      </div>

      <div style={{ padding: '0 12px 8px' }}>
        <FilterSegments label="Study type" options={STUDY_FILTERS} value={studyType} onChange={setStudyType} />
      </div>
      <div style={{ margin: '0 12px', padding: '8px 0 10px', borderTop: '1px solid var(--border)' }}>
        <FilterSegments label="File kind" options={KIND_FILTERS} value={kind} onChange={setKind} />
      </div>

      {filtersActive ? (
        <div style={{ padding: '0 14px 10px', fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span>
            Showing {recordings.length} of {allRecordings.length}
          </span>
          <span>—</span>
          <button type="button"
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
        ref={listRef}
        style={{
          flex: 1,
          overflow: 'auto',
          padding: '2px 12px 12px',
          display: layout === 'list' ? 'flex' : 'grid',
          flexDirection: layout === 'list' ? 'column' : undefined,
          gridTemplateColumns: layout === '2' ? 'repeat(2, minmax(0,1fr))' : layout === '1' ? 'minmax(0,1fr)' : undefined,
          alignContent: 'start',
          gridAutoRows: 'max-content',
          gap
        }}
      >
        {recordings.map((r) => {
          const active = selectedRecording?.id === r.id
          const state = `${active ? ' is-playing' : ''}${multiSelect.some((m) => m.id === r.id) ? ' is-picked' : ''}`
          const badge = cardBadge(r)
          const chip = captureChip(r)
          const itemProps = {
            role: 'button',
            tabIndex: 0,
            'aria-current': active || undefined,
            onClick: (e: React.MouseEvent) => onThumbnailClick(e, r),
            onKeyDown: (e: React.KeyboardEvent) => activateOnKey(e, (key) => onThumbnailClick(key, r)),
            onContextMenu: (e: React.MouseEvent<HTMLElement>) => openTypeMenu(e, r),
            draggable: true,
            onDragStart: (e: React.DragEvent) => startRecordingDrag(e, r)
          }
          if (layout === 'list') {
            const meta = cardMeta(r, r.assessmentId !== null ? visitDates.get(r.assessmentId) : null)
            return (
              <div key={r.id} {...itemProps} className={`file-card${state}`}>
                <div className="file-card-thumb" style={{ width: LIST_THUMB_WIDTH[size] }}>
                  <Thumb recording={r} version={thumbVersion} />
                  {active ? <PlayDot /> : null}
                </div>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <span className="file-badge" style={{ background: badge.color }}>
                      {badge.label}
                    </span>
                    <span className="file-line" style={{ fontSize: 14, fontWeight: 600 }}>
                      <Masked text={r.fileName} />
                    </span>
                  </div>
                  <div className="file-line" style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    {chip ? <span className="file-chip">{chip}</span> : null}
                    {chip && meta ? ' · ' : null}
                    {meta}
                  </div>
                </div>
              </div>
            )
          }
          const label = tileLabel(r)
          return (
            <div key={r.id} {...itemProps} className={`file-tile${state}`} title={mask(r.fileName)}>
              {r.thumbPath ? (
                <Thumb recording={r} version={thumbVersion} />
              ) : (
                // N133: without a picture, the name is what tells it apart.
                <span className="file-no-thumb file-no-thumb-named">
                  No preview
                  <span className="file-no-thumb-name">
                    <Masked text={r.fileName} />
                  </span>
                </span>
              )}
              <span style={{ position: 'absolute', top: 5, left: 5, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
                <span className="file-badge" style={{ background: badge.color }}>
                  {badge.label}
                </span>
                {chip ? <span className="file-chip">{chip}</span> : null}
              </span>
              {active ? <PlayDot /> : null}
              {label ? <span className="file-tile-label">{label}</span> : null}
            </div>
          )
        })}
        {recordings.length === 0 ? <div style={{ gridColumn: '1 / -1', padding: 20, color: 'var(--text-muted)', fontSize: 13 }}>{allRecordings.length === 0 ? 'This patient has no files.' : 'No files match this filter.'}</div> : null}
      </div>
      {typeMenu ? <StudyTypeMenu recording={typeMenu.recording} x={typeMenu.x} y={typeMenu.y} onClose={closeTypeMenu} /> : null}
    </div>
  )
}
