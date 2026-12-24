import type { ConverterSourceItem, DicomIdentity } from '@shared/types'
import { readInstanceHeader, type DicomInstanceHeader } from './dicomHeader'
import { WRONG_SERIES_MESSAGE, createIdentityCheck } from './dicomIdentity'

// ND3 (a), N33: a series whose clips were recorded at different speeds gives one copy per clip, each at
// its own speed. One video has a single speed, so joining them made the later clips too fast or slow.

/** Neighbouring files of a series, by position in its file list. */
export interface SeriesClip {
  start: number
  count: number
}

/** Speeds up to 1 % apart are the same: the tags are rounded (a Frame Time of 33 ms means 30 fps). */
const sameSpeed = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(a, b) * 0.01 + 1e-9

/**
 * How a series splits, or null when it stays one video: every speed is the same, or no file has more than
 * one frame. Each multi-frame file is a clip; neighbouring single-frame files of one speed form one.
 */
export function splitClips(files: readonly Pick<DicomInstanceHeader, 'fps' | 'frames'>[]): SeriesClip[] | null {
  const speeds = files.map((f) => f.fps)
  if (files.length < 2 || sameSpeed(Math.min(...speeds), Math.max(...speeds)) || !files.some((f) => f.frames > 1)) return null
  const clips: SeriesClip[] = []
  files.forEach((file, i) => {
    const last = clips[clips.length - 1]
    const joins = last && file.frames === 1 && files[last.start].frames === 1 && sameSpeed(files[last.start].fps, file.fps)
    if (joins) last.count++
    else clips.push({ start: i, count: 1 })
  })
  return clips
}

/**
 * Reads the headers of a series' files and says how it splits (null: it doesn't). Throws when a file can't
 * be read, or isn't the queued series': the clips would then be made from the wrong disc (N35).
 */
export async function findClips(
  files: readonly string[],
  queued: DicomIdentity | undefined,
  signal?: AbortSignal,
  read: (path: string) => Promise<DicomInstanceHeader | null> = readInstanceHeader
): Promise<{ clips: SeriesClip[]; identity: DicomIdentity | undefined } | null> {
  const identity = createIdentityCheck(queued)
  const headers: DicomInstanceHeader[] = []
  for (const file of files) {
    if (signal?.aborted) throw new Error('Aborted')
    const header = await read(file)
    if (!header) throw new Error('Could not read an instance in this series.')
    if (!identity.accepts(header)) throw new Error(WRONG_SERIES_MESSAGE)
    headers.push(header)
  }
  const clips = splitClips(headers)
  return clips && { clips, identity: identity.known() }
}

/** The source items that stand for `item` once it is split; `fileCount` is the whole series'. */
export function clipItems(item: ConverterSourceItem, clips: readonly SeriesClip[], fileCount: number, identity: DicomIdentity | undefined): ConverterSourceItem[] {
  return clips.map(({ start, count }, i) => {
    const suffix = ` (clip ${i + 1} of ${clips.length})`
    return {
      ...item,
      key: `${item.key}|clip-${start}-${count}`,
      label: item.label + suffix,
      maskedLabel: item.maskedLabel === undefined ? undefined : item.maskedLabel + suffix,
      dicomFileCount: fileCount,
      dicomIdentity: identity,
      dicomClip: { seriesKey: item.key, start, count }
    }
  })
}
