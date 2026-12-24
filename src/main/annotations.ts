import { app } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, statSync, renameSync, unlinkSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { getDb } from './db'
import { refreshThumbnailWith } from './annotationThumb'
import { thumbCachePath } from './ffmpeg'
import { probeAndThumbnail } from './recordings'
import type { Annotation, AnnotationView } from '@shared/types'
import { parseAnnotationView } from '@shared/annotationView'
import { findOrphanedBaseNames, mayDeleteReplacedBase } from './annotationBases'

interface AnnotationRow {
  id: number
  recording_id: number
  base_path: string
  shapes_json: string
  created_at: string
  updated_at: string
  view_json?: string | null
}

function toAnnotation(row: AnnotationRow): Annotation {
  return {
    recordingId: row.recording_id,
    basePath: row.base_path,
    shapesJson: row.shapes_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    view: parseAnnotationView(row.view_json ?? null)
  }
}

export function getAnnotation(recordingId: number): Annotation | null {
  const row = getDb().prepare('SELECT * FROM annotations WHERE recording_id = ?').get(recordingId) as
    | AnnotationRow
    | undefined
  return row ? toAnnotation(row) : null
}

/**
 * Creates the annotation row for a just-minted annotated picture (or one just
 * imported from a v3 package, which brings its own base). Otherwise only ever
 * called by `saveAnnotatedFrame` for a recording id it has just inserted, so
 * no conflict handling is needed (AD-10: creation happens only there).
 */
export function createAnnotation(
  recordingId: number,
  shapesJson: string,
  basePath: string,
  /** Inside a transaction that may still roll back, keep the replaced base on disk (the startup sweep removes it once unreferenced). */
  options: { keepReplacedBase?: boolean; view?: AnnotationView | null } = {}
): Annotation {
  const now = new Date().toISOString()
  const previousBase = getAnnotation(recordingId)?.basePath ?? null
  // Upsert: `insertCaptureRecording` can reuse an existing recordings row
  // (ON CONFLICT(file_path)), which may already carry a stale annotation.
  getDb()
    .prepare(
      `INSERT INTO annotations (recording_id, base_path, shapes_json, created_at, updated_at, view_json) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(recording_id) DO UPDATE SET base_path = excluded.base_path, shapes_json = excluded.shapes_json, updated_at = excluded.updated_at, view_json = excluded.view_json`
    )
    .run(recordingId, basePath, shapesJson, now, now, viewJson(options.view))
  if (previousBase && mayDeleteReplacedBase({ previousBase, newBase: basePath, keepReplacedBase: options.keepReplacedBase, unsavedToDisk: getDb().isDirty() })) {
    try {
      // The replaced row's base is no longer referenced by anything.
      if (existsSync(previousBase)) unlinkSync(previousBase)
    } catch {
      // Left for the startup sweep.
    }
  }
  return getAnnotation(recordingId)!
}

function viewJson(view: AnnotationView | null | undefined): string | null {
  const parsed = parseAnnotationView(view ?? null)
  return parsed ? JSON.stringify(parsed) : null
}

/**
 * Updates an existing annotation's shapes (and, when given, the brightness/contrast baked in with them,
 * D9) -- `base_path` is immutable. Returns null (and changes nothing) if the recording has no annotation.
 */
export function updateAnnotationShapes(recordingId: number, shapesJson: string, view?: AnnotationView | null): Annotation | null {
  if (view === undefined) {
    getDb()
      .prepare('UPDATE annotations SET shapes_json = ?, updated_at = ? WHERE recording_id = ?')
      .run(shapesJson, new Date().toISOString(), recordingId)
  } else {
    getDb()
      .prepare('UPDATE annotations SET shapes_json = ?, updated_at = ?, view_json = ? WHERE recording_id = ?')
      .run(shapesJson, new Date().toISOString(), viewJson(view), recordingId)
  }
  return getAnnotation(recordingId)
}

/**
 * Regenerates a picture's thumbnail after its file was overwritten in place.
 * `ffmpeg.ts`'s thumbnail cache is keyed on path + size + mtime, so a rewrite
 * normally gets a fresh key; the cached file for the current key is still
 * replaced in case size and mtime came out unchanged.
 */
export async function refreshThumbnail(recordingId: number, filePath: string): Promise<void> {
  await refreshThumbnailWith({
    cachedPath: thumbCachePath(filePath),
    exists: existsSync,
    rename: renameSync,
    remove: unlinkSync,
    regenerate: async () => (await probeAndThumbnail(filePath, 'image')).thumbPath,
    setThumb: (thumbPath) => {
      getDb().prepare('UPDATE recordings SET thumb_path = ? WHERE id = ?').run(thumbPath, recordingId)
    }
  })
}

/**
 * Directory holding every annotation's hidden pristine base image. Lives in
 * userData, never in a patient folder, so a library rescan can't import a
 * base as a visible recording.
 */
function annotationBasesDir(): string {
  const dir = join(app.getPath('userData'), 'annotation-bases')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** A fresh, unique path inside `annotationBasesDir()` for one base image. */
export function newAnnotationBasePath(): string {
  return join(annotationBasesDir(), `${randomUUID()}.png`)
}

/**
 * Deletes stale base images in `annotationBasesDir()` that no `annotations`
 * row references -- orphaned when `createAnnotation`'s upsert replaced a
 * row's base before that cleanup existed, or when a save wrote a base but then
 * failed to record its row. Run once at startup. Safety rails: matched by file
 * name (bases are flat `<uuid>.png`, so a relocated userData path can't make a
 * live base look orphaned); nothing is deleted while the table has no rows
 * (a missing/reset database must not wipe every base); only files older than
 * `minAgeMs` go, so a save that is mid-way through writing a new base is never
 * touched. Returns how many files were removed; failures are skipped.
 */
export function sweepOrphanedAnnotationBases(minAgeMs = 24 * 60 * 60 * 1000): number {
  const dir = annotationBasesDir()
  const rows = getDb().prepare('SELECT base_path FROM annotations').all() as { base_path: string }[]
  const files = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => {
      const file = join(dir, d.name)
      let mtimeMs = Date.now()
      try {
        mtimeMs = statSync(file).mtimeMs
        // A future mtime would keep an orphan "new" for ever: restamp it, so it ages from now (F12).
        if (mtimeMs > Date.now()) {
          const now = new Date()
          utimesSync(file, now, now)
          mtimeMs = now.getTime()
        }
      } catch {
        // Unknown age -- treat as brand new (kept).
      }
      return { name: d.name, mtimeMs }
    })
  let removed = 0
  for (const name of findOrphanedBaseNames(files, rows.map((r) => r.base_path), Date.now(), minAgeMs)) {
    try {
      unlinkSync(join(dir, name))
      removed++
    } catch {
      // Locked or already gone -- try again next start.
    }
  }
  if (removed > 0) console.info(`[annotations] removed ${removed} orphaned annotation base image(s)`)
  return removed
}
