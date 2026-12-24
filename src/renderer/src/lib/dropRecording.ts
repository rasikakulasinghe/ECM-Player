import { flattenRecordings, useAppStore } from '../state/store'
import { cleanIpcError } from './ipcError'
import { maskForDisplay } from './usePatientMask'

/** A thumbnail dropped on a playlist or on one of its groups. `name` is what it was dropped on. */
export async function addDroppedRecording(recordingId: number, playlistId: number, groupId: number | null, name: string): Promise<void> {
  const { showToast, addRecordingToPlaylist } = useAppStore.getState()
  try {
    // Dropping the same thumbnail twice shouldn't quietly add a second copy.
    const detail = await window.api.playlists.getTree(playlistId)
    if (flattenRecordings(detail.items).some((r) => r.id === recordingId)) {
      showToast(groupId === null ? `Already in "${maskForDisplay(name)}".` : 'Already in this playlist.')
      return
    }
    await addRecordingToPlaylist(playlistId, recordingId, groupId)
    showToast(`Added to "${maskForDisplay(name)}".`)
  } catch (err) {
    showToast(`Could not add it: ${cleanIpcError(err) || 'unknown error'}`)
  }
}
