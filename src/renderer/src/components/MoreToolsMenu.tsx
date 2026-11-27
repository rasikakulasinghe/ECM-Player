import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../state/store'
import type { StudyType } from '@shared/types'

const STUDY_TYPES: { value: StudyType; label: string }[] = [
  { value: 'ECHO', label: 'Echo' },
  { value: 'CATH', label: 'Cath' },
  { value: null, label: 'Unclassified' }
]

function menuItems(container: HTMLElement | null): HTMLButtonElement[] {
  return Array.from(container?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])
}

export default function MoreToolsMenu(): JSX.Element {
  const [open, setOpen] = useState(false)
  // Positioned via getBoundingClientRect + `position: fixed` rather than
  // `position: absolute; top: 100%`: this menu lives in Stage's toolbar
  // row, which now scrolls horizontally (`overflowX: 'auto'`) at narrow
  // widths -- an overflow:auto ancestor also computes its overflow-y as
  // 'auto' (CSS overflow spec) and would clip an absolutely-positioned
  // dropdown taller than the row. `fixed` positioning escapes that.
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const wasOpenRef = useRef(false)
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

  // Focus management: move focus into the menu on open, restore it to the
  // trigger button on close (however it closed -- Escape, outside click, or
  // picking an item).
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true
      menuItems(menuRef.current)[0]?.focus()
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false
      triggerRef.current?.focus()
    }
  }, [open])

  function onMenuKeyDown(e: React.KeyboardEvent): void {
    const items = menuItems(menuRef.current)
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    } else if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault()
      items[currentIndex === -1 ? 0 : (currentIndex + 1) % items.length]?.focus()
    } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault()
      items[currentIndex === -1 ? items.length - 1 : (currentIndex - 1 + items.length) % items.length]?.focus()
    }
  }

  async function setStudyType(studyType: StudyType): Promise<void> {
    if (!selectedRecording) return
    await window.api.library.setStudyType(selectedRecording.id, studyType)
    await loadPatients()
    setOpen(false)
  }

  return (
    <div ref={ref} style={{ position: 'relative', flex: 'none' }}>
      <button
        ref={triggerRef}
        className="btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (!open) {
            const rect = triggerRef.current?.getBoundingClientRect()
            if (rect) setMenuPos({ top: rect.bottom + 6, left: Math.max(8, rect.right - 220) })
          }
          setOpen((v) => !v)
        }}
        title="More tools"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
        More tools
      </button>
      {open && menuPos ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label="More tools"
          onKeyDown={onMenuKeyDown}
          style={{
            position: 'fixed',
            top: menuPos.top,
            left: menuPos.left,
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
            role="menuitem"
            className="menu-item"
            onClick={() => {
              toggleCompare()
              setOpen(false)
            }}
          >
            {compareOpen ? '✓ Compare' : 'Compare with another file…'}
          </button>
          <div role="separator" style={{ height: 1, background: 'var(--border)', margin: '4px 2px' }} />
          <div style={{ fontSize: 11, color: 'var(--text-faint)', padding: '4px 10px', textTransform: 'uppercase', letterSpacing: '.04em' }}>
            Set study type
          </div>
          {STUDY_TYPES.map((t) => (
            <button
              key={t.label}
              role="menuitem"
              className="menu-item"
              disabled={!selectedRecording}
              onClick={() => void setStudyType(t.value)}
              style={{ fontWeight: selectedRecording?.studyType === t.value ? 700 : 400 }}
            >
              {selectedRecording?.studyType === t.value ? `✓ ${t.label}` : t.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
