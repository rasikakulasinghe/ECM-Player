// Electron-free rules for what a window may open or navigate to (BUG-REVIEW A-16).

/** Only web links and mail links may be handed to the operating system. */
export function isAllowedExternalUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'https:' || protocol === 'mailto:'
  } catch {
    return false
  }
}

/**
 * True when `target` is the app's own page: the dev server origin, or the packaged index.html
 * (query strings such as the projector's `?projector=1` are allowed). Anything else is a navigation
 * the window must refuse.
 */
export function isOwnPage(target: string, devServerUrl: string | undefined, indexFileUrl: string): boolean {
  let t: URL
  try {
    t = new URL(target)
  } catch {
    return false
  }
  if (devServerUrl) {
    try {
      if (t.origin === new URL(devServerUrl).origin) return true
    } catch {
      // Fall through to the packaged check.
    }
  }
  try {
    const own = new URL(indexFileUrl)
    return t.protocol === 'file:' && t.pathname === own.pathname
  } catch {
    return false
  }
}
