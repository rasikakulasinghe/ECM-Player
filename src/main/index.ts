import { app, BrowserWindow, ipcMain, screen, shell } from 'electron'
import { join } from 'node:path'
import { is } from './is-dev'
import { initDb } from './db'
import { markImportedPackagesMissing } from './import'
import { registerAllIpcHandlers } from './ipc'
import type { ProjectorSyncPayload } from '@shared/types'

let mainWindow: BrowserWindow | null = null
let projectorWindow: BrowserWindow | null = null
// Last payload pushed by the main renderer via `projector:sync`, and the
// current blank-screen flag set via `projector:setBlank` -- merged together
// whenever either changes and forwarded to the projector window, so toggling
// blank doesn't have to wait for the next sync tick, and a fresh sync push
// doesn't clobber an active blank. Both reset when the window closes.
let projectorSync: ProjectorSyncPayload | null = null
let projectorBlank = false

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 1040,
    minHeight: 700,
    show: false,
    frame: false,
    backgroundColor: '#0e1621',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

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
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })
  projectorWindow.on('closed', () => {
    projectorWindow = null
    projectorSync = null
    projectorBlank = false
    mainWindow?.webContents.send('projector:closed')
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

// `U` in the Stage toolbar: close an already-open projector instead of always
// recreating it (matches the mockup's openProj() toggle semantics).
ipcMain.on('projector:toggle', (_event, recordingId: number) => {
  if (projectorWindow) {
    projectorWindow.close()
  } else {
    createProjectorWindow(recordingId)
  }
})

ipcMain.on('projector:setBlank', (_event, blank: boolean) => {
  projectorBlank = blank
  if (projectorWindow && !projectorWindow.isDestroyed() && projectorSync) {
    projectorWindow.webContents.send('projector:sync', { ...projectorSync, blank: projectorBlank })
  }
})

// One-way, high-frequency broadcast from the main renderer's Stage -- not an
// invoke/response round trip, matching the `projector:open`-style precedent.
ipcMain.on('projector:sync', (_event, payload: ProjectorSyncPayload) => {
  projectorSync = payload
  // A sync can arrive in the gap between `.close()` being called and the
  // 'closed' event actually firing (which is when `projectorWindow` is
  // nulled) -- guard against sending into an already-destroyed window.
  if (projectorWindow && !projectorWindow.isDestroyed()) {
    projectorWindow.webContents.send('projector:sync', { ...payload, blank: projectorBlank })
  }
})

ipcMain.on('window:minimize', () => mainWindow?.minimize())
ipcMain.on('window:maximize', () => {
  if (!mainWindow) return
  if (mainWindow.isMaximized()) mainWindow.unmaximize()
  else mainWindow.maximize()
})
ipcMain.on('window:close', () => mainWindow?.close())

app.whenReady().then(async () => {
  await initDb()
  markImportedPackagesMissing()
  registerAllIpcHandlers(() => mainWindow)
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
