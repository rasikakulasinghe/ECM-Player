// Electron-free steps of Undo on a saved capture (T15), so the guard and the order can be tested.

export interface CaptureToDelete {
  id: number
  source: string | null | undefined
  filePath: string
  thumbPath: string | null
}

export interface CaptureDeleteDeps {
  unlink: (path: string) => Promise<void>
  /** The recording row and its file bookmarks, in one transaction (cascades to playlist items and annotations). */
  deleteRows: (recordingId: number) => void
}

/**
 * Only a saved capture can be undone -- never an original recording. The file goes first: if it can't be
 * removed (other than already gone), the row stays and the error says so. Then the rows, then the
 * thumbnail and an annotation's base picture, whose failures don't matter.
 */
export async function deleteCapture(recording: CaptureToDelete, annotationBasePath: string | null, deps: CaptureDeleteDeps): Promise<void> {
  if (recording.source !== 'capture') throw new Error('Only saved captures can be undone.')
  try {
    await deps.unlink(recording.filePath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('The picture file could not be deleted.')
  }
  deps.deleteRows(recording.id)
  if (recording.thumbPath) await deps.unlink(recording.thumbPath).catch(() => undefined)
  if (annotationBasePath) await deps.unlink(annotationBasePath).catch(() => undefined)
}
