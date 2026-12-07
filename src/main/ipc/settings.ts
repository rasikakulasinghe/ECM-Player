import { BrowserWindow, dialog, ipcMain } from 'electron'
import { getDb, getSetting, setSetting } from '../db'
import type { AppSettings, AppSettingsUpdate, ImportedPackageStatus } from '@shared/types'

function parseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.length > 0) : []
}

function readSettings(): AppSettings {
  const lastRecordingId = getSetting('last_recording_id')
  const lastPositionSeconds = getSetting('last_position_seconds')
  return {
    rootFolder: getSetting('root_folder'),
    lastRecordingId: lastRecordingId ? Number(lastRecordingId) : null,
    lastPositionSeconds: lastPositionSeconds ? Number(lastPositionSeconds) : null,

    textSize: (getSetting('text_size') as AppSettings['textSize']) ?? 'medium',
    fileListPosition: (getSetting('file_list_position') as AppSettings['fileListPosition']) ?? 'right',
    hidePatientNames: getSetting('hide_patient_names') === '1',
    saveCapturesToImagesFolder: getSetting('save_captures_to_images_folder') === '1',
    firstRunTips: getSetting('first_run_tips') !== '0',

    playAllPictureDurationSeconds: Number(getSetting('play_all_picture_duration_seconds') ?? '5'),
    afterVideoEndsMode: (getSetting('after_video_ends_mode') as AppSettings['afterVideoEndsMode']) ?? 'next',
    autoAdvancePictureSeconds: Number(getSetting('auto_advance_picture_seconds') ?? '5'),
    playbackSpeed: Number(getSetting('playback_speed') ?? '1'),
    wheelStepFramesEnabled: getSetting('wheel_step_frames') !== '0',
    rememberPosition: getSetting('remember_position') !== '0',

    recentExportFolders: parseJson<string[]>(getSetting('recent_export_folders'), []),
    recentImportFolders: parseJson<string[]>(getSetting('recent_import_folders'), []),
    importedPackages: parseJson<ImportedPackageStatus[]>(getSetting('imported_packages'), []),
    rememberLastExportFolder: getSetting('remember_last_export_folder') !== '0',

    compareSearchFolders: stringList(parseJson<unknown>(getSetting('compare_search_folders'), []))
  }
}

const SETTABLE_KEYS: Record<keyof AppSettingsUpdate, string> = {
  textSize: 'text_size',
  fileListPosition: 'file_list_position',
  hidePatientNames: 'hide_patient_names',
  saveCapturesToImagesFolder: 'save_captures_to_images_folder',
  firstRunTips: 'first_run_tips',
  playAllPictureDurationSeconds: 'play_all_picture_duration_seconds',
  afterVideoEndsMode: 'after_video_ends_mode',
  autoAdvancePictureSeconds: 'auto_advance_picture_seconds',
  playbackSpeed: 'playback_speed',
  wheelStepFramesEnabled: 'wheel_step_frames',
  rememberPosition: 'remember_position',
  recentExportFolders: 'recent_export_folders',
  recentImportFolders: 'recent_import_folders',
  rememberLastExportFolder: 'remember_last_export_folder',
  compareSearchFolders: 'compare_search_folders'
}

function writeSettings(partial: AppSettingsUpdate): void {
  // One transaction: one persist, and a multi-key update lands all-or-nothing.
  getDb().transaction(() => {
    for (const [key, column] of Object.entries(SETTABLE_KEYS) as [keyof AppSettingsUpdate, string][]) {
      if (!(key in partial)) continue
      const value = partial[key]
      if (typeof value === 'boolean') {
        setSetting(column, value ? '1' : '0')
      } else if (typeof value === 'number') {
        setSetting(column, String(value))
      } else if (typeof value === 'string') {
        setSetting(column, value)
      } else if (value !== undefined) {
        setSetting(column, JSON.stringify(value))
      }
    }
  })
}

export function registerSettingsHandlers(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle('settings:get', (): AppSettings => readSettings())

  ipcMain.handle('settings:update', (_event, partial: AppSettingsUpdate): AppSettings => {
    writeSettings(partial)
    return readSettings()
  })

  ipcMain.handle('settings:setResume', (_event, recordingId: number | null, positionSeconds: number): void => {
    // A NaN or Infinity position must never be stored (E-79).
    if (recordingId && !Number.isFinite(positionSeconds)) return
    getDb().transaction(() => {
      setSetting('last_recording_id', recordingId ? String(recordingId) : '')
      setSetting('last_position_seconds', recordingId ? String(positionSeconds) : '0')
    })
  })

  ipcMain.handle('settings:selectRootFolder', async (): Promise<string | null> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: 'Choose your cardiac data folder' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    const folder = result.filePaths[0]
    setSetting('root_folder', folder)
    return folder
  })

  ipcMain.handle('settings:pickFolder', async (_event, title: string): Promise<string | null> => {
    const win = getWindow()
    const options = { properties: ['openDirectory' as const], title: title || 'Choose a folder' }
    const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })
}
