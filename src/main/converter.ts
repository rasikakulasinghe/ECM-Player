import { randomUUID } from 'node:crypto'
import { basename as basenameOf, extname, join } from 'node:path'
import { mkdirSync, readdirSync, rmSync, type Dirent } from 'node:fs'
import type { BrowserWindow } from 'electron'
import { convert } from './ffmpeg'
import { decodeSeriesToMp4 } from './dicom'
import { classify } from './mediaTypes'
import { getSetting, setSetting } from './db'
import { insertRecordingForAssessment } from './recordings'
import type { ConverterJobOptions, ConverterJobState, ConverterJobStatus, ConverterQueueState, ConverterSourceItem } from '@shared/types'

/** Recursively lists the video/image files under `folderPath` as Converter source items. */
export function listFolderMedia(folderPath: string): ConverterSourceItem[] {
  const out: ConverterSourceItem[] = []
  function walk(dir: string): void {
    let entries: Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(fullPath)
        continue
      }
      if (!entry.isFile()) continue
      const kind = classify(extname(entry.name))
      if (kind === 'other') continue
      out.push({ key: fullPath, label: entry.name, filePath: fullPath, kind, isDicom: false, assessmentId: null })
    }
  }
  walk(folderPath)
  return out
}

// In-memory batch queue -- processed sequentially in the main process so a
// long transcode never blocks the UI thread (the renderer polls/subscribes
// via `converter:progress` rather than awaiting one long IPC call). State is
// also mirrored to the settings table after every change so a Converter tab
// reopened after an app restart can offer to resume an interrupted batch.

let queue: ConverterJobState[] = []
let destinationFolder = ''
let activeOptions: ConverterJobOptions | null = null
let sourcesByKey = new Map<string, ConverterSourceItem>()
let allSources: ConverterSourceItem[] = []
let running = false
const canceledJobIds = new Set<string>()
let getWindowRef: (() => BrowserWindow | null) | null = null

// Caps the number of finished/skipped/canceled jobs kept around for the
// lifetime of the app process -- otherwise `queue` (and the
// `converter_queue_state` settings blob it's persisted into) grows without
// bound over a long session. `error`-status jobs are never pruned, so a
// failure stays visible until the user acts on it.
const RETAINED_FINISHED_JOBS = 50
const FINISHED_STATUSES = new Set<ConverterJobStatus>(['done', 'skipped', 'canceled'])

/** Drops the oldest finished/skipped/canceled jobs beyond the most recent `RETAINED_FINISHED_JOBS`. Never touches `error` jobs. */
function trimFinishedJobs(): void {
  const finished = queue.filter((j) => FINISHED_STATUSES.has(j.status))
  if (finished.length <= RETAINED_FINISHED_JOBS) return
  const toDrop = new Set(finished.slice(0, finished.length - RETAINED_FINISHED_JOBS).map((j) => j.id))
  queue = queue.filter((j) => !toDrop.has(j.id))
}

/** Rebuilds `sourcesByKey`/`allSources` to match whatever's actually still in `queue` after trimming. */
function pruneSourcesNotInQueue(): void {
  const activeKeys = new Set(queue.map((j) => j.sourceKey))
  for (const key of Array.from(sourcesByKey.keys())) {
    if (!activeKeys.has(key)) sourcesByKey.delete(key)
  }
  allSources = Array.from(sourcesByKey.values())
}

function persistQueueState(): void {
  if (!destinationFolder || !activeOptions) {
    setSetting('converter_queue_state', '')
    return
  }
  const state: ConverterQueueState = { destinationFolder, options: activeOptions, jobs: queue, sources: allSources }
  setSetting('converter_queue_state', JSON.stringify(state))
}

export function getQueueState(): ConverterQueueState | null {
  const raw = getSetting('converter_queue_state')
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as ConverterQueueState
    // Only worth surfacing as a "resume" banner if something didn't finish.
    if (parsed.jobs.every((j) => j.status === 'done' || j.status === 'skipped' || j.status === 'canceled')) return null
    return parsed
  } catch {
    return null
  }
}

export function clearQueueState(): void {
  setSetting('converter_queue_state', '')
}

function emitProgress(): void {
  getWindowRef?.()?.webContents.send('converter:progress', queue)
  persistQueueState()
}

function outputExtensionFor(format: ConverterJobOptions['format']): string {
  if (format === 'png-still') return '.png'
  if (format === 'png-sequence') return ''
  return '.mp4'
}

function slug(name: string): string {
  return name.trim().replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, '_') || 'file'
}

async function materializeSource(item: ConverterSourceItem, job: ConverterJobState): Promise<string> {
  if (!item.isDicom) {
    if (!item.filePath) throw new Error('No source file.')
    return item.filePath
  }
  const tmpPath = join(destinationFolder, `.dicom-intermediate-${job.id}.mp4`)
  const result = await decodeSeriesToMp4(item.key, tmpPath)
  if ('error' in result) throw new Error(result.error)
  return result.path
}

async function runJob(item: ConverterSourceItem, job: ConverterJobState, opts: ConverterJobOptions): Promise<void> {
  if (opts.format === 'dicom-jpegls' && !item.isDicom) {
    job.status = 'skipped'
    job.message = 'Lossless archive (DICOM JPEG-LS) only applies to DICOM sources -- skipped.'
    emitProgress()
    return
  }

  job.status = 'running'
  job.progressPct = 5
  emitProgress()

  // Only set for a DICOM source -- `materializeSource` writes this
  // intermediate into the destination folder for `convert()` to read, and it
  // must not linger there afterwards, whatever happens next.
  const dicomIntermediatePath = item.isDicom ? join(destinationFolder, `.dicom-intermediate-${job.id}.mp4`) : null
  function cleanupIntermediate(): void {
    if (!dicomIntermediatePath) return
    try {
      rmSync(dicomIntermediatePath, { force: true })
    } catch {
      // best-effort cleanup
    }
  }

  let sourcePath: string
  try {
    sourcePath = await materializeSource(item, job)
  } catch (err) {
    job.status = 'error'
    job.message = (err as Error).message
    cleanupIntermediate()
    emitProgress()
    return
  }

  if (canceledJobIds.has(job.id)) {
    job.status = 'canceled'
    cleanupIntermediate()
    emitProgress()
    return
  }

  const baseName = slug(item.label.replace(extname(item.label), ''))
  const ext = outputExtensionFor(opts.format)
  const outputPath = opts.format === 'png-sequence' ? join(destinationFolder, baseName) : join(destinationFolder, `${baseName}${ext}`)

  try {
    job.progressPct = 40
    emitProgress()
    const result = await convert(sourcePath, outputPath, {
      format: opts.format,
      quality: opts.quality,
      scalePercent: opts.scalePercent,
      stripAudio: opts.stripAudio,
      stripMetadata: opts.deIdentify
    })
    job.status = 'done'
    job.progressPct = 100
    job.outputPath = result.outputPath

    // Re-link the converted copy into the library next to its source, when
    // the source came from a known patient (Patient/Playlist pick) and the
    // format produced one playable file -- a PNG sequence is a folder of many
    // frames, not a single recording, so it's left on disk only.
    if (item.assessmentId !== null && opts.format !== 'png-sequence') {
      try {
        const kind = opts.format === 'png-still' ? 'image' : 'video'
        const recording = await insertRecordingForAssessment(item.assessmentId, result.outputPath, basenameOf(result.outputPath), kind)
        job.outputRecordingId = recording.id
      } catch (err) {
        // Conversion itself succeeded -- a library-link failure shouldn't flip the job to 'error'.
        job.message = `Converted, but could not be linked into the library: ${(err as Error).message}`
      }
    }
  } catch (err) {
    job.status = 'error'
    job.message = (err as Error).message
  } finally {
    cleanupIntermediate()
  }
  emitProgress()
}

async function processQueue(): Promise<void> {
  if (running) return
  running = true
  try {
    for (;;) {
      const next = queue.find((j) => j.status === 'queued')
      if (!next) break
      const source = sourcesByKey.get(next.sourceKey)
      if (!source || !activeOptions) {
        next.status = 'error'
        next.message = 'Source no longer available.'
        emitProgress()
        continue
      }
      await runJob(source, next, activeOptions)
    }
  } finally {
    running = false
  }
}

export function enqueue(
  getWindow: () => BrowserWindow | null,
  sources: ConverterSourceItem[],
  destination: string,
  jobOptions: ConverterJobOptions
): ConverterJobState[] {
  getWindowRef = getWindow
  destinationFolder = destination
  activeOptions = jobOptions
  mkdirSync(destination, { recursive: true })

  const newJobs: ConverterJobState[] = sources.map((s) => ({
    id: randomUUID(),
    sourceLabel: s.label,
    sourceKey: s.key,
    status: 'queued',
    progressPct: 0,
    outputPath: null,
    outputRecordingId: null,
    message: null
  }))
  for (const s of sources) sourcesByKey.set(s.key, s)
  // A source being re-enqueued (e.g. resuming an interrupted batch) replaces
  // its stale queue row instead of appending a second one alongside it.
  const newKeys = new Set(newJobs.map((j) => j.sourceKey))
  queue = [...queue.filter((j) => !newKeys.has(j.sourceKey)), ...newJobs]

  trimFinishedJobs()
  pruneSourcesNotInQueue()
  persistQueueState()

  void processQueue()
  return queue
}

export function cancelJob(jobId: string): void {
  canceledJobIds.add(jobId)
  const job = queue.find((j) => j.id === jobId)
  if (job && job.status === 'queued') {
    job.status = 'canceled'
    emitProgress()
  }
}
