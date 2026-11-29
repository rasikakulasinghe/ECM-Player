/** Width of a first-run tip card. */
export const CARD_W = 300
const GAP = 12

/** Where to put the card: below the target if it fits, else to its right, else its left; always on screen. */
export function placeCard(target: DOMRect, cardH: number, viewW: number, viewH: number): { top: number; left: number } {
  const clampTop = (t: number): number => Math.max(GAP, Math.min(t, viewH - cardH - GAP))
  const clampLeft = (l: number): number => Math.max(GAP, Math.min(l, viewW - CARD_W - GAP))
  if (target.bottom + GAP + cardH <= viewH - GAP) return { top: target.bottom + GAP, left: clampLeft(target.left + target.width / 2 - CARD_W / 2) }
  if (target.right + GAP + CARD_W <= viewW - GAP) return { top: clampTop(target.top), left: target.right + GAP }
  return { top: clampTop(target.top), left: clampLeft(target.left - CARD_W - GAP) }
}
