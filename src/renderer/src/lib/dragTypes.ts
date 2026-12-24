/** dataTransfer type for dragging a library recording (file list thumbnail) onto a playlist. */
export const RECORDING_DRAG_TYPE = 'application/x-ecm-recording-id'

/** dataTransfer type for dragging a playlist item within its playlist (F87: a foreign text drop can't move anything). */
export const PLAYLIST_ITEM_DRAG_TYPE = 'application/x-ecm-playlist-item-id'

/** The playlist item id a drop carries, or null when it carries none (another app's drag, a file). */
export function draggedPlaylistItemId(read: (type: string) => string): number | null {
  return draggedId(read(PLAYLIST_ITEM_DRAG_TYPE))
}

/** The recording id a dropped thumbnail carries, or null. */
export function draggedRecordingId(read: (type: string) => string): number | null {
  return draggedId(read(RECORDING_DRAG_TYPE))
}

function draggedId(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) ? id : null
}
