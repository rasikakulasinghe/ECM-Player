/**
 * Pure part of the annotation-base sweep. Bases are flat `<uuid>.png` files, so
 * they're matched by file name (case-insensitively) rather than full path.
 * Returns nothing when no base is referenced at all -- an empty or reset
 * database must never cause every base to be deleted -- and keeps any file
 * younger than `minAgeMs`.
 */
export function findOrphanedBaseNames(
  files: readonly { name: string; mtimeMs: number }[],
  referencedBasePaths: readonly string[],
  nowMs: number,
  minAgeMs: number
): string[] {
  if (referencedBasePaths.length === 0) return []
  const referenced = new Set(referencedBasePaths.map((p) => baseName(p).toLowerCase()))
  return files
    .filter((f) => f.name.toLowerCase().endsWith('.png'))
    .filter((f) => !referenced.has(f.name.toLowerCase()))
    .filter((f) => nowMs - f.mtimeMs >= minAgeMs)
    .map((f) => f.name)
}

/** Last path segment, for either separator (stored paths may be Windows or POSIX). */
function baseName(p: string): string {
  const parts = p.split(/[\\/]/)
  return parts[parts.length - 1] ?? p
}
