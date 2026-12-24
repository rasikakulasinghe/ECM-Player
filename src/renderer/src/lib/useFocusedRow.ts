import { useEffect, useRef, useState } from 'react'
import { createRowHold } from './rowHold'

/** Which row of a list is being worked in; see `createRowHold`. */
export function useFocusedRow(): { focusedId: number | null; rowFocus: (id: number) => Pick<React.HTMLAttributes<HTMLElement>, 'onFocus' | 'onBlur'> } {
  const [focusedId, setFocusedId] = useState<number | null>(null)
  const hold = useRef(createRowHold(setFocusedId)).current
  useEffect(() => {
    // After the click itself, which comes with the button going up.
    const up = (): void => void setTimeout(hold.pointerUp, 0)
    window.addEventListener('pointerdown', hold.pointerDown, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      window.removeEventListener('pointerdown', hold.pointerDown, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
    }
  }, [hold])
  return {
    focusedId,
    rowFocus: (id) => ({
      onFocus: () => hold.focus(id),
      onBlur: (e) => {
        // Another part of the same row, or another window: the row keeps it.
        if (!e.currentTarget.contains(e.relatedTarget as Node) && !e.currentTarget.contains(document.activeElement)) hold.blur()
      }
    })
  }
}
