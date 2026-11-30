import type { PlayableResult, RecordingKind } from '@shared/types'

/** E-15/E-46: a picture plays as the original file -- never through the video transcode. Null for anything else. */
export function pictureShortcut(rec: { kind: RecordingKind; filePath: string }): PlayableResult | null {
  return rec.kind === 'image' ? { path: rec.filePath, transcoded: false } : null
}
