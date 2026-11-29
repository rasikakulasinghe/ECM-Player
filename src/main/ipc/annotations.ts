import { ipcMain } from 'electron'
import { getAnnotation, updateAnnotationShapes } from '../annotations'
import type { Annotation } from '@shared/types'

// No `annotations:create` -- per AD-10 an annotation is only ever created
// inside `library:saveAnnotatedFrame`, alongside the picture it belongs to.
export function registerAnnotationsHandlers(): void {
  ipcMain.handle('annotations:get', (_event, recordingId: number): Annotation | null => getAnnotation(recordingId))

  ipcMain.handle(
    'annotations:update',
    (_event, recordingId: number, shapesJson: string): Annotation | null =>
      updateAnnotationShapes(recordingId, shapesJson)
  )
}
