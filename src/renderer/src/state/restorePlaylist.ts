import type { PlaylistSummary } from '@shared/types'
import { cleanIpcError } from '../lib/ipcError'

const NAMED_FAILURES = 3

/** The one message a restore ends with: what couldn't be put back, by name (the caller masks patient names). */
export function restoreSummary(name: string, failures: readonly string[]): string {
  if (failures.length === 0) return `Restored "${name}".`
  const more = failures.length - NAMED_FAILURES
  const listed = failures.slice(0, NAMED_FAILURES).join('; ') + (more > 0 ? `; and ${more} more` : '')
  return `Restored "${name}" with ${failures.length} issue${failures.length === 1 ? '' : 's'} — ${listed}`
}

/**
 * Deletes a playlist, takes it out of view, then reloads the list (N107). Rejects only when the delete
 * itself failed. A reload that fails is returned: the playlist is gone all the same, and Undo must be offered.
 */
export async function deletePlaylistThenReload(steps: { remove: () => Promise<unknown>; takeOutOfView: () => void; reload: () => Promise<unknown> }): Promise<{ reloadError: string | null }> {
  await steps.remove()
  steps.takeOutOfView()
  try {
    await steps.reload()
    return { reloadError: null }
  } catch (err) {
    return { reloadError: cleanIpcError(err) || 'unknown error' }
  }
}

/**
 * Makes the playlist again, puts its items back, then reloads the list and opens it (N107). Rejects only when
 * the playlist couldn't be made; anything after that is in `failures`, and never keeps the items from going back.
 */
export async function restorePlaylistItems(steps: {
  create: () => Promise<PlaylistSummary>
  putBack: (playlistId: number) => Promise<string[]>
  reload: () => Promise<unknown>
  open: (playlistId: number) => Promise<unknown>
}): Promise<{ failures: string[] }> {
  const { id } = await steps.create()
  const failures: string[] = []
  try {
    failures.push(...(await steps.putBack(id)))
  } catch (err) {
    failures.push(cleanIpcError(err) || 'the items could not be put back')
  }
  for (const step of [steps.reload, () => steps.open(id)]) {
    try {
      await step()
    } catch (err) {
      failures.push(cleanIpcError(err) || 'the list could not be refreshed')
    }
  }
  return { failures }
}
