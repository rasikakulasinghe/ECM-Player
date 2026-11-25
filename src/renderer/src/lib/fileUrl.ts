/** Converts an absolute filesystem path (as returned by the main process) into a `file://` URL the renderer's <video>/<img> tags can load. */
export function toFileUrl(path: string): string {
  const normalized = path.replace(/\\/g, '/')
  const withSlash = normalized.startsWith('/') ? normalized : `/${normalized}`
  return `file://${encodeURI(withSlash)}`
}
