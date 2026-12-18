/** In-flight abortable previews, by the renderer's token. Electron-free so it can be unit-tested. */
export interface PreviewRegistry {
  /** Registers `token` and returns its controller; a run still holding the same token is aborted first (F33). */
  start(token: string): AbortController
  /** Removes `token` once its call settled (only if it still owns the slot). */
  finish(token: string, controller: AbortController): void
  /** Aborts and forgets `token`; a no-op for an unknown or settled token. */
  cancel(token: string): void
}

export function createPreviewRegistry(): PreviewRegistry {
  const previews = new Map<string, AbortController>()
  return {
    start(token) {
      previews.get(token)?.abort()
      const controller = new AbortController()
      previews.set(token, controller)
      return controller
    },
    finish(token, controller) {
      if (previews.get(token) === controller) previews.delete(token)
    },
    cancel(token) {
      previews.get(token)?.abort()
      previews.delete(token)
    }
  }
}
