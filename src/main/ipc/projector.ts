import { BrowserWindow, ipcMain, screen } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isOwnPage } from '../navGuard'
import { is } from '../is-dev'
import { createProjectorRelay } from '../projectorRelay'
import { headerForRecording } from '../projectorHeader'
import { getDb, getSetting } from '../db'
import type { ProjectorHeader, ProjectorSettings, ProjectorSyncPayload } from '@shared/types'
import { safeSend } from '../safeSend'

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
  // Merges the main renderer's syncs with the blank flag. Reset when a window opens or closes.
  const relay = createProjectorRelay((payload) => {
    // A sync can arrive in the gap between `.close()` being called and the
    // 'closed' event actually firing (which is when `projectorWindow` is
    // nulled) -- guard against sending into an already-destroyed window.
    if (projectorWindow && !projectorWindow.isDestroyed()) projectorWindow.webContents.send('projector:sync', payload)
  })

  function createProjectorWindow(recordingId: number): void {
    // A new window starts clean: nothing pushed for an earlier one is replayed into it.
    relay.reset()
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
    // Syncs sent while the page was still loading never reached it: repeat the latest.
    projectorWindow.webContents.on('did-finish-load', relay.replay)
    projectorWindow.on('closed', () => {
      projectorWindow = null
      for (const l of closedListeners) {
        try {
          l()
        } catch {
          // A listener failing must not break closing the projector.
        }
      }
      relay.reset()
      safeSend(getMainWindow(), 'projector:closed')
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
  // F54: answers whether the window is open, so the renderer lights the button only when it is.
  ipcMain.handle('projector:open', (event, recordingId: unknown): boolean => {
    if (!fromMainInvoke(event)) return false
    if (projectorWindow && !projectorWindow.isDestroyed()) {
      projectorWindow.focus()
      return true
    }
    if (typeof recordingId !== 'number' || !Number.isInteger(recordingId)) return false
    try {
      createProjectorWindow(recordingId)
    } catch (err) {
      console.error('[projector] could not open the window:', err)
      if (projectorWindow && !projectorWindow.isDestroyed()) projectorWindow.destroy()
      projectorWindow = null
      return false
    }
    return isProjectorOpen()
  })

  ipcMain.on('projector:close', (event) => {
    if (!fromMain(event)) return
    if (projectorWindow && !projectorWindow.isDestroyed()) projectorWindow.close()
  })

  ipcMain.handle('projector:isOpen', (event): boolean => fromMainInvoke(event) && isProjectorOpen())

  // The projector's only view of the library: one recording's header, so it never holds the patient tree (CR-6).
  ipcMain.handle('projector:headerFor', (_event, recordingId: number, hideNames: unknown): ProjectorHeader | null =>
    headerForRecording(getDb(), recordingId, hideNames)
  )

  // F38: the projector reads only the one setting it needs, not AppSettings with its folder paths.
  ipcMain.handle('projector:settings', (): ProjectorSettings => ({ hidePatientNames: getSetting('hide_patient_names') === '1' }))

  ipcMain.on('projector:setBlank', (event, blank: boolean) => {
    if (!fromMain(event)) return
    relay.setBlank(blank)
  })

  // One-way, high-frequency broadcast from the main renderer's Stage -- not an
  // invoke/response round trip, matching the `projector:open`-style precedent.
  ipcMain.on('projector:sync', (event, payload: ProjectorSyncPayload) => {
    if (!fromMain(event)) return
    relay.sync(payload)
  })
}
