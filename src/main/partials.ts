import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs'
import { join, parse } from 'node:path'
import { runOrUndo } from '@shared/exportContents'
import { writeAll } from './writeAll'

// Registry of partly written outputs in folders the app doesn't own (a
// converter `.part` copy in a patient's visit folder, an export folder on a
// USB drive). Those can't be found by listing directories, so each writer
// registers its partial before writing and unregisters it once it is final
// (or removed). Whatever is still listed after a crash or quit is removed at
// the next startup / on quit. Only paths this app registered are ever deleted,
// and an entry is dropped only once its removal succeeded (a file still
// locked on Windows is retried next time).
//
// Kept free of Electron so it can be unit-tested: `index.ts` passes the
// userData folder via `configurePartials` before anything registers.

/** Windows paths are case-insensitive. */
function samePath(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

/** The list with `path` added once (no duplicates, case-insensitive). */
export function withPartial(list: readonly string[], path: string): string[] {
  return list.some((p) => samePath(p, path)) ? [...list] : [...list, path]
}

/** The list without `path` (case-insensitive). */
export function withoutPartial(list: readonly string[], path: string): string[] {
  return list.filter((p) => !samePath(p, path))
}

/** Reads a stored registry, tolerating a missing/garbled file: only non-empty strings, deduped. */
export function parsePartials(raw: string | null): string[] {
  if (!raw) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  let out: string[] = []
  for (const p of parsed) if (typeof p === 'string' && p.length > 0) out = withPartial(out, p)
  return out
}

/** Tries `remove` on every entry; returns the entries whose removal failed (they stay registered). */
export function sweepList(list: readonly string[], remove: (path: string) => void): string[] {
  const kept: string[] = []
  for (const path of list) {
    try {
      remove(path)
    } catch {
      kept.push(path)
    }
  }
  return kept
}

let registryFile: string | null = null
let entries: string[] = []
/** The file on disk may not match `entries` (a persist failed); retried on the next change or sweep. */
let dirty = false

/** Writes `entries` to disk; returns whether it worked. A failure sets `dirty` so the next change or sweep retries. */
function persist(): boolean {
  if (!registryFile) return false
  try {
    const tmp = `${registryFile}.tmp`
    // fsync before the rename, so a power loss leaves the old or the new registry, never an empty one.
    const fd = openSync(tmp, 'w')
    try {
      const bytes = Buffer.from(JSON.stringify(entries), 'utf8')
      // writeSync may write less than asked (F16).
      writeAll((offset, length) => writeSync(fd, bytes, offset, length), 0, bytes.length)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(tmp, registryFile)
    dirty = false
    return true
  } catch {
    // The in-memory list still drives the on-quit sweep; the disk copy is retried later.
    dirty = true
    return false
  }
}

/** On a drive that isn't there now the partial may still exist: it stays registered until the drive is back (N18). */
export function driveIsAway(path: string, exists: (path: string) => boolean = existsSync): boolean {
  return !exists(parse(path).root)
}

function removePath(path: string): void {
  // `force` would take the missing drive for a removed file.
  if (driveIsAway(path)) throw new Error('The drive is not connected.')
  rmSync(path, { recursive: true, force: true })
}

/** Points the registry at `<dir>/partial-outputs.json` and loads what a previous run left there. */
export function configurePartials(dir: string): void {
  registryFile = join(dir, 'partial-outputs.json')
  let raw: string | null = null
  try {
    raw = readFileSync(registryFile, 'utf8')
  } catch {
    raw = null
  }
  const stored = parsePartials(raw)
  let merged = stored
  for (const p of entries) merged = withPartial(merged, p)
  entries = merged
  // Entries registered before configuration are not on disk yet.
  dirty = merged.length !== stored.length
}

/** Records a partial output before anything is written to it. */
export function registerPartial(path: string): void {
  entries = withPartial(entries, path)
  persist()
}

/** Forgets a partial that became final, or was removed by its writer. */
export function unregisterPartial(path: string): void {
  const next = withoutPartial(entries, path)
  if (next.length === entries.length) {
    if (dirty) persist()
    return
  }
  entries = next
  persist()
}

/** Removes one registered partial now; it stays registered if removal fails. */
export function discardPartial(path: string): void {
  try {
    removePath(path)
  } catch {
    return
  }
  unregisterPartial(path)
}

/**
 * Removes every registered partial (startup, quit); entries that can't be
 * removed are kept for next time. Persists even with an empty list when an
 * earlier persist failed, so a stale file can't name a path that became final.
 */
export function sweepPartials(): void {
  if (entries.length === 0 && !dirty) return
  entries = sweepList(entries, removePath)
  persist()
}

/**
 * Runs `work` with `path` registered as a partial. On success it is
 * unregistered. On failure `undo` runs (removing the partial) and the entry is
 * dropped only if `undo` succeeded with the drive still there; the error is rethrown -- `runOrUndo`'s,
 * which names a failed undo.
 */
export async function withRegisteredPartial<T>(path: string, work: () => Promise<T>, undo: () => Promise<unknown>): Promise<T> {
  registerPartial(path)
  const result = await runOrUndo(work, async () => {
    await undo()
    if (!driveIsAway(path)) unregisterPartial(path)
  })
  unregisterPartial(path)
  return result
}

/** Test hook: the current in-memory list. */
export function registeredPartials(): readonly string[] {
  return entries
}
