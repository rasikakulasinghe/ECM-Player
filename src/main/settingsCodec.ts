import type { AfterVideoEndsMode, AppSettings, AppSettingsUpdate, FileListPosition, TextSize } from '@shared/types'
import { parseImportedPackages } from './importDedupe'
import { readSourceFolders } from './sourceFolders'

// Electron-free translation between the `settings` table's text values and `AppSettings` (CR-27, CR-64).

export type GetSetting = (key: string) => string | null
export type SetSetting = (key: string, value: string) => void

const TEXT_SIZES: readonly TextSize[] = ['small', 'medium', 'large']
const FILE_LIST_POSITIONS: readonly FileListPosition[] = ['left', 'right']
const AFTER_VIDEO_MODES: readonly AfterVideoEndsMode[] = ['stop', 'loop', 'next', 'random']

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

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return allowed.includes(value as T)
}

// What each numeric setting accepts: a speed or a dwell of 0 would stall playback, while 0 for
// auto-advance means "skip pictures".
const positive = (n: number): boolean => n > 0
const notNegative = (n: number): boolean => n >= 0

export function readSettings(get: GetSetting): AppSettings {
  const num = (key: string, fallback: number, accepts: (n: number) => boolean): number => {
    const raw = get(key)
    if (raw === null || raw.trim() === '') return fallback
    const n = Number(raw)
    return Number.isFinite(n) && accepts(n) ? n : fallback
  }
  const choice = <T extends string>(key: string, allowed: readonly T[], fallback: T): T => {
    const raw = get(key)
    return oneOf(raw, allowed) ? raw : fallback
  }
  const optionalNumber = (key: string): number | null => {
    const raw = get(key)
    const n = raw ? Number(raw) : Number.NaN
    return Number.isFinite(n) ? n : null
  }
  return {
    sourceFolders: readSourceFolders(get),
    lastRecordingId: optionalNumber('last_recording_id'),
    lastPositionSeconds: optionalNumber('last_position_seconds'),

    textSize: choice('text_size', TEXT_SIZES, 'medium'),
    fileListPosition: choice('file_list_position', FILE_LIST_POSITIONS, 'right'),
    hidePatientNames: get('hide_patient_names') === '1',
    saveCapturesToImagesFolder: get('save_captures_to_images_folder') === '1',
    firstRunTips: get('first_run_tips') !== '0',

    playAllPictureDurationSeconds: num('play_all_picture_duration_seconds', 5, positive),
    afterVideoEndsMode: choice('after_video_ends_mode', AFTER_VIDEO_MODES, 'next'),
    autoAdvancePictureSeconds: num('auto_advance_picture_seconds', 5, notNegative),
    playbackSpeed: num('playback_speed', 1, positive),
    wheelStepFramesEnabled: get('wheel_step_frames') !== '0',
    rememberPosition: get('remember_position') !== '0',

    recentExportFolders: stringList(parseJson<unknown>(get('recent_export_folders'), [])),
    recentImportFolders: stringList(parseJson<unknown>(get('recent_import_folders'), [])),
    // F9: validated like everywhere else the list is read, not a bare cast.
    importedPackages: parseImportedPackages(get('imported_packages')),
    rememberLastExportFolder: get('remember_last_export_folder') !== '0',

    compareSearchFolders: stringList(parseJson<unknown>(get('compare_search_folders'), []))
  }
}

/** Per settable key: its column, and the stored text for a value (null = refused). */
type Encoder = [column: string, encode: (value: unknown) => string | null]

const flag = (value: unknown): string | null => (typeof value === 'boolean' ? (value ? '1' : '0') : null)
const number =
  (accepts: (n: number) => boolean) =>
  (value: unknown): string | null =>
    typeof value === 'number' && Number.isFinite(value) && accepts(value) ? String(value) : null
const enumValue =
  (allowed: readonly string[]) =>
  (value: unknown): string | null =>
    oneOf(value, allowed) ? value : null
const list = (value: unknown): string | null => (Array.isArray(value) ? JSON.stringify(stringList(value)) : null)

const SETTABLE: Record<keyof AppSettingsUpdate, Encoder> = {
  textSize: ['text_size', enumValue(TEXT_SIZES)],
  fileListPosition: ['file_list_position', enumValue(FILE_LIST_POSITIONS)],
  hidePatientNames: ['hide_patient_names', flag],
  saveCapturesToImagesFolder: ['save_captures_to_images_folder', flag],
  firstRunTips: ['first_run_tips', flag],
  playAllPictureDurationSeconds: ['play_all_picture_duration_seconds', number(positive)],
  afterVideoEndsMode: ['after_video_ends_mode', enumValue(AFTER_VIDEO_MODES)],
  autoAdvancePictureSeconds: ['auto_advance_picture_seconds', number(notNegative)],
  playbackSpeed: ['playback_speed', number(positive)],
  wheelStepFramesEnabled: ['wheel_step_frames', flag],
  rememberPosition: ['remember_position', flag],
  recentExportFolders: ['recent_export_folders', list],
  recentImportFolders: ['recent_import_folders', list],
  rememberLastExportFolder: ['remember_last_export_folder', flag],
  compareSearchFolders: ['compare_search_folders', list]
}

/** Stores the settable keys of `partial`; a value of the wrong kind is refused and the old one stays. */
export function writeSettings(set: SetSetting, partial: AppSettingsUpdate): void {
  // F46: a null or non-object update changes nothing.
  if (!partial || typeof partial !== 'object') return
  for (const [key, [column, encode]] of Object.entries(SETTABLE) as [keyof AppSettingsUpdate, Encoder][]) {
    if (!(key in partial)) continue
    const stored = encode(partial[key])
    if (stored !== null) set(column, stored)
  }
}

/** Stores where to resume; no recording clears it. A NaN or Infinity position is never stored (E-79). */
export function writeResume(set: SetSetting, recordingId: number | null, positionSeconds: number): void {
  if (recordingId && !Number.isFinite(positionSeconds)) return
  set('last_recording_id', recordingId ? String(recordingId) : '')
  set('last_position_seconds', recordingId ? String(positionSeconds) : '0')
}
