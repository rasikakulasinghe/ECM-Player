import { join } from 'node:path'

/**
 * Where a newly saved picture may go, in order (guide §5): the preferred
 * folder -- beside the video, or the visit's `images` folder when Settings ›
 * "Save pictures in the images folder" is on -- then the fallbacks for when
 * that can't be written (a CD, no permission, a full drive): the visit's
 * `images` folder, the source folder's `images` folder, and finally the app's
 * own data folder. Duplicates are dropped.
 */
export function pictureFolderCandidates(opts: {
  besideVideo: string
  visitFolder: string | null
  rootFolder: string | null
  appDataFolder: string
  preferImagesFolder: boolean
}): string[] {
  const visitImages = opts.visitFolder ? join(opts.visitFolder, 'images') : null
  const rootImages = opts.rootFolder ? join(opts.rootFolder, 'images') : null
  const preferred = opts.preferImagesFolder && visitImages ? visitImages : opts.besideVideo
  const all = [preferred, visitImages, rootImages, join(opts.appDataFolder, 'images')].filter((d): d is string => !!d)
  return [...new Set(all)]
}
