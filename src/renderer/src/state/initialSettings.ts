import type { AppSettings } from '@shared/types'

/** What the app goes by until its settings have been read, and for good if they can't be (N71). */
export const INITIAL_SETTINGS: AppSettings = {
  sourceFolders: [],
  lastRecordingId: null,
  lastPositionSeconds: null,
  textSize: 'medium',
  fileListPosition: 'right',
  // Unlike a new install's own setting: not knowing it must never show a name.
  hidePatientNames: true,
  saveCapturesToImagesFolder: false,
  firstRunTips: true,
  playAllPictureDurationSeconds: 5,
  afterVideoEndsMode: 'next',
  autoAdvancePictureSeconds: 5,
  playbackSpeed: 1,
  wheelStepFramesEnabled: true,
  rememberPosition: true,
  recentExportFolders: [],
  recentImportFolders: [],
  importedPackages: [],
  rememberLastExportFolder: true,
  compareSearchFolders: []
}

/** A first run is a settings file that was read and holds no source folder, not one that couldn't be read. */
export function isFirstRun(settingsLoaded: boolean, settings: Pick<AppSettings, 'sourceFolders'>): boolean {
  return settingsLoaded && settings.sourceFolders.length === 0
}
