/** A linked-folder result: what was added and what was skipped. */
export interface LinkResult {
  added: number
  skipped: string[]
}

/**
 * An unreadable folder comes back as "0 added" with skips rather than an error (T37): that counts as a
 * failed link, so a new playlist made for it is rolled back. An empty folder (nothing added, nothing
 * skipped) is not a failure.
 */
export function linkFailed(result: LinkResult): boolean {
  return result.added === 0 && result.skipped.length > 0
}

/** The toast after a link. */
export function describeLink(result: LinkResult): string {
  const skipped = result.skipped.length
  return `Linked folder added ${result.added} item${result.added === 1 ? '' : 's'}${skipped ? `, ${skipped} skipped` : ''}.`
}

/** The ticked recordings to insert, leaving out those the playlist holds right now (F85, T36). */
export function idsToAdd(selected: Iterable<number>, present: ReadonlySet<number>): { add: number[]; already: number[] } {
  const add: number[] = []
  const already: number[] = []
  for (const id of selected) (present.has(id) ? already : add).push(id)
  return { add, already }
}

/**
 * After an add with failures (T36): what was inserted (or was there already) is unticked and greyed out,
 * so a retry only tries the failed ones again.
 */
export function afterPartialAdd(
  selected: ReadonlySet<number>,
  inPlaylist: ReadonlySet<number>,
  nowInPlaylist: Iterable<number>
): { selected: Set<number>; inPlaylist: Set<number> } {
  const done = new Set(nowInPlaylist)
  return { selected: new Set([...selected].filter((id) => !done.has(id))), inPlaylist: new Set([...inPlaylist, ...done]) }
}
