import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pictureFolderCandidates } from './pictureFolders'

const base = {
  besideVideo: join('D:', 'Data', '1042 Jane Doe 2024-03'),
  visitFolder: join('D:', 'Data', '1042 Jane Doe 2024-03'),
  rootFolder: join('D:', 'Data'),
  appDataFolder: join('C:', 'AppData', 'ECM Player')
}

describe('pictureFolderCandidates', () => {
  it('prefers beside the video, then visit images, data-folder images, app data images', () => {
    expect(pictureFolderCandidates({ ...base, preferImagesFolder: false })).toEqual([
      base.besideVideo,
      join(base.visitFolder, 'images'),
      join(base.rootFolder, 'images'),
      join(base.appDataFolder, 'images')
    ])
  })

  it('prefers the visit images folder when the setting is on, without listing it twice', () => {
    expect(pictureFolderCandidates({ ...base, preferImagesFolder: true })).toEqual([
      join(base.visitFolder, 'images'),
      join(base.rootFolder, 'images'),
      join(base.appDataFolder, 'images')
    ])
  })

  it('falls back to beside the video when there is no visit folder, even with the setting on', () => {
    const out = pictureFolderCandidates({ ...base, visitFolder: null, rootFolder: null, preferImagesFolder: true })
    expect(out).toEqual([base.besideVideo, join(base.appDataFolder, 'images')])
  })
})
