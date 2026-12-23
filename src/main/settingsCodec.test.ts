import { describe, expect, it } from 'vitest'
import { readSettings, writeResume, writeSettings } from './settingsCodec'
import type { AppSettingsUpdate } from '@shared/types'

function store(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  return {
    values,
    get: (key: string) => values.get(key) ?? null,
    set: (key: string, value: string) => void values.set(key, value)
  }
}

describe('readSettings', () => {
  it('gives the defaults for an empty table', () => {
    expect(readSettings(store().get)).toEqual({
      sourceFolders: [],
      lastRecordingId: null,
      lastPositionSeconds: null,
      textSize: 'medium',
      fileListPosition: 'right',
      hidePatientNames: false,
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
    })
  })

  it('falls back on empty or garbage stored values (CR-27)', () => {
    for (const bad of ['', '  ', 'abc', 'NaN', 'Infinity', 'null']) {
      const s = store({ playback_speed: bad, play_all_picture_duration_seconds: bad, auto_advance_picture_seconds: bad, text_size: bad })
      const read = readSettings(s.get)
      expect([read.playbackSpeed, read.playAllPictureDurationSeconds, read.autoAdvancePictureSeconds, read.textSize]).toEqual([1, 5, 5, 'medium'])
    }
  })

  it('keeps 0 for auto-advance, which means "skip pictures"', () => {
    expect(readSettings(store({ auto_advance_picture_seconds: '0' }).get).autoAdvancePictureSeconds).toBe(0)
  })
})

describe('writeSettings', () => {
  it('round-trips every settable key', () => {
    const s = store()
    const update: AppSettingsUpdate = {
      textSize: 'large',
      fileListPosition: 'left',
      hidePatientNames: true,
      saveCapturesToImagesFolder: true,
      firstRunTips: false,
      playAllPictureDurationSeconds: 10,
      afterVideoEndsMode: 'random',
      autoAdvancePictureSeconds: 0,
      playbackSpeed: 0.5,
      wheelStepFramesEnabled: false,
      rememberPosition: false,
      recentExportFolders: ['a'],
      recentImportFolders: ['b'],
      rememberLastExportFolder: false,
      compareSearchFolders: ['c']
    }
    writeSettings(s.set, update)
    expect(readSettings(s.get)).toMatchObject(update)
  })

  it('refuses NaN, Infinity, null and unknown choices, keeping the old value', () => {
    const s = store({ playback_speed: '2', after_video_ends_mode: 'stop', hide_patient_names: '1' })
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, null, 'x', 0]) {
      writeSettings(s.set, { playbackSpeed: value, afterVideoEndsMode: value, hidePatientNames: value } as unknown as AppSettingsUpdate)
    }
    expect([...s.values]).toEqual([['playback_speed', '2'], ['after_video_ends_mode', 'stop'], ['hide_patient_names', '1']])
  })

  it('ignores a null or non-object update (F46)', () => {
    const s = store({ playback_speed: '2' })
    expect(() => writeSettings(s.set, null as unknown as AppSettingsUpdate)).not.toThrow()
    writeSettings(s.set, 'x' as unknown as AppSettingsUpdate)
    expect([...s.values]).toEqual([['playback_speed', '2']])
  })

  it('reads importedPackages through the validating parser, dropping malformed entries (F9)', () => {
    expect(readSettings(store({ imported_packages: '[{"id":5},"x"]' }).get).importedPackages).toEqual([])
  })
})

describe('writeResume', () => {
  it('stores a position, and clears it with no recording', () => {
    const s = store()
    writeResume(s.set, 7, 12.5)
    expect(readSettings(s.get)).toMatchObject({ lastRecordingId: 7, lastPositionSeconds: 12.5 })
    writeResume(s.set, null, 0)
    expect(readSettings(s.get).lastRecordingId).toBeNull()
  })

  it('never stores a position that is not finite (E-79)', () => {
    const s = store()
    writeResume(s.set, 7, Number.NaN)
    writeResume(s.set, 7, Number.POSITIVE_INFINITY)
    expect(s.values.size).toBe(0)
  })
})
