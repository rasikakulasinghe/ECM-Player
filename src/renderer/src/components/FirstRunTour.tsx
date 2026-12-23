import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { useAppStore } from '../state/store'
import { cleanIpcError } from '../lib/ipcError'
import { isTypingTarget } from '../lib/isTypingTarget'
import { CARD_W, placeCard } from '../lib/placeCard'

interface Step {
  /** `data-tour` value of the control this tip points at (always on the Player screen). */
  target: string
  title: string
  body: string
}

/** Guide §1 "First-time tips": three short tips that point at the main controls. */
const STEPS: Step[] = [
  {
    target: 'search',
    title: 'Search everything',
    body: 'Find patients, files, notes, bookmarks and playlists from here — or press Ctrl+K anywhere.'
  },
  {
    target: 'side-menu',
    title: 'Side menu',
    body: 'Search, Sources, Bookmarks, Video notes and Lists. The small number shows how many you have; click again to hide the panel.'
  },
  {
    target: 'import-export',
    title: 'Import and Export',
    body: 'Bring in a teaching set from another computer, or send your playlists — with their videos, notes and bookmarks — to one.'
  }
]

/**
 * Non-modal callouts anchored to live controls (found by `data-tour`), with
 * Next / Skip tips and Escape. Finishing or skipping turns `firstRunTips` off;
 * Settings › General "Show tips again" (`replayTips`) starts over. Hidden while
 * a modal dialog is open, and it never takes keyboard focus.
 */
export default function FirstRunTour(): JSX.Element | null {
  const firstRunTips = useAppStore((s) => s.settings.firstRunTips)
  const hasSources = useAppStore((s) => s.settings.sourceFolders.length > 0)
  const tab = useAppStore((s) => s.tab)
  const tipsReplay = useAppStore((s) => s.tipsReplay)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const showToast = useAppStore((s) => s.showToast)
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [cardH, setCardH] = useState(150)
  const cardRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const bodyId = useId()

  const active = firstRunTips && hasSources && tab === 'player'
  const step = STEPS[Math.min(index, STEPS.length - 1)]

  // Start from the first tip whenever tips are switched on or replayed.
  useEffect(() => {
    if (firstRunTips) setIndex(0)
  }, [firstRunTips, tipsReplay])

  // Follow the target (layout changes, resizes, scrolling) and notice modals opening.
  useLayoutEffect(() => {
    if (!active) return
    let frame = 0
    const update = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const el = document.querySelector(`[data-tour="${step.target}"]`)
        setRect(el ? el.getBoundingClientRect() : null)
        setModalOpen(!!document.querySelector('[role="dialog"][aria-modal="true"]'))
        if (cardRef.current) setCardH(cardRef.current.offsetHeight)
      })
    }
    update()
    const mo = new MutationObserver(update)
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'aria-modal'] })
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      cancelAnimationFrame(frame)
      mo.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [active, step.target])

  const visible = active && !!rect && !modalOpen

  function finish(): void {
    updateSettings({ firstRunTips: false }).catch((err: unknown) => showToast(`Could not save that setting: ${cleanIpcError(err) || 'unknown error'}`))
  }

  const finishRef = useRef(finish)
  finishRef.current = finish
  // Escape dismisses the tips while they're showing (not while typing in a field). F93: in the capture
  // phase, so App's window listener (registered earlier) never also acts on the same press.
  useEffect(() => {
    if (!visible) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || isTypingTarget(e.target, e.key)) return
      e.stopImmediatePropagation()
      e.stopPropagation()
      finishRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [visible])

  if (!visible || !rect) return null

  const isLast = index >= STEPS.length - 1
  const { top, left } = placeCard(rect, cardH, window.innerWidth, window.innerHeight)

  return (
    <>
      {/* Highlight ring around the control the tip is about. */}
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: rect.left - 4,
          top: rect.top - 4,
          width: rect.width + 8,
          height: rect.height + 8,
          borderRadius: 10,
          border: '2px solid var(--accent-light)',
          boxShadow: '0 0 0 4px rgba(47,163,191,.25)',
          pointerEvents: 'none',
          zIndex: 35
        }}
      />
      <div
        ref={cardRef}
        role="dialog"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        aria-live="polite"
        style={{
          position: 'fixed',
          top,
          left,
          width: CARD_W,
          zIndex: 36,
          background: 'var(--bg-panel)',
          border: '1px solid var(--accent)',
          borderRadius: 10,
          boxShadow: '0 16px 40px rgba(0,0,0,.5)',
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 8
        }}
      >
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          Tip {index + 1} of {STEPS.length}
        </div>
        <h2 id={titleId} style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
          {step.title}
        </h2>
        <div id={bodyId} style={{ fontSize: 13.5, color: 'var(--text-muted)' }}>
          {step.body}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
          <button type="button" className="btn" style={{ height: 30, padding: '0 10px', fontSize: 13 }} onClick={finish}>
            Skip tips
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ height: 30, padding: '0 12px', fontSize: 13 }}
            onClick={() => (isLast ? finish() : setIndex((i) => i + 1))}
          >
            {isLast ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </>
  )
}
