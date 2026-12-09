import { useRef, type MouseEvent } from 'react'

/**
 * `useModalDialog`'s backdrop rule for dialogs that don't use it: close only when the press also
 * started on the backdrop (a drag from inside the panel that ends outside must not close it).
 */
export function useBackdropClose(onClose: () => void): {
  onMouseDown: (e: MouseEvent) => void
  onClick: (e: MouseEvent) => void
} {
  const pressedRef = useRef(false)
  return {
    onMouseDown: (e) => {
      pressedRef.current = e.target === e.currentTarget
      // A press on the backdrop itself keeps focus in the dialog (otherwise it lands on <body>).
      if (pressedRef.current) e.preventDefault()
    },
    onClick: (e) => {
      const startedHere = pressedRef.current
      pressedRef.current = false
      if (startedHere && e.target === e.currentTarget) onClose()
    }
  }
}
