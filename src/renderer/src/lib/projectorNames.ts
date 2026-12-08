// What the projector window may show for a patient. An audience sees it, so it never shows a header
// whose Hide patient names setting differs from the current one.

/** The Stage sends the live setting with every sync; before the first one, the value read at open. */
export function projectorHidesNames(synced: boolean | undefined, atOpen: boolean | null): boolean | null {
  return synced ?? atOpen
}

/** The header to show: blank until one fetched for the current setting has arrived. */
export function visibleProjectorHeader<T>(header: { hideNames: boolean; text: T | null } | null, hideNames: boolean | null): T | null {
  return header && header.hideNames === hideNames ? header.text : null
}
