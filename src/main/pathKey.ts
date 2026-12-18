// Electron-free. Windows paths that differ only by case or separator name the
// same file, so compare them through this key (E-33). Not a schema change: the
// stored path stays as given.
export function pathKey(p: string, platform: NodeJS.Platform | string = process.platform): string {
  return platform === 'win32' ? p.replace(/\//g, '\\').toLowerCase() : p
}

/**
 * The same comparison in SQL (F10): `sql` matches `column` against the parameters `params(p)` gives. On
 * Windows it ignores case (ASCII) and finds the path spelt with either separator, written so the
 * `COLLATE NOCASE` index on the column can still be used.
 */
export function pathMatchSql(column: string, platform: NodeJS.Platform | string = process.platform): { sql: string; params: (p: string) => string[] } {
  return platform === 'win32'
    ? { sql: `${column} COLLATE NOCASE IN (?, ?)`, params: (p) => [p.replace(/\//g, '\\'), p.replace(/\\/g, '/')] }
    : { sql: `${column} = ?`, params: (p) => [p] }
}
