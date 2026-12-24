import { readFileSync } from 'node:fs'
import { parseAnnotationView } from '@shared/annotationView'
import type { AnnotationView } from '@shared/types'
import { DAMAGED_PACKAGE_MESSAGE } from './importShape'
import { UNSAFE_PACKAGE_MESSAGE, packageFile } from './packagePaths'

export interface PackageAnnotation {
  mediaPath: string
  shapesJson: string
  basePath: string
  view: AnnotationView | null
}

/** The package's editable drawings (v3). Throws, refusing the package, when `annotations.json` is damaged. */
export function readAnnotations(folderPath: string): PackageAnnotation[] {
  // A link inside the package that leads outside it is refused like any other unsafe path (E-67).
  const path = packageFile(folderPath, 'annotations.json')
  if (!path) throw new Error(UNSAFE_PACKAGE_MESSAGE)
  let text: string
  try {
    text = readFileSync(path, 'utf-8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [] // Older packages have no annotations.json.
    throw err
  }
  // F5: a damaged annotations.json refuses the package like any other damaged JSON, rather than
  // silently importing it without its drawings.
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    console.warn(`[import] refusing a package: unreadable annotations.json (${(err as Error).message})`)
    throw new Error(DAMAGED_PACKAGE_MESSAGE)
  }
  if (!Array.isArray(parsed)) throw new Error(DAMAGED_PACKAGE_MESSAGE)
  return (parsed as { mediaPath: unknown; shapesJson: unknown; basePath: unknown; view?: unknown }[])
    .filter(
      (a): a is { mediaPath: string; shapesJson: string; basePath: string; view?: unknown } =>
        typeof a?.mediaPath === 'string' && typeof a?.shapesJson === 'string' && typeof a?.basePath === 'string' && /^annotations\/[^\\/]+\.png$/.test(a.basePath)
    )
    // D9: the brightness/contrast baked into the picture (absent in older packages).
    .map((a) => ({ mediaPath: a.mediaPath, shapesJson: a.shapesJson, basePath: a.basePath, view: parseAnnotationView(a.view ?? null) }))
}
