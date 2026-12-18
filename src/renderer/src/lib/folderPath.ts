/** Strips trailing path separators and lower-cases, for comparing folder paths on this Windows-only app's case-insensitive filesystem. */
export function normalizeFolderPath(path: string): string {
  // Either separator names the same folder on Windows (F60).
  return path.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}

/** A folder put first in a recent-folders list: an entry naming the same folder is dropped, at most `max` kept (F86, T34). */
export function pushRecentFolder(list: readonly string[], folder: string, max = 5): string[] {
  const norm = normalizeFolderPath(folder)
  return [folder, ...list.filter((f) => normalizeFolderPath(f) !== norm)].slice(0, max)
}

/**
 * The value from `candidates` closest to `value`, so a value left over from a removed choice (a stored
 * `4` or `0.75`) still shows a selection. A tie goes to the first candidate (T38): with ascending lists,
 * the lower one.
 */
export function nearest(value: number, candidates: readonly number[]): number {
  return candidates.reduce((best, cur) => (Math.abs(cur - value) < Math.abs(best - value) ? cur : best), candidates[0])
}
