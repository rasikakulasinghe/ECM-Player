import { BrowserWindow, ipcMain, screen } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isOwnPage } from '../navGuard'
import { is } from '../is-dev'
import type { ProjectorSyncPayload } from '@shared/types'

/**
 * The projector window (a second, chrome-light display mirror of the main
 * Stage) and its `projector:*` IPC handlers -- moved here from
 * `src/main/index.ts` per the "one file per IPC domain" convention.
 */
let projectorWindow: BrowserWindow | null = null

/**
 * AD-11: synchronous open/closed query for the converter scheduler, which
 * calls it only when about to start a job (never pushed to it).
 */
export function isProjectorOpen(): boolean {
  return projectorWindow !== null && !projectorWindow.isDestroyed()
}

/** Closes the projector window if it is open (e.g. when the main window goes away). */
export function closeProjector(): void {
  if (projectorWindow && !projectorWindow.isDestroyed()) projectorWindow.close()
}

const closedListeners: (() => void)[] = []
/** Called after the projector window closes (e.g. so the converter can fill a freed slot). */
export function onProjectorClosed(listener: () => void): void {
  closedListeners.push(listener)
}

export function registerProjectorHandlers(getMainWindow: () => BrowserWindow | null): void {
  // Last payload pushed by the main renderer via `projector:sync`, and the
  // current blank-screen flag set via `projector:setBlank` -- merged together
  // whenever either changes and forwarded to the projector window, so toggling
  // blank doesn't have to wait for the next sync tick, and a fresh sync push
  // doesn't clobber an active blank. Both reset when the window closes.
  let projectorSync: ProjectorSyncPayload | null = null
  let projectorBlank = false

  function createProjectorWindow(recordingId: number): void {
    const displays = screen.getAllDisplays()
    const external = displays.find((d) => d.id !== screen.getPrimaryDisplay().id) ?? displays[0]

    projectorWindow = new BrowserWindow({
      x: external.bounds.x + 40,
      y: external.bounds.y + 40,
      width: Math.min(1280, external.bounds.width - 80),
      height: Math.min(800, external.bounds.height - 80),
      backgroundColor: '#000',
      title: 'ECM Player — Projector',
      autoHideMenuBar: true,
      webPreferences: {
        // electron-vite bundles every src/main/**/*.ts file into one
        // out/main/index.js (confirmed via `npm run build`), so __dirname
        // here is out/main/ at runtime regardless of this file's position
        // in the source tree -- same single `../` as src/main/index.ts.
        // The reduced preload: only what the projector page calls (A-44).
        preload: join(__dirname, '../preload/projector.js'),
        sandbox: true,
        // Dev only: the renderer is served from http://localhost, and Chromium refuses
        // to load file:// media (<video>/<img>) from an http origin. The packaged app
        // loads index.html from disk, so it keeps full web security.
        webSecurity: !(is.dev && !!process.env['ELECTRON_RENDERER_URL'])
      }
    })
    // A-16: the projector only ever shows the app's own page.
    const ownIndex = pathToFileURL(join(__dirname, '../renderer/index.html')).toString()
    projectorWindow.webContents.on('will-navigate', (event, url) => {
      if (!isOwnPage(url, process.env['ELECTRON_RENDERER_URL'], ownIndex)) event.preventDefault()
    })
    projectorWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    projectorWindow.on('closed', () => {
      projectorWindow = null
      for (const l of closedListeners) {
        try {
          l()
        } catch {
          // A listener failing must not break closing the projector.
        }
      }
      projectorSync = null
      projectorBlank = false
      getMainWindow()?.webContents.send('projector:closed')
    })

    const query = { projector: '1', recordingId: String(recordingId) }
    if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
      const url = new URL(process.env['ELECTRON_RENDERER_URL'])
      url.searchParams.set('projector', '1')
      url.searchParams.set('recordingId', String(recordingId))
      projectorWindow.loadURL(url.toString())
    } else {
      projectorWindow.loadFile(join(__dirname, '../renderer/index.html'), { query })
    }
  }

  // `U` in the Stage toolbar: close an already-open projector instead of
  // always recreating it (matches the mockup's openProj() toggle semantics).
  // A-44: only the main window drives the projector.
  const fromMain = (event: Electron.IpcMainEvent): boolean => {
    const main = getMainWindow()
    return !!main && !main.isDestroyed() && event.sender === main.webContents
  }
  const fromMainInvoke = (event: Electron.IpcMainInvokeEvent): boolean => {
    const main = getMainWindow()
    return !!main && !main.isDestroyed() && event.sender === main.webContents
  }

  // Explicit open / close / isOpen instead of a blind toggle: the Stage's own idea of "open" can be
  // stale after a tab switch or a close still in flight, and a toggle would then do the opposite (A-68).
  ipcMain.on('projector:open', (event, recordingId: number) => {
    if (!fromMain(event)) return
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.focus()
    } else {
      createProjectorWindow(recordingId)
    }
  })

  ipcMain.on('projector:close', (event) => {
    if (!fromMain(event)) return
    if (projectorWindow && !projectorWindow.isDestroyed()) projectorWindow.close()
  })

  ipcMain.handle('projector:isOpen', (event): boolean => fromMainInvoke(event) && isProjectorOpen())

  ipcMain.on('projector:setBlank', (event, blank: boolean) => {
    if (!fromMain(event)) return
    projectorBlank = blank
    if (projectorWindow && !projectorWindow.isDestroyed() && projectorSync) {
      projectorWindow.webContents.send('projector:sync', { ...projectorSync, blank: projectorBlank })
    }
  })

  // One-way, high-frequency broadcast from the main renderer's Stage -- not an
  // invoke/response round trip, matching the `projector:open`-style precedent.
  ipcMain.on('projector:sync', (event, payload: ProjectorSyncPayload) => {
    if (!fromMain(event)) return
    projectorSync = payload
    // A sync can arrive in the gap between `.close()` being called and the
    // 'closed' event actually firing (which is when `projectorWindow` is
    // nulled) -- guard against sending into an already-destroyed window.
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.webContents.send('projector:sync', { ...payload, blank: projectorBlank })
    }
  })
}
