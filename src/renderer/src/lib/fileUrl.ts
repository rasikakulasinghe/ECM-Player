/**
 * Converts an absolute filesystem path (as returned by the main process) into a `file://` URL the renderer's <video>/<img> tags can load.
 * `version`, when non-zero, is appended as `?v=` so a file overwritten at the same path is re-read instead of served from cache.
 */
export function toFileUrl(path: string, version?: number): string {
  const normalized = path.replace(/\\/g, '/')
  const withSlash = normalized.startsWith('/') ? normalized : `/${normalized}`
  // encodeURI leaves `?` and `#` alone; in a path they'd start a query/fragment.
  const encoded = encodeURI(withSlash).replace(/\?/g, '%3F').replace(/#/g, '%23')
  return `file://${encoded}${version ? `?v=${version}` : ''}`
}
