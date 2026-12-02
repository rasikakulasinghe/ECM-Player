// Electron-free. Windows paths that differ only by case or separator name the
// same file, so compare them through this key (E-33). Not a schema change: the
// stored path stays as given.
export function pathKey(p: string, platform: NodeJS.Platform | string = process.platform): string {
  return platform === 'win32' ? p.replace(/\//g, '\\').toLowerCase() : p
}
