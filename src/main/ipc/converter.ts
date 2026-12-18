import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { readdir, rm, stat } from 'node:fs/promises'
import { rmSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import * as converter from '../converter'
import { isProjectorOpen, onProjectorClosed } from './projector'
import { listEncoders, probe } from '../ffmpeg'
import { isConverterOutput } from '../converterOutput'
import { findDicomDir, readDicomDir, seriesFiles } from '../dicom'
import { CONVERTER_IMAGE_EXTENSIONS, CONVERTER_VIDEO_EXTENSIONS, attachVisits, scanSources } from '../converterSources'
import { getDb } from '../db'
import { copyPercent, createCopyRegistry, finishOrRemove, startDiscCopy, untilAborted, type DiscCopy } from '../discCopy'
import { randomUUID } from 'node:crypto'
import { isCopyPath, mayRemoveCopy } from '../discCopies'
import type {
  ConverterEncoderSupport,
  ConverterJobOptions,
  ConverterJobState,
  ConverterQueueState,
  ConverterSourceItem,
  ConverterSourceScan,
  DicomDirResult,
  SourceDetails
} from '@shared/types'

/** Where "Copy the disc to this PC first" puts its copies (one `<timestamp>` folder each). */
function discCopiesFolder(): string {
  return join(app.getPath('temp'), 'ecm-player-dicom-disc')
}

/** Copies still being written (a second "copy the disc" started meanwhile must not remove them). */
const copiesInProgress = new Set<string>()

const copies = createCopyRegistry()

/** True while a disc copy is running: closing the app asks first. */
export const isDiscCopyRunning = copies.isRunning
/** True while any copy, stopped or not, still touches its folder. */
export const hasUnsettledDiscCopies = copies.hasUnsettled
export const abortDiscCopies = copies.abortAll
export const settleDiscCopies = copies.settle

/** Removes every earlier disc copy that is neither in the source list nor read by a queued or running job (A-40, CR-13). */
async function removeIdleDiscCopies(discCopies: string, keepRoots: readonly string[]): Promise<void> {
  let names: string[]
  try {
    names = await readdir(discCopies)
  } catch {
    return
  }
  for (const name of names) {
    const copy = join(discCopies, name)
    if (!mayRemoveCopy(copy, { inProgress: copiesInProgress, keepRoots, isInUse: converter.isFolderInUse })) continue
    await rm(copy, { recursive: true, force: true }).catch(() => undefined)
  }
}

/** Quit cleanup (A-40): removes every disc copy. Called after the converter jobs and disc copies have settled. */
export function removeDiscCopies(): void {
  try {
    rmSync(discCopiesFolder(), { recursive: true, force: true })
  } catch {
    // Anything still locked is removed at the next startup.
  }
}

/** A picked file already in the library keeps its visit, so its copy appears there as CONVERTED. */
function withVisits(items: ConverterSourceItem[]): ConverterSourceItem[] {
  if (items.length === 0) return items
  // One query, not one per file: a folder can hold thousands.
  const rows = getDb().prepare('SELECT file_path, assessment_id FROM recordings WHERE assessment_id IS NOT NULL ORDER BY id').all() as {
    file_path: string
    assessment_id: number
  }[]
  return attachVisits(items, rows)
}

export function registerConverterHandlers(getWindow: () => BrowserWindow | null): void {
  // AD-11: the scheduler asks whether the projector is open before starting
  // each job; a closed projector may free a second slot right away.
  converter.configureScheduler({ isProjectorOpen })
  onProjectorClosed(() => converter.kickQueue())
  ipcMain.handle('converter:listEncoders', async (): Promise<ConverterEncoderSupport> => listEncoders())

  ipcMain.handle('converter:readDicomDir', (_event, rootPath: string): Promise<DicomDirResult> => readDicomDir(rootPath))

  ipcMain.handle('converter:selectSources', async (_event, mode: 'files' | 'folder'): Promise<ConverterSourceScan | null> => {
    const win = getWindow()
    const options =
      mode === 'files'
        ? {
            properties: ['openFile' as const, 'multiSelections' as const],
            title: 'Choose videos, pictures or DICOM files to convert',
            // "All files" first: DICOM files often have no extension.
            filters: [
              { name: 'All files', extensions: ['*'] },
              { name: 'Videos and pictures', extensions: [...CONVERTER_VIDEO_EXTENSIONS, ...CONVERTER_IMAGE_EXTENSIONS] }
            ]
          }
        : { properties: ['openDirectory' as const], title: 'Choose a folder, or a DICOM CD/DVD/USB drive' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    const scan = await scanSources(result.filePaths, mode === 'files' ? 'files' : 'folder', { findDicomDir, readDicomDir, seriesFiles })
    return { ...scan, media: withVisits(scan.media) }
  })

  ipcMain.handle('converter:selectDestination', async (): Promise<string | null> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: 'Choose where to save converted files' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle(
    'converter:enqueue',
    (_event, sources: ConverterSourceItem[], destinationFolder: string, options: ConverterJobOptions): ConverterJobState[] =>
      converter.enqueue(getWindow, sources, destinationFolder, options)
  )

  ipcMain.handle('converter:cancelJob', (_event, jobId: string): void => converter.cancelJob(jobId))
  // Guide §17 "One file": details for the size estimate (never throws -- unknowns come back null).
  ipcMain.handle('converter:sourceDetails', async (_event, filePath: string, kind: 'video' | 'image'): Promise<SourceDetails> => {
    const none: SourceDetails = { width: null, height: null, fps: null, duration: null, frameCount: null, sizeBytes: null, kind }
    if (typeof filePath !== 'string' || !isAbsolute(filePath)) return none
    let sizeBytes: number | null = null
    try {
      sizeBytes = (await stat(filePath)).size
    } catch {
      sizeBytes = null
    }
    try {
      const p = await probe(filePath)
      return { width: p.width ?? null, height: p.height ?? null, fps: p.fps, duration: p.duration, frameCount: p.frameCount, sizeBytes, kind }
    } catch {
      return { width: null, height: null, fps: null, duration: null, frameCount: null, sizeBytes, kind }
    }
  })
  ipcMain.handle('converter:pauseJob', (_event, jobId: string): void => converter.pauseJob(jobId))
  ipcMain.handle('converter:resumeJob', (_event, jobId: string): void => converter.resumeJob(jobId))
  ipcMain.handle('converter:removeJob', (_event, jobId: string): void => converter.removeJob(jobId))
  ipcMain.handle('converter:pauseAll', (): void => converter.pauseAll())
  ipcMain.handle('converter:cancelAll', (): void => converter.cancelAll())
  ipcMain.handle('converter:clearFinished', (): void => converter.clearFinished())
  ipcMain.handle('converter:openOutput', async (_event, path: string): Promise<void> => {
    if (!isConverterOutput(converter.currentJobs(), path)) throw new Error('Not a converted copy.')
    const error = await shell.openPath(path)
    if (error) throw new Error(error)
  })
  ipcMain.handle('converter:showOutputInFolder', (_event, path: string): void => {
    if (!isConverterOutput(converter.currentJobs(), path)) throw new Error('Not a converted copy.')
    shell.showItemInFolder(path)
  })
  // Guide §17 "Copy the disc to this PC first" (slow or scratched discs).
  // Copies hold patient images (A-40): earlier ones (from a previous session) are removed at startup,
  // the whole folder on quit (`removeDiscCopies`), and an older copy when a newer one is made -- unless
  // the source list still holds series from it, or a queued or running job reads from it.
  const discCopies = discCopiesFolder()
  // Awaited by every copy, so the sweep can never remove one that has just started.
  const startupSweep = rm(discCopies, { recursive: true, force: true }).catch(() => undefined)
  const fromMain = (event: Electron.IpcMainInvokeEvent): boolean => {
    const main = getWindow()
    return !!main && !main.isDestroyed() && event.sender === main.webContents
  }
  const sendProgress = (percent: number): void => {
    const main = getWindow()
    if (main && !main.isDestroyed()) main.webContents.send('converter:discCopyProgress', percent)
  }

  /** Null when stopped. */
  ipcMain.handle('converter:copyDiscToTemp', async (event, rootPath: string, keepRoots: unknown): Promise<string | null> => {
    if (!fromMain(event)) return null
    // A stopped copy stuck on a bad disc holds one of the few file threads: more of them would stall all file work.
    if (copies.hasUnsettled()) throw new Error('An earlier copy is still waiting for the disc. Try again in a moment, or restart ECM Player')
    // F40: one copy at a time, so two can't share a folder or remove each other's.
    if (copies.isRunning()) throw new Error('A disc is already being copied. Wait for it to finish, or stop it first.')
    return copies.run(async (signal, track) => {
      // Only a DICOM root (a DICOMDIR at the root or one folder down -- as `readDicomDir` accepts), never an arbitrary folder.
      if (!(await untilAborted(findDicomDir(rootPath), signal))) throw new Error('This folder has no DICOMDIR.')
      await untilAborted(startupSweep, signal)
      const keep = Array.isArray(keepRoots) ? keepRoots.filter((r): r is string => typeof r === 'string') : []
      await untilAborted(removeIdleDiscCopies(discCopies, keep), signal)

      // A unique name: two copies started in the same millisecond must not share a folder.
      const dest = join(discCopies, `${Date.now()}-${randomUUID().slice(0, 8)}`)
      copiesInProgress.add(dest)
      let copy: DiscCopy
      try {
        let shown = -1
        copy = startDiscCopy(rootPath, dest, {
          signal,
          onProgress: (copied, total) => {
            const percent = copyPercent(copied, total)
            if (percent === shown) return
            shown = percent
            sendProgress(percent)
          }
        })
        track(copy)
      } catch (err) {
        // Never started: nothing to wait for, and the folder must not stay marked as in progress.
        copiesInProgress.delete(dest)
        await rm(dest, { recursive: true, force: true }).catch(() => undefined)
        throw err
      }
      await finishOrRemove(copy, signal, () => rm(dest, { recursive: true, force: true }), () => copiesInProgress.delete(dest))
      return dest
    })
  })

  // With no argument: stops the running copy. With a finished copy's path (stopped during the
  // completeness check): removes that copy, unless a job reads it.
  ipcMain.handle('converter:cancelDiscCopy', async (event, copy: unknown): Promise<void> => {
    if (!fromMain(event)) return
    if (copy === undefined) {
      abortDiscCopies()
      return
    }
    if (!isCopyPath(discCopies, copy)) return
    if (!mayRemoveCopy(copy, { inProgress: copiesInProgress, keepRoots: [], isInUse: converter.isFolderInUse })) return
    await rm(copy, { recursive: true, force: true }).catch(() => undefined)
  })

  ipcMain.handle('converter:getJobs', (): ConverterJobState[] => [...converter.currentJobs()])

  ipcMain.handle('converter:getQueueState', (): ConverterQueueState | null => converter.getQueueState())

  ipcMain.handle('converter:clearQueueState', (): void => converter.clearQueueState())
}
