import { firstExistingSource, readSourceFolders } from './sourceFolders'
import { randomUUID } from 'node:crypto'
import { basename as basenameOf, dirname, join } from 'node:path'
import { existsSync, mkdirSync } from 'node:fs'
import { app, type BrowserWindow } from 'electron'
import { convert } from './ffmpeg'
import { decodeSeries, readDicomDir, registerSeries, seriesFiles } from './dicom'
import { restoreSeries } from './converterSources'
import { clipItems, findClips } from './dicomClips'
import { jobsReadUnder } from './discCopies'
import { getDb, getSetting, setSetting } from './db'
import { insertRecordingForAssessment } from './recordings'
import { PATIENT_FOLDER_DESTINATION } from '@shared/types'
import type { ConverterBatch, ConverterJobOptions, ConverterJobState, ConverterQueueState, ConverterSourceItem } from '@shared/types'
import { retainRecentFinishedJobs } from './converterRetention'
import { maxConcurrentJobs } from './converterSchedule'
import { finalOutputName, outputStem, renameToFreeName } from './converterName'
import { converterErrorMessage } from './converterError'
import { canWriteIn } from './writeProbe'
import { formatPlan } from './converterFormat'
import { finishConversion, takeBackCopy } from './converterFinish'
import { createSettleWaiters, isBusy } from './converterIdle'
import { PAUSED_NOTE, RESUME_PENDING, STOPPING, normaliseRestoredJob, normaliseRestoredOptions, settleStoppedRun } from './converterStop'
import { availableParallelism } from 'node:os'
import { discardPartial, registerPartial, unregisterPartial } from './partials'
import { safeSend } from './safeSend'
import { chooseDestination, encodeOptions, fallbackNote, folderErrorMessage, holdsSource, jobReadPaths, mergeEnqueued, pickOutputPath, prepareFolders, replaceWithClips, resolveFormat, seriesKeyOf, skipReason } from './converterPlan'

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
// Stop requests for in-flight runs (a run may outlive its abort: a DICOM decode
// can't be aborted, ffmpeg takes a moment to exit). `runJob` clears all three
// for its job when it settles, whichever way the run ended.
// Canceled while running (or while still stopping after a pause).
const canceledJobIds = new Set<string>()
// Paused while running: the run is still stopping until `runJob` settles it.
const pausedJobIds = new Set<string>()
// Resumed while still stopping: requeue once the old run has actually stopped.
const resumeWhenStopped = new Set<string>()
// AbortControllers of running jobs, so cancel / pause can stop ffmpeg mid-transcode.
const runningAborts = new Map<string, AbortController>()
// Waiters for every in-flight run to settle (see `settleAll`).
const settleWaiters = createSettleWaiters()

function notifyIfSettled(): void {
  settleWaiters.notify(inFlight)
}

/** True while jobs are queued, running or still stopping -- closing the app would interrupt them. */
export function hasActiveWork(): boolean {
  return isBusy({ inFlight, pausedStopping: pausedJobIds.size, canceledStopping: canceledJobIds.size, statuses: queue.map((j) => j.status) })
}

/**
 * True when a job that is queued, running, or still has a run in flight (a paused or canceled run
 * may still be unwinding and reading its source) reads a file under `folder` (A-40): a DICOM job
 * reads its series' instance files and its DICOM root, any other job its source file. Used before removing a "copy the
 * disc to this PC" folder.
 */
export function isFolderInUse(folder: string): boolean {
  return jobsReadUnder(folder, [
    ...queue.map((job) => ({
      status: job.status,
      inFlight: runningAborts.has(job.id) || pausedJobIds.has(job.id) || canceledJobIds.has(job.id),
      paths: jobReadPaths(sourcesByKey.get(job.sourceKey), seriesFiles)
    })),
    // F22: a line removed or cleared while its run was still stopping keeps protecting what it reads.
    ...[...detachedRuns.values()].map((paths) => ({ status: 'running', inFlight: true, paths }))
  ])
}

/** Runs whose queue line was removed while still in flight: job id -> the files the run reads (F22). */
const detachedRuns = new Map<string, string[]>()

/** True while a run of `job` is still in flight (running, or paused/canceled but not yet stopped). */
function runInFlight(job: ConverterJobState): boolean {
  return job.status === 'running' || runningAborts.has(job.id) || pausedJobIds.has(job.id) || canceledJobIds.has(job.id)
}

/** Drops `jobs` from the queue view; any still in flight stays protected in `detachedRuns` until it settles. */
function detach(jobs: readonly ConverterJobState[]): void {
  for (const job of jobs) if (runInFlight(job)) detachedRuns.set(job.id, jobReadPaths(sourcesByKey.get(job.sourceKey), seriesFiles))
}

/** Resolves once no run is in flight (each has settled and cleaned up its partial), or after `timeoutMs`. */
export function settleAll(timeoutMs: number): Promise<void> {
  return settleWaiters.wait(inFlight, timeoutMs)
}

/** The live queue (Open copy / Show in folder check paths against it). */
export function currentJobs(): readonly ConverterJobState[] {
  return queue
}
let getWindowRef: (() => BrowserWindow | null) | null = null

/** Keeps `queue` (and its persisted `converter_queue_state` blob) from growing without bound -- see `retainRecentFinishedJobs`. */
function trimFinishedJobs(): void {
  const kept = retainRecentFinishedJobs(queue)
  detach(queue.filter((j) => !kept.includes(j)))
  queue = kept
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
    return { ...parsed, options: normaliseRestoredOptions(parsed.options), jobs: parsed.jobs.map(normaliseRestoredJob) }
  } catch {
    return null
  }
}

export function clearQueueState(): void {
  setSetting('converter_queue_state', '')
}

function sendProgress(): void {
  safeSend(getWindowRef?.(), 'converter:progress', queue)
}

/** Shows the queue and saves it. A save that fails is retried by the database itself, and is no reason to fail a job (N43). */
function emitProgress(): void {
  sendProgress()
  try {
    persistQueueState()
  } catch (err) {
    console.warn('[converter] the queue could not be saved:', (err as Error)?.message)
  }
}

/** The file `convert()` reads: the source itself, or -- for a DICOM series -- the decode of `dicomFiles` into `intermediatePath`. */
async function materializeSource(
  item: ConverterSourceItem,
  dicomFiles: readonly string[],
  intermediatePath: string | null,
  signal: AbortSignal,
  lossless: boolean,
  onProgress?: (fraction: number) => void
): Promise<string> {
  if (!item.isDicom) {
    if (!item.filePath) throw new Error('No source file.')
    return item.filePath
  }
  if (!intermediatePath) throw new Error('No place to decode the DICOM series.')
  const result = await decodeSeries({ key: item.key, files: dicomFiles, identity: item.dicomIdentity, windowFile: seriesFiles(seriesKeyOf(item))[0] }, intermediatePath, signal, lossless, onProgress)
  if ('error' in result) throw new Error(result.error)
  return result.path
}

function newJob(source: ConverterSourceItem, destination: string, options: ConverterJobOptions): ConverterJobState {
  return {
    id: randomUUID(),
    sourceLabel: source.label,
    sourceMaskedLabel: source.maskedLabel,
    sourceKey: source.key,
    status: 'queued',
    progressPct: 0,
    outputPath: null,
    outputRecordingId: null,
    message: null,
    destination,
    options
  }
}

/**
 * Puts one queued line per clip in the place of a series' line (N33). The clips are ordinary jobs with the
 * series' own options and folder; `runJob` settles the replaced line, which nobody can reach any more.
 */
function splitJob(job: ConverterJobState, clips: ConverterSourceItem[], destination: string, options: ConverterJobOptions): void {
  for (const clip of clips) sourcesByKey.set(clip.key, clip)
  queue = replaceWithClips(queue, job, clips.map((clip) => newJob(clip, destination, options)), (other) => holdsSource(other, runInFlight))
  pruneSourcesNotInQueue()
}

/**
 * Where this job's copy goes. With the default `PATIENT_FOLDER_DESTINATION`
 * (guide §17: "By default they go into the patient's own folder"), that's the
 * source's visit folder, else the folder beside the source file; a DICOM disc
 * or other unwritable place falls back to `<first source folder>/Converted`.
 */
function destinationForJob(item: ConverterSourceItem, chosen: string): { dir: string; note: string | null } {
  if (chosen !== PATIENT_FOLDER_DESTINATION) return { dir: chosen, note: null }
  const candidates: string[] = []
  if (item.assessmentId !== null) {
    const row = getDb().prepare('SELECT folder_path FROM assessments WHERE id = ?').get(item.assessmentId) as { folder_path: string } | undefined
    if (row) candidates.push(row.folder_path)
  }
  if (!item.isDicom && item.filePath) candidates.push(dirname(item.filePath))
  // A source folder on a drive that is gone must not make the conversion fail (E-58).
  const { dir, usedFallback } = chooseDestination(candidates, canWriteIn, firstExistingSource(readSourceFolders(getSetting), existsSync) ?? app.getPath('userData'))
  return { dir, note: fallbackNote(usedFallback, candidates.length > 0) }
}

/** Converter scratch space (DICOM intermediates) -- never inside a patient folder a scan could pick up. */
function scratchDir(): string {
  const dir = join(app.getPath('temp'), 'ecm-player-converter')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Per-run paths the settle step must clean up, filled in as `convertJob` gets to them. */
interface RunFiles {
  outputPath: string | null
  /** The `.part` file (or PNG-sequence folder) ffmpeg writes into; null once renamed to `outputPath`. */
  partialPath: string | null
  intermediatePath: string | null
}

/**
 * Runs one job, then always settles it (BUG-REVIEW A-24/E-34/E-35): whatever
 * path the run took -- skipped, failed, stopped while a DICOM decode that
 * can't be aborted was running, or finished just as Pause/Cancel landed --
 * this run's stop flags are cleared, the user's stop wins over the run's own
 * outcome (its output is then discarded, never linked), and a job resumed
 * while it was stopping goes back to `queued`.
 */
async function runJob(item: ConverterSourceItem, job: ConverterJobState, requested: ConverterJobOptions): Promise<void> {
  const files: RunFiles = { outputPath: null, partialPath: null, intermediatePath: null }
  try {
    await convertJob(item, job, requested, files)
  } catch (err) {
    job.status = 'error'
    job.message = converterErrorMessage(err)
  } finally {
    runningAborts.delete(job.id)
    detachedRuns.delete(job.id)
    // Removed and forgotten; one still locked stays registered and goes at the next startup (E-61).
    if (files.intermediatePath) discardPartial(files.intermediatePath)
    // Never renamed into place (stopped, failed, or the rename itself failed):
    // remove it now, or -- if it is still locked -- at the next startup.
    if (files.partialPath) discardPartial(files.partialPath)
    if (files.outputPath) outputsInUse.delete(files.outputPath.toLowerCase())
    const stop = { pause: pausedJobIds.delete(job.id), cancel: canceledJobIds.delete(job.id), resumeWhenStopped: resumeWhenStopped.delete(job.id) }
    // The final name is not touched here: only `finishConversion` knows whether this run's copy is there (N28).
    if (settleStoppedRun(job, stop)) job.outputPath = null
  }
  emitProgress()
}

/** The steps of one run. Throws on failure; `runJob` settles the outcome. */
async function convertJob(item: ConverterSourceItem, job: ConverterJobState, requested: ConverterJobOptions, files: RunFiles): Promise<void> {
  const stopRequested = (): boolean => pausedJobIds.has(job.id) || canceledJobIds.has(job.id)
  const opts = { ...requested, format: resolveFormat(requested.format, item) }
  const plan = formatPlan(opts.format)
  const skip = skipReason(opts.format, item)
  if (skip) {
    job.status = 'skipped'
    job.message = skip
    return
  }
  if (stopRequested()) return

  job.progressPct = 5
  // Captured now: a later batch may change the module-level destination while this job runs.
  const chosenDestination = job.destination ?? destinationFolder
  const { dir: destination, note } = destinationForJob(item, chosenDestination)
  try {
    mkdirSync(destination, { recursive: true })
  } catch (err) {
    throw new Error(folderErrorMessage(err))
  }
  emitProgress()

  // A DICOM source is first decoded to an intermediate in scratch space for
  // `convert()` to read; `runJob` removes it whatever happens next.
  // Registered as a partial, so a crash or a quit that outlasts the settle wait leaves no patient
  // video in the shared temp folder (E-61).
  if (item.isDicom) {
    files.intermediatePath = join(scratchDir(), `.dicom-intermediate-${job.id}${plan.intermediateExt}`)
    registerPartial(files.intermediatePath)
  }
  // Created before the DICOM decode so Pause/Cancel can stop its ffmpeg encode too.
  const abort = new AbortController()
  runningAborts.set(job.id, abort)
  let dicomFiles: readonly string[] = []
  if (item.isDicom) {
    dicomFiles = await restoreSeries(item, { readDicomDir, seriesFiles, register: registerSeries, signal: abort.signal })
    if (stopRequested()) return
    // A video has one speed: clips recorded at different ones become a copy each (N33).
    if (plan.video && !item.dicomClip && dicomFiles.length > 0) {
      const split = await findClips(dicomFiles, item.dicomIdentity, abort.signal)
      if (stopRequested()) return
      if (split) {
        splitJob(job, clipItems(item, split.clips, dicomFiles.length, split.identity), chosenDestination, requested)
        return
      }
    }
  }
  // F27: the DICOM decode moves the bar from 5 % to 40 % instead of sitting at 5 %.
  const sourcePath = await materializeSource(item, dicomFiles, files.intermediatePath, abort.signal, plan.lossless, (fraction) => {
    const pct = 5 + Math.round(fraction * 35)
    if (pct === job.progressPct || stopRequested()) return
    job.progressPct = pct
    // Not saved: that would write the whole library at every percent (N43).
    sendProgress()
  })
  // Paused or canceled while the source was being prepared.
  if (stopRequested()) return

  const baseName = outputStem(item.label, job.id, opts.deIdentify, item.isDicom)
  const ext = plan.outputExt
  // Same-named sources in the queue must not share an output (AD-11 runs them
  // concurrently): suffix _2, _3, ... against paths in use by running jobs or
  // already produced by other jobs in this queue, so names don't depend on timing.
  // Never the source itself, nor any file already on disk: the default
  // destination is the patient's own folder, and ffmpeg runs with -y.
  const taken = new Set([...outputsInUse, ...queue.filter((j) => j !== job && j.outputPath).map((j) => j.outputPath!.toLowerCase())])
  if (item.filePath) taken.add(item.filePath.toLowerCase())
  const picked = pickOutputPath({ destination, baseName, ext, pngSequence: opts.format === 'png-sequence', taken, exists: existsSync })
  let outputPath = picked.outputPath
  // The rename step below numbers on from here if the name is taken meanwhile.
  let n = picked.nextIndex
  outputsInUse.add(outputPath.toLowerCase())
  files.outputPath = outputPath
  // ffmpeg writes `<name>.mp4.part` (or a `<stem>.part` folder), which a scan
  // never imports; it is renamed to the real name only once complete.
  const partialPath = `${outputPath}.part`
  registerPartial(partialPath)
  files.partialPath = partialPath

  job.progressPct = 40
  emitProgress()
  await convert(sourcePath, partialPath, {
    signal: abort.signal,
    format: opts.format,
    ...encodeOptions(opts),
    onProgress: (fraction) => {
      // 40 to 99: the last step is the rename. Not saved to the queue state, which writes the database.
      const pct = 40 + Math.floor(fraction * 59)
      if (pct <= job.progressPct) return
      job.progressPct = pct
      sendProgress()
    }
  })
  // E-35: ffmpeg exited before the abort reached it. The user still asked to
  // stop, so this copy is discarded by `runJob` and never linked or marked done (V-16: see converterFinish).
  await finishConversion({
    stopRequested,
    rename: async () => {
      // A file may have appeared under this name while ffmpeg ran (another program, another instance):
      // renaming over it would destroy it, so take the next free name instead (E-72).
      // Nor a name another running job has reserved: its Cancel would delete this copy (CR-36).
      const nextName = (): string => {
        const stem = `${baseName}_${n}`
        n++
        return opts.format === 'png-sequence' ? join(destination, stem) : join(destination, `${stem}${ext}`)
      }
      const pick = (): string => {
        const candidate = finalOutputName(outputPath, nextName, existsSync, outputsInUse)
        if (candidate !== outputPath) {
          outputsInUse.delete(outputPath.toLowerCase())
          outputPath = candidate
          outputsInUse.add(outputPath.toLowerCase())
          files.outputPath = outputPath
        }
        return outputPath
      }
      try {
        await renameToFreeName(partialPath, pick, existsSync)
      } catch (err) {
        throw new Error(`Could not save the converted copy. ${converterErrorMessage(err, 'Its folder could not be used.')}`)
      }
      files.partialPath = null
      unregisterPartial(partialPath)
    },
    discard: async () => {
      // `runJob` then removes the `.part`, or the next start does if it is still locked.
      if (await takeBackCopy(outputPath, partialPath)) files.partialPath = partialPath
    },
    markDone: () => {
      job.status = 'done'
      job.progressPct = 100
      job.outputPath = outputPath
      if (note) job.message = note
    },
    // Re-link the converted copy into the library next to its source, when the source came from a known
    // patient (already in the library) and the format produced one playable file -- a PNG sequence is a
    // folder of many frames, not a single recording, so it's left on disk only.
    // From here on the job is 'done', so Pause and Cancel no longer apply to it.
    link: async () => {
      if (item.assessmentId === null || opts.format === 'png-sequence') return
      try {
        const kind = opts.format === 'png-still' ? 'image' : 'video'
        const recording = await insertRecordingForAssessment(item.assessmentId, outputPath, basenameOf(outputPath), kind, 'converted')
        job.outputRecordingId = recording.id
      } catch (err) {
        // Conversion itself succeeded -- a library-link failure shouldn't flip the job to 'error'.
        job.message = `Converted, but could not be linked into the library. ${converterErrorMessage(err, 'The library could not be changed.')}`
      }
    }
  })
}

/**
 * AD-11 scheduler: starts queued jobs while fewer than `maxConcurrentJobs`
 * are in flight, re-reading `isProjectorOpen()` each time it is about to
 * start one. It is re-entered whenever a job finishes (and on enqueue), so
 * the projector opening never preempts a running job -- it only stops the
 * next one from starting -- and a closed projector lets the second slot
 * fill again at the next start opportunity.
 */
function processQueue(): void {
  // D1: once the app is quitting, nothing new starts; the queue is kept for the next launch.
  if (quitting) return
  while (inFlight < maxConcurrentJobs(availableParallelism(), isProjectorOpen())) {
    const next = queue.find((j) => j.status === 'queued')
    if (!next) return
    const source = sourcesByKey.get(next.sourceKey)
    const options = next.options ?? activeOptions
    if (!source || !options) {
      next.status = 'error'
      next.message = 'Source no longer available.'
      emitProgress()
      continue
    }
    // Claim the job before runJob's first await so this loop can't pick it twice.
    next.status = 'running'
    inFlight++
    void runJob(source, next, options)
      .catch((err: unknown) => {
        // runJob settles the job itself; this is its final progress emit failing (job already settled).
        if (next.status === 'running') {
          next.status = 'error'
          next.message = converterErrorMessage(err)
        }
        try {
          emitProgress()
        } catch {
          // Window gone / persist failed -- nothing more to report to.
        }
      })
      .finally(() => {
        inFlight--
        notifyIfSettled()
        try {
          processQueue()
        } catch {
          // Next job couldn't start (e.g. emit failed) -- retried on the next enqueue/finish.
        }
      })
  }
}

/**
 * Adds jobs, each with its own batch's options and folder. Everything comes in one call (N30): the saved
 * queue is replaced here, so a batch sent later would find it gone.
 */
export function enqueue(getWindow: () => BrowserWindow | null, batches: ConverterBatch[]): ConverterJobState[] {
  const latest = batches[batches.length - 1]
  if (!latest) return queue
  prepareFolders(batches.map((b) => b.destinationFolder), (dir) => mkdirSync(dir, { recursive: true }))
  getWindowRef = getWindow
  destinationFolder = latest.destinationFolder
  activeOptions = latest.options

  const newJobs = batches.flatMap((batch) => batch.sources.map((s) => newJob(s, batch.destinationFolder, batch.options)))
  for (const batch of batches) for (const s of batch.sources) sourcesByKey.set(s.key, s)
  // A source being re-enqueued (e.g. resuming an interrupted batch) replaces
  // its stale queue row instead of appending a second one alongside it.
  // A source whose job is still running is left alone (not re-queued) --
  // replacing it would start a second concurrent copy and orphan the first.
  // That includes a run that was paused or canceled but has not exited yet.
  const merged = mergeEnqueued(queue, newJobs, (job) => holdsSource(job, runInFlight), (job) => {
    const source = sourcesByKey.get(job.sourceKey)
    return source ? seriesKeyOf(source) : job.sourceKey
  })
  detach(queue.filter((j) => !merged.includes(j)))
  queue = merged

  trimFinishedJobs()
  pruneSourcesNotInQueue()
  emitProgress()

  processQueue()
  return queue
}

export function cancelJob(jobId: string): void {
  const job = queue.find((j) => j.id === jobId)
  if (!job) return
  if (job.status !== 'queued' && job.status !== 'paused' && job.status !== 'running') return
  // A run in flight (running, or paused but still stopping) must end canceled too.
  if (job.status === 'running' || pausedJobIds.has(jobId)) canceledJobIds.add(jobId)
  resumeWhenStopped.delete(jobId)
  job.status = 'canceled'
  job.message = null
  runningAborts.get(jobId)?.abort()
  emitProgress()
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
    job.status = 'paused'
    job.message = STOPPING
    runningAborts.get(jobId)?.abort()
    emitProgress()
  } else if (resumeWhenStopped.delete(jobId)) {
    // Paused again before the old run had stopped: it must not start by itself (N46).
    job.message = STOPPING
    emitProgress()
  }
}

/** Resumes a paused job, or retries a failed one. A run still stopping is requeued once it has exited. */
export function resumeJob(jobId: string): void {
  const job = queue.find((j) => j.id === jobId)
  if (!job || (job.status !== 'paused' && job.status !== 'error')) return
  if (pausedJobIds.has(jobId)) {
    resumeWhenStopped.add(jobId)
    job.message = RESUME_PENDING
    emitProgress()
    return
  }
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
  detach([job])
  queue = queue.filter((j) => j.id !== jobId)
  pruneSourcesNotInQueue()
  emitProgress()
}

export function pauseAll(): void {
  for (const job of [...queue]) if (job.status === 'queued' || job.status === 'running' || resumeWhenStopped.has(job.id)) pauseJob(job.id)
}

/** Set by `stopForQuit`: no job starts any more. */
let quitting = false

/**
 * D1 (guide §17 "If the app is closed in the middle, it offers to carry on next time"): a normal quit
 * stops running jobs without canceling them. Each is paused with a pending resume -- it settles back to
 * `queued` and restarts from the beginning next time -- and the queue is saved now, so even a run that
 * doesn't stop in time is offered again.
 */
export function stopForQuit(): void {
  quitting = true
  for (const job of queue) {
    if (job.status !== 'running') continue
    pausedJobIds.add(job.id)
    resumeWhenStopped.add(job.id)
    job.status = 'paused'
    job.message = RESUME_PENDING
    job.progressPct = 0
    runningAborts.get(job.id)?.abort()
  }
  emitProgress()
}

export function cancelAll(): void {
  for (const job of [...queue]) if (job.status === 'queued' || job.status === 'running' || job.status === 'paused') cancelJob(job.id)
}

/** Guide §17 "Clear finished": drops done / skipped / canceled lines (failed ones stay so they can be retried). */
export function clearFinished(): void {
  const finished = (j: ConverterJobState): boolean => j.status === 'done' || j.status === 'skipped' || j.status === 'canceled'
  detach(queue.filter(finished))
  queue = queue.filter((j) => !finished(j))
  pruneSourcesNotInQueue()
  emitProgress()
}
