import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { cp, rm, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import * as converter from '../converter'
import { isProjectorOpen, onProjectorClosed } from './projector'
import { listEncoders, probe } from '../ffmpeg'
import { readDicomDir } from '../dicom'
import { copyOrDiscard } from '../cacheWrite'
import type {
  ConverterEncoderSupport,
  ConverterJobOptions,
  ConverterJobState,
  ConverterQueueState,
  ConverterSourceItem,
  DicomDirResult,
  SourceDetails
} from '@shared/types'

export function registerConverterHandlers(getWindow: () => BrowserWindow | null): void {
  // AD-11: the scheduler asks whether the projector is open before starting
  // each job; a closed projector may free a second slot right away.
  converter.configureScheduler({ isProjectorOpen })
  onProjectorClosed(() => converter.kickQueue())
  ipcMain.handle('converter:listEncoders', async (): Promise<ConverterEncoderSupport> => listEncoders())

  ipcMain.handle('converter:readDicomDir', (_event, rootPath: string): DicomDirResult => readDicomDir(rootPath))

  ipcMain.handle('converter:selectSourceFiles', async (): Promise<string[]> => {
    const win = getWindow()
    const options = {
      properties: ['openFile' as const, 'multiSelections' as const],
      title: 'Choose one or more recordings to convert',
      filters: [{ name: 'Recordings', extensions: ['avi', 'mp4', 'mov', 'wmv', 'mkv', 'mpeg', 'mpg', 'jpg', 'jpeg', 'png', 'bmp', 'tif', 'tiff'] }]
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled) return []
    return result.filePaths
  })

  ipcMain.handle('converter:selectSourceFolder', async (): Promise<ConverterSourceItem[]> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: 'Choose a folder of recordings to convert' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return []
    return converter.listFolderMedia(result.filePaths[0])
  })

  ipcMain.handle('converter:selectDicomRoot', async (): Promise<string | null> => {
    const win = getWindow()
    const options = {
      properties: ['openDirectory' as const],
      title: 'Choose the DICOM CD/DVD/USB drive or folder (containing a DICOMDIR)'
    }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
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
  // Only paths the converter itself produced may be opened or revealed.
  const isOutput = (path: string): boolean => converter.currentJobs().some((j) => !!j.outputPath && j.outputPath.toLowerCase() === path.toLowerCase())
  ipcMain.handle('converter:openOutput', async (_event, path: string): Promise<void> => {
    if (!isOutput(path)) throw new Error('Not a converted copy.')
    const error = await shell.openPath(path)
    if (error) throw new Error(error)
  })
  ipcMain.handle('converter:showOutputInFolder', (_event, path: string): void => {
    if (!isOutput(path)) throw new Error('Not a converted copy.')
    shell.showItemInFolder(path)
  })
  // Guide §17 "Copy the disc to this PC first" (slow or scratched discs).
  // Copies hold patient images: earlier ones (from a previous session) are removed at startup.
  const discCopies = join(app.getPath('temp'), 'ecm-player-dicom-disc')
  void rm(discCopies, { recursive: true, force: true }).catch(() => undefined)
  ipcMain.handle('converter:copyDiscToTemp', async (_event, rootPath: string): Promise<string> => {
    // Only a DICOM root (one with a DICOMDIR), never an arbitrary folder.
    if (!existsSync(join(rootPath, 'DICOMDIR')) && !existsSync(join(rootPath, 'dicomdir'))) throw new Error('This folder has no DICOMDIR.')
    const dest = join(discCopies, `${Date.now()}`)
    // E-59: never leave a partial copy of patient images behind.
    await copyOrDiscard(
      () => cp(rootPath, dest, { recursive: true }),
      () => rm(dest, { recursive: true, force: true })
    )
    return dest
  })

  ipcMain.handle('converter:getQueueState', (): ConverterQueueState | null => converter.getQueueState())

  ipcMain.handle('converter:clearQueueState', (): void => converter.clearQueueState())
}
