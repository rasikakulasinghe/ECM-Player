import { join } from 'node:path'
import { PATIENT_FOLDER_DESTINATION } from '@shared/types'
import type { ConverterFormat, ConverterJobOptions, ConverterJobState, ConverterSourceItem } from '@shared/types'

// Electron-free decisions of one Converter run (T6-T10), so they can be unit-tested; converter.ts wires
// them to the file system, the database and ffmpeg.

/** Guide §17 "Same as input": keep each file's type. A DICOM series becomes a playable MP4 (MKV only when asked). */
export function resolveFormat(format: ConverterFormat, item: Pick<ConverterSourceItem, 'isDicom' | 'kind'>): Exclude<ConverterFormat, 'same'> {
  if (format !== 'same') return format
  if (item.isDicom) return 'h264'
  return item.kind === 'image' ? 'png-still' : 'h264'
}

/** Why a job is skipped before it starts, or null: the lossless MKV archive is for DICOM sources only. */
export function skipReason(format: Exclude<ConverterFormat, 'same'>, item: Pick<ConverterSourceItem, 'isDicom'>): string | null {
  return format === 'lossless-mkv' && !item.isDicom ? 'Lossless archive (MKV) only applies to DICOM sources -- skipped.' : null
}

/** The encoder options a job's choices become: "De-identify copies" also strips the container's metadata. */
export function encodeOptions(opts: Pick<ConverterJobOptions, 'quality' | 'scalePercent' | 'stripAudio' | 'deIdentify'>): {
  quality: number
  scalePercent: number
  stripAudio: boolean
  stripMetadata: boolean
} {
  return { quality: opts.quality, scalePercent: opts.scalePercent, stripAudio: opts.stripAudio, stripMetadata: opts.deIdentify }
}

/**
 * The first output name for a run (T7): `<stem>`, `<stem>_2`, … in `destination`, skipping the source
 * itself, names other jobs hold or produced (`taken`, lower-cased), and anything already on disk or being
 * written (`<name>.part`) -- the default destination is the patient's own folder and ffmpeg runs with -y.
 * `nextIndex` is the suffix to try next if the name is taken again by the time the copy is renamed.
 */
export function pickOutputPath(args: {
  destination: string
  baseName: string
  ext: string
  pngSequence: boolean
  taken: ReadonlySet<string>
  exists: (path: string) => boolean
}): { outputPath: string; nextIndex: number } {
  const { destination, baseName, ext, pngSequence, taken, exists } = args
  for (let n = 1; ; n++) {
    const stem = n === 1 ? baseName : `${baseName}_${n}`
    const outputPath = pngSequence ? join(destination, stem) : join(destination, `${stem}${ext}`)
    if (!taken.has(outputPath.toLowerCase()) && !exists(outputPath) && !exists(`${outputPath}.part`)) return { outputPath, nextIndex: n + 1 }
  }
}

/**
 * Where a job's copy goes (T9, F30). `candidates` are the visit folder and the folder beside the source, in
 * that order; the first that `canWrite` (a real write probe) accepts wins. Otherwise the `Converted` folder
 * under `fallbackRoot`. `usedFallback` says which, so the job can tell the user.
 */
export function chooseDestination(candidates: readonly string[], canWrite: (dir: string) => boolean, fallbackRoot: string): { dir: string; usedFallback: boolean } {
  for (const dir of candidates) if (canWrite(dir)) return { dir, usedFallback: false }
  return { dir: join(fallbackRoot, 'Converted'), usedFallback: true }
}

/** Why the output folder can't be used, without its path: a folder's name can be a patient's. */
export function folderErrorMessage(err: unknown): string {
  const code = (err as NodeJS.ErrnoException | null)?.code
  return `Could not use the output folder${code ? ` (${code})` : ''}. Check that its drive is connected.`
}

/**
 * Makes each batch's folder. One that can't be made is not a reason to stop the others (N30): its jobs
 * report it themselves when they run. Throws only when there is no usable folder at all.
 */
export function prepareFolders(folders: readonly string[], make: (dir: string) => void): void {
  let failure: unknown
  let usable = 0
  for (const dir of folders) {
    try {
      if (dir !== PATIENT_FOLDER_DESTINATION) make(dir)
      usable++
    } catch (err) {
      failure ??= err
    }
  }
  if (usable === 0 && failure !== undefined) throw new Error(folderErrorMessage(failure))
}

/**
 * Whether a job keeps its source from being started again: its run is in flight and will go on. A canceled
 * run that is still stopping doesn't, or the new start would be dropped without a word (N46).
 */
export function holdsSource<J extends Pick<ConverterJobState, 'status'>>(job: J, inFlight: (job: J) => boolean): boolean {
  return job.status !== 'canceled' && inFlight(job)
}

/** Why a copy went to the `Converted` folder, or null when it didn't. */
export function fallbackNote(usedFallback: boolean, hadFolder: boolean): string | null {
  if (!usedFallback) return null
  return hadFolder
    ? 'The patient’s folder couldn’t be written to, so the copy was saved in the Converted folder.'
    : 'This source has no patient folder on this PC, so the copy was saved in the Converted folder.'
}

/** The key a DICOM item's files are listed under: a clip's are its series' (N33). */
export function seriesKeyOf(item: Pick<ConverterSourceItem, 'key' | 'dicomClip'>): string {
  return item.dicomClip?.seriesKey ?? item.key
}

/**
 * Which re-enqueued jobs may replace their source's row (T8). A source whose job is still in flight
 * (running, or paused/canceled but not yet stopped) is left alone -- replacing it would start a second
 * concurrent copy -- and any other row for the same source is replaced rather than duplicated. The rows of
 * a series' clips count as rows of the series (N33); `seriesOf` gives the series a queued row belongs to.
 */
export function mergeEnqueued<J extends Pick<ConverterJobState, 'sourceKey'>>(
  queue: readonly J[],
  newJobs: readonly J[],
  inFlight: (job: J) => boolean,
  seriesOf: (job: J) => string = (job) => job.sourceKey
): J[] {
  const runningKeys = new Set(queue.filter(inFlight).flatMap((j) => [j.sourceKey, seriesOf(j)]))
  const fresh = newJobs.filter((j) => !runningKeys.has(j.sourceKey))
  const freshKeys = new Set(fresh.map((j) => j.sourceKey))
  return [...queue.filter((j) => !freshKeys.has(j.sourceKey) && !freshKeys.has(seriesOf(j))), ...fresh]
}

/** The queue with a series' row replaced, in place, by its clips' rows (N33); a clip already in flight keeps its own. */
export function replaceWithClips<J extends Pick<ConverterJobState, 'sourceKey'>>(queue: readonly J[], row: J, clips: readonly J[], inFlight: (job: J) => boolean): J[] {
  const others = queue.filter((j) => j !== row)
  const running = new Set(others.filter(inFlight).map((j) => j.sourceKey))
  const fresh = clips.filter((c) => !running.has(c.sourceKey))
  const freshKeys = new Set(fresh.map((c) => c.sourceKey))
  return queue.flatMap((j) => (j === row ? fresh : freshKeys.has(j.sourceKey) ? [] : [j]))
}

/**
 * The files a job reads (T10): a DICOM series' instance files, those saved with it (the only list after a restart, N46), plus its DICOMDIR (the series map may since
 * point elsewhere while the job still reads its own root, CR-13), or the source file.
 */
export function jobReadPaths(item: Pick<ConverterSourceItem, 'key' | 'isDicom' | 'dicomRoot' | 'filePath' | 'dicomClip' | 'dicomFiles'> | undefined, seriesFiles: (key: string) => readonly string[]): string[] {
  if (!item) return []
  if (item.isDicom) return [...seriesFiles(seriesKeyOf(item)), ...(item.dicomFiles ?? []), ...(item.dicomRoot ? [join(item.dicomRoot, 'DICOMDIR')] : [])]
  return item.filePath ? [item.filePath] : []
}
