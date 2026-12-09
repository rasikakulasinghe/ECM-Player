import type { PlaylistItemNode } from '@shared/types'
import { cleanIpcError } from '../lib/ipcError'

// Plain create/add calls that don't reload or toast per item (CR-52): the caller refreshes once at the end.
export interface RestoreActions {
  addGroup: (playlistId: number, parentGroupId: number | null, name: string) => Promise<PlaylistItemNode>
  addLinkedFolder: (playlistId: number, parentGroupId: number | null, folderPath?: string) => Promise<{ skipped: string[] } | void>
  addRecordingToPlaylist: (playlistId: number, recordingId: number, parentGroupId: number | null) => Promise<void>
}

/**
 * Recreates a `PlaylistDetail` snapshot's item tree under `playlistId`,
 * depth-first in original position order, using only the existing
 * create/add calls (no bulk-restore IPC path). A `linked_folder`
 * item is restored by re-linking its `folderPath` -- that rescans disk and
 * recreates any nested auto-discovered subfolders itself, so its `children`
 * are never walked directly. Best-effort: a failure on one item is recorded
 * in `failures` and the rest still get a chance.
 */
export async function restorePlaylistItems(
  items: PlaylistItemNode[],
  playlistId: number,
  parentGroupId: number | null,
  actions: RestoreActions,
  failures: string[]
): Promise<void> {
  const sorted = [...items].sort((a, b) => a.position - b.position)
  for (const item of sorted) {
    try {
      if (item.kind === 'recording') {
        if (item.recording) await actions.addRecordingToPlaylist(playlistId, item.recording.id, parentGroupId)
        else failures.push(`Skipped a recording item (id ${item.id}) -- its recording no longer exists.`)
      } else if (item.kind === 'group') {
        const group = await actions.addGroup(playlistId, parentGroupId, item.name ?? 'Group')
        await restorePlaylistItems(item.children, playlistId, group.id, actions, failures)
      } else if (item.kind === 'linked_folder') {
        if (item.folderPath) {
          const result = await actions.addLinkedFolder(playlistId, parentGroupId, item.folderPath)
          if (result) failures.push(...result.skipped)
        } else failures.push(`Skipped a linked folder item (id ${item.id}) -- it has no folder path.`)
      } else {
        failures.push(`Skipped an item of unknown kind (id ${(item as { id: number }).id}).`)
      }
    } catch (err) {
      const label = (item.kind === 'recording' ? item.recording?.fileName : item.kind === 'group' ? item.name : item.folderPath) || `item ${item.id}`
      failures.push(`${label}: ${cleanIpcError(err)}`)
    }
  }
}

const NAMED_FAILURES = 3

/** The one message a restore ends with: what couldn't be put back, by name (the caller masks patient names). */
export function restoreSummary(name: string, failures: readonly string[]): string {
  if (failures.length === 0) return `Restored "${name}".`
  const more = failures.length - NAMED_FAILURES
  const listed = failures.slice(0, NAMED_FAILURES).join('; ') + (more > 0 ? `; and ${more} more` : '')
  return `Restored "${name}" with ${failures.length} issue${failures.length === 1 ? '' : 's'} — ${listed}`
}
