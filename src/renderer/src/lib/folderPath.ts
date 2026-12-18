/** Strips trailing path separators and lower-cases, for comparing folder paths on this Windows-only app's case-insensitive filesystem. */
export function normalizeFolderPath(path: string): string {
  // Either separator names the same folder on Windows (F60).
  return path.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}
