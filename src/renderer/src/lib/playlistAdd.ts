import { linkFailed, type LinkResult } from '@shared/linkResult'

export { linkFailed, type LinkResult }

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

/** The toast after a rescan: files that could not be added are said too (N114). */
export function describeRescan(result: LinkResult): string {
  const skipped = result.skipped.length
  const found = result.added > 0 ? `Found ${result.added} new item${result.added === 1 ? '' : 's'}.` : skipped ? 'No new items were added.' : 'No new files found.'
  return skipped ? `${found} ${skipped} could not be added.` : found
}

export interface AddOutcome {
  added: number[]
  already: number[]
  failed: { id: number; err: unknown }[]
}

/**
 * Reads what the playlist holds now, then adds the rest one by one; a failure doesn't stop the others. Null when
 * it could not be read: nothing is added then, or it could go in twice (F85, N112).
 */
export async function addMissing(
  ids: Iterable<number>,
  deps: { present: () => Promise<ReadonlySet<number>>; add: (id: number) => Promise<unknown> }
): Promise<AddOutcome | null> {
  const present = await deps.present().catch(() => null)
  if (!present) return null
  const { add, already } = idsToAdd(ids, present)
  const outcome: AddOutcome = { added: [], already, failed: [] }
  for (const id of add) {
    try {
      await deps.add(id)
      outcome.added.push(id)
    } catch (err) {
      outcome.failed.push({ id, err })
    }
  }
  return outcome
}

/**
 * A new playlist holding one linked folder. When linking fails the playlist is removed again, so a retry leaves no
 * second one (NT42); `kept` tells that it could not be.
 */
export async function createLinkedPlaylist<R extends LinkResult>(deps: {
  create: () => Promise<{ id: number }>
  link: (playlistId: number) => Promise<R>
  remove: (playlistId: number) => Promise<unknown>
}): Promise<{ ok: true; id: number; result: R } | { ok: false; kept: boolean; err: unknown }> {
  let id: number
  try {
    id = (await deps.create()).id
  } catch (err) {
    return { ok: false, kept: false, err }
  }
  try {
    const result = await deps.link(id)
    if (linkFailed(result)) throw new Error(unreadable(result))
    return { ok: true, id, result }
  } catch (err) {
    const kept = await deps.remove(id).then(
      () => false,
      () => true
    )
    return { ok: false, kept, err }
  }
}

export function unreadable(result: LinkResult): string {
  return `the folder could not be read (${result.skipped.length} item${result.skipped.length === 1 ? '' : 's'} skipped)`
}
