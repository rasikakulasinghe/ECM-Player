import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { is } from './is-dev'
import { initDb } from './db'
import { sweepOrphanedAnnotationBases } from './annotations'
import { markImportedPackagesMissing } from './import'
import { registerAllIpcHandlers } from './ipc'

let mainWindow: BrowserWindow | null = null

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
  // Closing asks the renderer first, so unsaved drawings get the same
  // Save / Discard / Cancel prompt as switching recordings. Falls back to
  // closing outright when the renderer can't answer: not subscribed yet
  // (startup/reload), crashed, unresponsive, no ack within 5 s, or the OS is
  // ending the session.
  let allowClose = false
  let guardReady = false
  let ackTimer: NodeJS.Timeout | null = null
  const win = mainWindow
  const forceClose = (): void => {
    allowClose = true
    if (ackTimer) clearTimeout(ackTimer)
    ackTimer = null
    if (!win.isDestroyed()) win.close()
  }
  win.on('close', (e) => {
    if (allowClose || !guardReady || win.webContents.isCrashed()) return
    e.preventDefault()
    win.webContents.send('window:closeRequested')
    if (ackTimer) clearTimeout(ackTimer)
    ackTimer = setTimeout(forceClose, 5000)
  })
  win.on('unresponsive', () => {
    // Only while a close request is still waiting for the renderer's ack (pressing X again re-arms this).
    if (ackTimer) forceClose()
  })
  win.on('session-end', () => {
    allowClose = true
  })
  win.webContents.on('did-start-navigation', (_e, _url, _inPlace, isMainFrame) => {
    // A reload drops the renderer's subscription until it re-subscribes.
    if (isMainFrame) guardReady = false
  })
  const fromThisWindow = (event: Electron.IpcMainEvent): boolean => !win.isDestroyed() && event.sender === win.webContents
  ipcMain.removeAllListeners('window:closeGuardReady')
  ipcMain.on('window:closeGuardReady', (event) => {
    if (fromThisWindow(event)) guardReady = true
  })
  ipcMain.removeAllListeners('window:closeAck')
  ipcMain.on('window:closeAck', (event) => {
    if (!fromThisWindow(event)) return
    if (ackTimer) clearTimeout(ackTimer)
    ackTimer = null
  })
  ipcMain.removeAllListeners('window:confirmClose')
  ipcMain.on('window:confirmClose', (event) => {
    if (fromThisWindow(event)) forceClose()
  })
  mainWindow.on('closed', () => {
    if (ackTimer) clearTimeout(ackTimer)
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
  try {
    // Before any IPC handler runs, so no save can be mid-way through writing a new base.
    sweepOrphanedAnnotationBases()
  } catch {
    // Housekeeping only -- never block startup on it.
  }
  registerAllIpcHandlers(() => mainWindow)
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
