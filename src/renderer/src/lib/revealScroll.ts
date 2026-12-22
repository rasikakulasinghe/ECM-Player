/** A vertical span in a scroll container's content coordinates (0 = top of the scrolled content). */
export interface Span {
  top: number
  bottom: number
}

/**
 * Where to scroll a list so the selected item shows, with the item after it in view too when both fit
 * (the Files panel follows the playing recording). `view` is the visible part (scrollTop to
 * scrollTop + clientHeight). Returns the new scrollTop, or null when no scroll is needed.
 * If the two don't fit together, the selected item goes to the top.
 */
export function revealScrollTop(view: Span, item: Span, next: Span | null, margin = 0): number | null {
  const height = view.bottom - view.top
  const top = item.top - margin
  const bottom = Math.max(item.bottom, next?.bottom ?? item.bottom) + margin
  if (bottom - top > height) {
    // Not enough room for both: the selected item goes to the top.
    const target = Math.max(0, top)
    return Math.abs(target - view.top) < 1 ? null : target
  }
  if (top < view.top) return Math.max(0, top)
  if (bottom > view.bottom) return Math.max(0, bottom - height)
  return null
}
