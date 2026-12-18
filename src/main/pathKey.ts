// Electron-free. Windows paths that differ only by case or separator name the
// same file, so compare them through this key (E-33). Not a schema change: the
// stored path stays as given.
export function pathKey(p: string, platform: NodeJS.Platform | string = process.platform): string {
  return platform === 'win32' ? p.replace(/\//g, '\\').toLowerCase() : p
}

/**
 * The same comparison in SQL (F10): `sql` matches `column` against one `?` parameter, which must be
 * passed through `param`. On Windows it ignores case (ASCII) and `/` vs `\`.
 */
export function pathMatchSql(column: string, platform: NodeJS.Platform | string = process.platform): { sql: string; param: (p: string) => string } {
  return platform === 'win32'
    ? { sql: `REPLACE(${column}, '/', '\\') = ? COLLATE NOCASE`, param: (p) => p.replace(/\//g, '\\') }
    : { sql: `${column} = ?`, param: (p) => p }
}
