import { useEffect, useState } from 'react'
import type { Annotation } from '@shared/types'
import { toFileUrl } from './fileUrl'
import { pictureFilterCss, wantsCleanBase, type SideView } from './sideView'

export interface ShownPicture {
  /** What the <img> should load. */
  src: string | null
  /** The clean base is asked for (what the projector is told); `showsBase`: it has loaded and is what the <img> paints. */
  wantsBase: boolean
  showsBase: boolean
  /** The file on disk already has its brightness in it. */
  viewInFile: boolean
  /** The filter for the image painted now, on screen and in a capture of it. */
  filter: string
  onLoad: () => void
  /** True when it was the base that failed: the file is shown instead. */
  onError: () => boolean
}

/**
 * Which image of a picture one side shows, and under which filter (N84; rules in `sideView.ts`).
 * `viewSeededFor` is the recording whose saved brightness this side has taken. For a video only `filter` matters.
 */
export function useShownPicture(input: {
  recordingId: number | null
  fileSrc: string | null
  annotation: Annotation | null
  viewSeededFor: number | null
  drawing: boolean
  view: Pick<SideView, 'brightness' | 'contrast'>
  /** Changes when files were overwritten: a base that failed is tried again. */
  version: number
}): ShownPicture {
  const { recordingId, fileSrc, annotation, viewSeededFor, drawing, view, version } = input
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
  const [failedBase, setFailedBase] = useState<string | null>(null)
  const basePath = annotation?.basePath ?? null
  useEffect(() => setFailedBase(null), [recordingId, basePath, version])

  const seeded = recordingId !== null && viewSeededFor === recordingId
  // Still true while the annotation is being read again.
  const viewInFile = seeded || annotation !== null
  const wantsBase = !!fileSrc && annotation !== null && failedBase !== basePath && wantsCleanBase({ drawing, seeded, view, savedView: annotation.view })
  const baseSrc = basePath !== null ? toFileUrl(basePath) : null
  const src = wantsBase ? baseSrc : fileSrc
  // Until the other image has loaded, the browser keeps painting the one before it.
  const showsBase = baseSrc !== null && loadedSrc === baseSrc
  return {
    src,
    wantsBase,
    showsBase,
    viewInFile,
    filter: pictureFilterCss(view, { base: showsBase, viewInFile }),
    onLoad: () => setLoadedSrc(src),
    onError: () => {
      if (wantsBase) setFailedBase(basePath)
      return wantsBase
    }
  }
}
