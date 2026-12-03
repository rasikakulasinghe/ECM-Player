import type { ProjectorSyncPayload } from '@shared/types'

/**
 * What the projector window is sent: the main window's latest sync merged with the blank flag, so
 * toggling blank doesn't wait for a sync and a sync (including one for another file) doesn't lift an
 * active blank. Electron-free; `ipc/projector.ts` supplies `send`.
 */
export function createProjectorRelay(send: (payload: ProjectorSyncPayload) => void) {
  let latest: ProjectorSyncPayload | null = null
  let blank = false
  /** Sends the latest sync again (nothing before the first one). */
  const replay = (): void => {
    if (latest) send({ ...latest, blank })
  }
  return {
    sync(payload: ProjectorSyncPayload): void {
      latest = payload
      replay()
    },
    setBlank(next: boolean): void {
      blank = next
      replay()
    },
    replay,
    /** The window is new or gone: nothing carries over. */
    reset(): void {
      latest = null
      blank = false
    }
  }
}
