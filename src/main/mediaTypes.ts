export const VIDEO_EXT = new Set(['.avi', '.mp4', '.mov', '.mkv', '.webm'])
export const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.bmp', '.tif', '.tiff'])

export function classify(ext: string): 'video' | 'image' | 'other' {
  const lower = ext.toLowerCase()
  if (VIDEO_EXT.has(lower)) return 'video'
  if (IMAGE_EXT.has(lower)) return 'image'
  return 'other'
}
