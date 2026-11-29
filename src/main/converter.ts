import { randomUUID } from 'node:crypto'
import { basename as basenameOf, dirname, extname, join } from 'node:path'
import { accessSync, constants as fsConstants, existsSync, mkdirSync, readdirSync, rmSync, type Dirent } from 'node:fs'
import { app, type BrowserWindow } from 'electron'
import { convert, listEncoders } from './ffmpeg'
import { decodeSeriesToMp4 } from './dicom'
import { classify } from './mediaTypes'
import { getDb, getSetting, setSetting } from './db'
import { insertRecordingForAssessment } from './recordings'
import { PATIENT_FOLDER_DESTINATION } from '@shared/types'
import type { ConverterFormat, ConverterJobOptions, ConverterJobState, ConverterQueueState, ConverterSourceItem } from '@shared/types'
import { retainRecentFinishedJobs } from './converterRetention'
import { maxConcurrentJobs } from './converterSchedule'
import { availableParallelism } from 'node:os'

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

// In-memory batch queue -- processed in the main process (up to the AD-11
// concurrency limit, see processQueue) so a long transcode never blocks the UI thread (the renderer polls/subscribes
// via `converter:progress` rather than awaiting one long IPC call). State is
// also mirrored to the settings table after every change so a Converter tab
// reopened after an app restart can offer to resume an interrupted batch.

let queue: ConverterJobState[] = []
let destinationFolder = ''
let activeOptions: ConverterJobOptions | null = null
let sourcesByKey = new Map<string, ConverterSourceItem>()
let allSources: ConverterSourceItem[] = []
// Jobs currently being processed by runJob (AD-11 allows more than one).
let inFlight = 0
// Output paths (lower-cased: Windows paths are case-insensitive) being written by in-flight jobs.
const outputsInUse = new Set<string>()
// AD-11: injected by the IPC layer (keeps this module free of Electron window
// state); read only when the scheduler is about to start a job.
let isProjectorOpen: () => boolean = () => false

/** Wires the projector query; call `kickQueue` when the projector closes so a freed slot fills. */
export function configureScheduler(deps: { isProjectorOpen: () => boolean }): void {
  isProjectorOpen = deps.isProjectorOpen
}

/** Re-checks the scheduler (e.g. after the projector closed) -- may start a waiting job. */
export function kickQueue(): void {
  processQueue()
}
const canceledJobIds = new Set<string>()
// Jobs the user paused while running: their abort means "back to paused", not "canceled".
const pausedJobIds = new Set<string>()
// AbortControllers of running jobs, so cancel / pause can stop ffmpeg mid-transcode.
const runningAborts = new Map<string, AbortController>()
// Jobs whose run is still unwinding (abort sent, ffmpeg/decoder not yet exited).
const unwinding = new Set<string>()
// Resumed while still unwinding: requeue once the old run has actually stopped.
const resumeWhenStopped = new Set<string>()

/** The live queue (Open copy / Show in folder check paths against it). */
export function currentJobs(): readonly ConverterJobState[] {
  return queue
}
let getWindowRef: (() => BrowserWindow | null) | null = null

/** Keeps `queue` (and its persisted `converter_queue_state` blob) from growing without bound -- see `retainRecentFinishedJobs`. */
function trimFinishedJobs(): void {
  queue = retainRecentFinishedJobs(queue)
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

async function materializeSource(item: ConverterSourceItem, job: ConverterJobState, destination: string): Promise<string> {
  if (!item.isDicom) {
    if (!item.filePath) throw new Error('No source file.')
    return item.filePath
  }
  const tmpPath = join(scratchDir(), `.dicom-intermediate-${job.id}.mp4`)
  const result = await decodeSeriesToMp4(item.key, tmpPath)
  if ('error' in result) throw new Error(result.error)
  return result.path
}

/** Guide §17 "Same as input": keep each file's type. */
async function resolveFormat(format: ConverterFormat, item: ConverterSourceItem): Promise<Exclude<ConverterFormat, 'same'>> {
  if (format !== 'same') return format
  // A DICOM series becomes a playable MP4 (the JPEG-LS path isn't a real DICOM file yet).
  if (item.isDicom) return 'h264'
  return item.kind === 'image' ? 'png-still' : 'h264'
}

/**
 * Where this job's copy goes. With the default `PATIENT_FOLDER_DESTINATION`
 * (guide §17: "By default they go into the patient's own folder"), that's the
 * source's visit folder, else the folder beside the source file; a DICOM disc
 * or other unwritable place falls back to `<data folder>/Converted`.
 */
function destinationForJob(item: ConverterSourceItem, chosen: string): string {
  if (chosen !== PATIENT_FOLDER_DESTINATION) return chosen
  const candidates: string[] = []
  if (item.assessmentId !== null) {
    const row = getDb().prepare('SELECT folder_path FROM assessments WHERE id = ?').get(item.assessmentId) as { folder_path: string } | undefined
    if (row) candidates.push(row.folder_path)
  }
  if (!item.isDicom && item.filePath) candidates.push(dirname(item.filePath))
  for (const dir of candidates) {
    try {
      accessSync(dir, fsConstants.W_OK)
      return dir
    } catch {
      // Read-only (e.g. a CD) or gone -- try the next place.
    }
  }
  const root = getSetting('root_folder')
  return join(root ?? app.getPath('userData'), 'Converted')
}

/** Converter scratch space (DICOM intermediates) -- never inside a patient folder a scan could pick up. */
function scratchDir(): string {
  const dir = join(app.getPath('temp'), 'ecm-player-converter')
  mkdirSync(dir, { recursive: true })
  return dir
}

async function runJob(item: ConverterSourceItem, job: ConverterJobState, requested: ConverterJobOptions): Promise<void> {
  const opts = { ...requested, format: await resolveFormat(requested.format, item) }
  if (opts.format === 'dicom-jpegls' && !item.isDicom) {
    job.status = 'skipped'
    job.message = 'Lossless archive (DICOM JPEG-LS) only applies to DICOM sources -- skipped.'
    emitProgress()
    return
  }

  job.status = 'running'
  job.progressPct = 5
  // Captured now: a later batch may change the module-level destination while this job runs.
  const destination = destinationForJob(item, destinationFolder)
  const usedFallback = destinationFolder === PATIENT_FOLDER_DESTINATION && /[\\/]Converted$/.test(destination)
  try {
    mkdirSync(destination, { recursive: true })
  } catch (err) {
    job.status = 'error'
    job.message = `Could not use the output folder: ${(err as Error).message}`
    emitProgress()
    return
  }
  emitProgress()

  // Only set for a DICOM source -- `materializeSource` writes this
  // intermediate into the destination folder for `convert()` to read, and it
  // must not linger there afterwards, whatever happens next.
  const dicomIntermediatePath = item.isDicom ? join(scratchDir(), `.dicom-intermediate-${job.id}.mp4`) : null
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
    sourcePath = await materializeSource(item, job, destination)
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
  // Paused while the source was being prepared (e.g. a DICOM decode, which can't be aborted).
  if (pausedJobIds.delete(job.id)) {
    job.status = 'paused'
    job.progressPct = 0
    cleanupIntermediate()
    emitProgress()
    return
  }

  const baseName = slug(item.label.replace(extname(item.label), ''))
  const ext = outputExtensionFor(opts.format)
  // Same-named sources in the queue must not share an output (AD-11 runs them
  // concurrently): suffix _2, _3, ... against paths in use by running jobs or
  // already produced by other jobs in this queue, so names don't depend on timing.
  // Never the source itself, nor any file already on disk: the default
  // destination is the patient's own folder, and ffmpeg runs with -y.
  const taken = new Set([...outputsInUse, ...queue.filter((j) => j !== job && j.outputPath).map((j) => j.outputPath!.toLowerCase())])
  if (item.filePath) taken.add(item.filePath.toLowerCase())
  let n = 1
  let outputPath = ''
  do {
    const stem = n === 1 ? baseName : `${baseName}_${n}`
    outputPath = opts.format === 'png-sequence' ? join(destination, stem) : join(destination, `${stem}${ext}`)
    n++
  } while (taken.has(outputPath.toLowerCase()) || existsSync(outputPath))
  outputsInUse.add(outputPath.toLowerCase())

  try {
    job.progressPct = 40
    emitProgress()
    const abort = new AbortController()
    runningAborts.set(job.id, abort)
    const result = await convert(sourcePath, outputPath, {
      signal: abort.signal,
      format: opts.format,
      quality: opts.quality,
      scalePercent: opts.scalePercent,
      stripAudio: opts.stripAudio,
      stripMetadata: opts.deIdentify
    })
    job.status = 'done'
    job.progressPct = 100
    job.outputPath = result.outputPath
    if (usedFallback) job.message = 'The patient’s folder couldn’t be written to, so the copy was saved in the Converted folder.'

    // Re-link the converted copy into the library next to its source, when
    // the source came from a known patient (Patient/Playlist pick) and the
    // format produced one playable file -- a PNG sequence is a folder of many
    // frames, not a single recording, so it's left on disk only.
    if (item.assessmentId !== null && opts.format !== 'png-sequence') {
      try {
        const kind = opts.format === 'png-still' ? 'image' : 'video'
        const recording = await insertRecordingForAssessment(item.assessmentId, result.outputPath, basenameOf(result.outputPath), kind, 'converted')
        job.outputRecordingId = recording.id
      } catch (err) {
        // Conversion itself succeeded -- a library-link failure shouldn't flip the job to 'error'.
        job.message = `Converted, but could not be linked into the library: ${(err as Error).message}`
      }
    }
  } catch (err) {
    if (pausedJobIds.delete(job.id) || canceledJobIds.has(job.id)) {
      // Stopped by the user: drop the half-written copy.
      try {
        rmSync(outputPath, { force: true, recursive: true })
      } catch {
        // Best effort.
      }
      job.status = canceledJobIds.has(job.id) ? 'canceled' : 'paused'
      job.progressPct = 0
      job.message = null
    } else {
      job.status = 'error'
      job.message = (err as Error).message
    }
  } finally {
    runningAborts.delete(job.id)
    outputsInUse.delete(outputPath.toLowerCase())
    cleanupIntermediate()
    // Whatever happened (incl. finishing just before an abort landed), this run's flags are spent.
    pausedJobIds.delete(job.id)
    canceledJobIds.delete(job.id)
    unwinding.delete(job.id)
    if (job.status === 'paused' && job.message === STOPPING) job.message = PAUSED_NOTE
    if (resumeWhenStopped.delete(job.id) && job.status === 'paused') {
      job.status = 'queued'
      job.message = null
    }
  }
  emitProgress()
}

const STOPPING = 'Pausing…'
const PAUSED_NOTE = 'Paused — resuming starts this file from the beginning.'

/**
 * AD-11 scheduler: starts queued jobs while fewer than `maxConcurrentJobs`
 * are in flight, re-reading `isProjectorOpen()` each time it is about to
 * start one. It is re-entered whenever a job finishes (and on enqueue), so
 * the projector opening never preempts a running job -- it only stops the
 * next one from starting -- and a closed projector lets the second slot
 * fill again at the next start opportunity.
 */
function processQueue(): void {
  while (inFlight < maxConcurrentJobs(availableParallelism(), isProjectorOpen())) {
    const next = queue.find((j) => j.status === 'queued')
    if (!next) return
    const source = sourcesByKey.get(next.sourceKey)
    if (!source || !activeOptions) {
      next.status = 'error'
      next.message = 'Source no longer available.'
      emitProgress()
      continue
    }
    // Claim the job before runJob's first await so this loop can't pick it twice.
    next.status = 'running'
    inFlight++
    void runJob(source, next, activeOptions)
      .catch((err: unknown) => {
        // runJob handles its own errors; this is e.g. a progress emit failing.
        if (next.status === 'running') {
          next.status = 'error'
          next.message = (err as Error)?.message ?? 'Conversion failed.'
        }
        try {
          emitProgress()
        } catch {
          // Window gone / persist failed -- nothing more to report to.
        }
      })
      .finally(() => {
        inFlight--
        try {
          processQueue()
        } catch {
          // Next job couldn't start (e.g. emit failed) -- retried on the next enqueue/finish.
        }
      })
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
  if (destination !== PATIENT_FOLDER_DESTINATION) mkdirSync(destination, { recursive: true })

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
  // A source whose job is still running is left alone (not re-queued) --
  // replacing it would start a second concurrent copy and orphan the first.
  const runningKeys = new Set(queue.filter((j) => j.status === 'running').map((j) => j.sourceKey))
  const freshJobs = newJobs.filter((j) => !runningKeys.has(j.sourceKey))
  const newKeys = new Set(freshJobs.map((j) => j.sourceKey))
  queue = [...queue.filter((j) => !newKeys.has(j.sourceKey)), ...freshJobs]

  trimFinishedJobs()
  pruneSourcesNotInQueue()
  persistQueueState()

  processQueue()
  return queue
}

export function cancelJob(jobId: string): void {
  canceledJobIds.add(jobId)
  const job = queue.find((j) => j.id === jobId)
  if (!job) return
  if (job.status === 'queued' || job.status === 'paused') {
    job.status = 'canceled'
    emitProgress()
  } else if (job.status === 'running') {
    job.status = 'canceled'
    runningAborts.get(jobId)?.abort()
    emitProgress()
  }
}

/** Guide §17: pause one line. A running job is stopped and starts over when resumed. */
export function pauseJob(jobId: string): void {
  const job = queue.find((j) => j.id === jobId)
  if (!job) return
  if (job.status === 'queued') {
    job.status = 'paused'
    job.message = PAUSED_NOTE
    emitProgress()
  } else if (job.status === 'running') {
    pausedJobIds.add(jobId)
    unwinding.add(jobId)
    job.status = 'paused'
    job.message = STOPPING
    runningAborts.get(jobId)?.abort()
    emitProgress()
  }
}

/** Resumes a paused job, or retries a failed one. A run still stopping is requeued once it has exited. */
export function resumeJob(jobId: string): void {
  const job = queue.find((j) => j.id === jobId)
  if (!job || (job.status !== 'paused' && job.status !== 'error')) return
  if (unwinding.has(jobId)) {
    resumeWhenStopped.add(jobId)
    job.message = 'Resumes as soon as it has stopped…'
    emitProgress()
    return
  }
  canceledJobIds.delete(jobId)
  pausedJobIds.delete(jobId)
  job.status = 'queued'
  job.progressPct = 0
  job.message = null
  emitProgress()
  processQueue()
}

/** Removes a line from the queue (stopping it first if it's running). */
export function removeJob(jobId: string): void {
  const job = queue.find((j) => j.id === jobId)
  if (!job) return
  if (job.status === 'running') cancelJob(jobId)
  queue = queue.filter((j) => j.id !== jobId)
  pruneSourcesNotInQueue()
  emitProgress()
}

export function pauseAll(): void {
  for (const job of [...queue]) if (job.status === 'queued' || job.status === 'running') pauseJob(job.id)
}

export function cancelAll(): void {
  for (const job of [...queue]) if (job.status === 'queued' || job.status === 'running' || job.status === 'paused') cancelJob(job.id)
}

/** Guide §17 "Clear finished": drops done / skipped / canceled lines (failed ones stay so they can be retried). */
export function clearFinished(): void {
  queue = queue.filter((j) => !(j.status === 'done' || j.status === 'skipped' || j.status === 'canceled'))
  pruneSourcesNotInQueue()
  emitProgress()
}
