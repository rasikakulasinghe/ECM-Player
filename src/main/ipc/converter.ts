import { BrowserWindow, dialog, ipcMain } from 'electron'
import * as converter from '../converter'
import { isProjectorOpen, onProjectorClosed } from './projector'
import { listEncoders } from '../ffmpeg'
import { readDicomDir } from '../dicom'
import type {
  ConverterEncoderSupport,
  ConverterJobOptions,
  ConverterJobState,
  ConverterQueueState,
  ConverterSourceItem,
  DicomDirResult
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

  ipcMain.handle('converter:getQueueState', (): ConverterQueueState | null => converter.getQueueState())

  ipcMain.handle('converter:clearQueueState', (): void => converter.clearQueueState())
}
