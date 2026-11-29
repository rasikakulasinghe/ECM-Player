import { useEffect, useId, useRef, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'
import { trapTabKey } from './trapTabKey'
import { useKeepFocusWhileBusy } from './useKeepFocusWhileBusy'

interface Options {
  /** Called on Escape and backdrop click -- ignored while `busy`. */
  onClose: () => void
  /** An operation is running: block every close path (and keep focus in the panel, unless `keepFocus` says otherwise). */
  busy?: boolean
  /** Keep focus in the panel while its controls are disabled (defaults to `busy`). */
  keepFocus?: boolean
  /** Label the dialog with this text instead of the element carrying `titleId`. */
  ariaLabel?: string
  /** Focus the panel on open (default true). Pass false when the dialog focuses a child itself. */
  focusPanelOnOpen?: boolean
  /** For components that stay mounted and render nothing while closed (default true). */
  open?: boolean
}

interface ModalDialog {
  titleId: string
  backdropProps: Pick<HTMLAttributes<HTMLDivElement>, 'onMouseDown' | 'onClick'>
  panelProps: Pick<HTMLAttributes<HTMLDivElement>, 'role' | 'aria-modal' | 'aria-labelledby' | 'aria-label' | 'tabIndex' | 'onKeyDown' | 'onClick'> & {
    ref: RefObject<HTMLDivElement>
    /** Lets App.tsx's window-level Escape fallback skip a dialog that can't close right now. */
    'data-busy'?: 'true'
  }
}

/**
 * Shared modal-dialog wiring: role="dialog"/aria-modal/aria-labelledby (put
 * `id={titleId}` on the dialog's title), Tab trap, Escape and backdrop close
 * (blocked while busy), focus moved in on open and restored on close, and
 * focus kept in the panel while busy disables its controls. Call it before
 * any early `return null`, passing `open` if the component stays mounted.
 */
export function useModalDialog({ onClose, busy = false, keepFocus, focusPanelOnOpen = true, open = true, ariaLabel }: Options): ModalDialog {
  const titleId = useId()
  const ref = useRef<HTMLDivElement>(null)
  // The element to restore focus to, captured in the render where the dialog
  // opens: an autoFocus child takes focus during commit, before any effect.
  const previouslyFocusedRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  if (open && !wasOpenRef.current) previouslyFocusedRef.current = document.activeElement as HTMLElement | null
  wasOpenRef.current = open
  useEffect(() => {
    if (!open) return
    if (focusPanelOnOpen) ref.current?.focus()
    const restoreTo = previouslyFocusedRef.current
    return () => {
      // Only if that element still exists and nothing else has taken focus
      // meanwhile (e.g. a search result that navigated elsewhere).
      const active = document.activeElement
      const focusIsLoose = !active || active === document.body || !active.isConnected
      if (restoreTo?.isConnected && focusIsLoose) restoreTo.focus()
    }
    // Runs on open/close only.
  }, [open])
  useKeepFocusWhileBusy(ref, (keepFocus ?? busy) && open)
  // Close on a backdrop click only if the press also started on the backdrop
  // (a drag from inside the panel that ends outside must not close it).
  const pressOnBackdropRef = useRef(false)

  return {
    titleId,
    backdropProps: {
      onMouseDown: (e: MouseEvent<HTMLDivElement>) => {
        pressOnBackdropRef.current = e.target === e.currentTarget
        // A press on the backdrop itself keeps focus in the dialog (otherwise it lands on <body>).
        if (pressOnBackdropRef.current) e.preventDefault()
      },
      onClick: (e: MouseEvent<HTMLDivElement>) => {
        const startedHere = pressOnBackdropRef.current
        pressOnBackdropRef.current = false
        if (startedHere && e.target === e.currentTarget && !busy) onClose()
      }
    },
    panelProps: {
      ref,
      role: 'dialog',
      'aria-modal': true,
      'aria-labelledby': ariaLabel ? undefined : titleId,
      'aria-label': ariaLabel,
      'data-busy': busy ? 'true' : undefined,
      tabIndex: -1,
      onClick: (e: MouseEvent<HTMLDivElement>) => e.stopPropagation(),
      onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
        trapTabKey(e)
        if (e.key !== 'Escape') return
        // Keep App.tsx's window-level Escape handler from also acting on this press.
        e.stopPropagation()
        if (!busy) onClose()
      }
    }
  }
}
