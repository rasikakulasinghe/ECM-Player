import { app, BrowserWindow, ipcMain, screen, shell } from 'electron'
import { join } from 'node:path'
import { is } from './is-dev'
import { initDb } from './db'
import { registerAllIpcHandlers } from './ipc'

let mainWindow: BrowserWindow | null = null
let projectorWindow: BrowserWindow | null = null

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
  if (projectorWindow) {
    projectorWindow.close()
    projectorWindow = null
  }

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

ipcMain.on('projector:open', (_event, recordingId: number) => createProjectorWindow(recordingId))

ipcMain.on('window:minimize', () => mainWindow?.minimize())
ipcMain.on('window:maximize', () => {
  if (!mainWindow) return
  if (mainWindow.isMaximized()) mainWindow.unmaximize()
  else mainWindow.maximize()
})
ipcMain.on('window:close', () => mainWindow?.close())

app.whenReady().then(async () => {
  await initDb()
  registerAllIpcHandlers(() => mainWindow)
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
