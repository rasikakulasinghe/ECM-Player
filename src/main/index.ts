import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isAllowedExternalUrl, isOwnPage } from './navGuard'
import { is } from './is-dev'
import { getDb, getStartupRecovery, initDb, isUnreadSaveKept, setSaveFailingListener, type DbRecovery } from './db'
import { safeSend } from './safeSend'
import { releaseAllBorrowed } from './borrowed'
import { sweepOrphanedAnnotationBases } from './annotations'
import { markImportedPackagesMissing } from './import'
import { registerAllIpcHandlers } from './ipc'
import { isTransferActive, transfers } from './ipc/export'
import { createCloseGuard, pageFailedToLoad } from './closeGuard'
import { createQuitCleanup } from './quitCleanup'
import { libraryWork } from './runningWork'
import { closeProjector } from './ipc/projector'
import { hasActiveWork, settleAll, stopForQuit } from './converter'
import { sweepCacheParts } from './ffmpeg'
import { configurePartials, sweepPartials } from './partials'
import { abortDiscCopies, hasUnsettledDiscCopies, isDiscCopyRunning, removeDiscCopies, settleDiscCopies } from './ipc/converter'
import { allowPermission } from './permissions'
import { repairMissingThumbnails } from './thumbRepair'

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
      sandbox: true,
      // Dev only: the renderer is served from http://localhost, and Chromium refuses
      // to load file:// media (<video>/<img>) from an http origin. The packaged app
      // loads index.html from disk, so it keeps full web security.
      webSecurity: !(is.dev && !!process.env['ELECTRON_RENDERER_URL'])
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())
  // Closing asks the renderer first, so unsaved drawings get the same
  // Save / Discard / Cancel prompt as switching recordings. Falls back to
  // closing outright when the renderer can't answer: not subscribed yet
  // (startup/reload), crashed, unresponsive, no ack within 5 s, or the OS is
  // ending the session.
  const win = mainWindow
  const guard = createCloseGuard({
    ask: () => win.webContents.send('window:closeRequested'),
    close: () => {
      if (!win.isDestroyed()) win.close()
    },
    isCrashed: () => win.webContents.isCrashed()
  })
  win.on('close', (e) => {
    if (!guard.mayClose()) e.preventDefault()
  })
  win.on('maximize', () => win.webContents.send('window:maximizedChanged', true))
  win.on('unmaximize', () => win.webContents.send('window:maximizedChanged', false))
  // Only while a close request is still waiting for the page's answer (pressing X again asks again).
  win.on('unresponsive', guard.unresponsive)
  win.on('session-end', () => {
    guard.allow()
    quitCleanup.endSession()
  })
  // Not `did-start-navigation`: that also comes for a navigation refused below, and the page would stay
  // without its unsaved-drawings question (N63).
  win.webContents.on('did-navigate', guard.pageGone)
  // This window has no Windows frame: without a page there is no button left to press (N61).
  let problemShown = false
  const showPageProblem = (): void => {
    guard.pageGone()
    // It would go on showing the last picture, with nothing to control it.
    closeProjector()
    if (problemShown || guard.isClosing() || win.isDestroyed()) return
    problemShown = true
    win.show()
    void dialog
      .showMessageBox(win, {
        type: 'error',
        title: 'ECM Player',
        message: 'The window stopped working',
        detail: 'Reload brings it back. Drawings that were not saved are lost. Your library and recordings are not affected.',
        buttons: ['Reload', 'Close ECM Player'],
        defaultId: 0,
        cancelId: 1,
        noLink: true
      })
      .then(({ response }) => {
        problemShown = false
        if (response === 0) loadPage()
        else closeUnlessWorking(showPageProblem)
      })
      .catch(() => {
        problemShown = false
      })
  }
  win.webContents.on('render-process-gone', (_event, { reason }) => {
    if (reason !== 'clean-exit') showPageProblem()
  })
  win.webContents.on('did-fail-load', (_event, errorCode, _description, _url, isMainFrame) => {
    if (pageFailedToLoad(errorCode, isMainFrame)) showPageProblem()
  })
  const fromThisWindow = (event: Electron.IpcMainEvent): boolean => !win.isDestroyed() && event.sender === win.webContents
  ipcMain.removeAllListeners('window:closeGuardReady')
  ipcMain.on('window:closeGuardReady', (event) => {
    if (fromThisWindow(event)) guard.pageReady()
  })
  ipcMain.removeAllListeners('window:closeAck')
  ipcMain.on('window:closeAck', (event) => {
    if (fromThisWindow(event)) guard.answered()
  })
  // After the renderer's drawings prompt (if any): while conversion, import or
  // export work is running, ask before closing. The no-ack fallback,
  // `unresponsive` and `session-end` paths still close without asking.
  let busyPromptOpen = false
  /** Runs after "Keep working"; a page that crashed under the question sets it too. */
  let afterKeep: (() => void) | undefined
  const closeUnlessWorking = (onKeep?: () => void): void => {
    if (!isWorkRunning()) {
      guard.force()
      return
    }
    if (onKeep) afterKeep = onKeep
    if (busyPromptOpen) return
    busyPromptOpen = true
    void dialog
      .showMessageBox(win, {
        type: 'warning',
        title: 'ECM Player',
        message: 'Work is still running',
        detail: 'Conversion, disc copying, import or export work is still in progress. Quitting now stops it.',
        buttons: ['Quit anyway', 'Keep working'],
        defaultId: 1,
        cancelId: 1,
        noLink: true
      })
      .then(({ response }) => {
        busyPromptOpen = false
        if (response === 0) guard.force()
        else {
          const next = afterKeep
          afterKeep = undefined
          next?.()
        }
      })
      .catch(() => {
        busyPromptOpen = false
      })
  }
  ipcMain.removeAllListeners('window:confirmClose')
  ipcMain.on('window:confirmClose', (event) => {
    if (fromThisWindow(event)) closeUnlessWorking()
  })
  mainWindow.on('closed', () => {
    guard.dispose()
    mainWindow = null
    // The projector alone must not keep the app (and patient media on screen) running.
    closeProjector()
    app.quit()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (isAllowedExternalUrl(details.url)) void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // A-16: the window may only ever show the app's own page; links go to the OS only if https/mailto.
  const ownIndex = pathToFileURL(join(__dirname, '../renderer/index.html')).toString()
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isOwnPage(url, process.env['ELECTRON_RENDERER_URL'], ownIndex)) event.preventDefault()
  })

  function loadPage(): void {
    const devUrl = is.dev && process.env['ELECTRON_RENDERER_URL']
    const loading = devUrl ? win.loadURL(devUrl) : win.loadFile(join(__dirname, '../renderer/index.html'))
    // `did-fail-load` above handles it.
    loading.catch(() => undefined)
  }
  loadPage()
}

function isWorkRunning(): boolean {
  try {
    return hasActiveWork() || isTransferActive() || isDiscCopyRunning()
  } catch {
    // F20: fail closed -- if we can't tell, ask before closing.
    return true
  }
}

/** A-44: window controls only answer the main window's own renderer. */
function fromMainWindow(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  return !!mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents
}

ipcMain.on('window:minimize', (event) => {
  if (fromMainWindow(event)) mainWindow?.minimize()
})
ipcMain.on('window:maximize', (event) => {
  if (!mainWindow || !fromMainWindow(event)) return
  if (mainWindow.isMaximized()) mainWindow.unmaximize()
  else mainWindow.maximize()
})
ipcMain.handle('window:isMaximized', (event) => fromMainWindow(event) && !!mainWindow?.isMaximized())
ipcMain.on('window:close', (event) => {
  if (fromMainWindow(event)) mainWindow?.close()
})

/** Tells the user, without blocking, that the library file was damaged and what was loaded instead. */
function showRecoveryNotice(recovery: DbRecovery): void {
  const kept = recovery.corruptPath ? `\n\nThe ${recovery.kind === 'unread' ? 'unread' : 'damaged'} file was kept at:\n${recovery.corruptPath}` : ''
  const alsoUnread = recovery.unread
    ? `\n\nA newer save next to it could not be read either. It was not deleted, and may hold your last changes. It is kept ${recovery.unread.keptPath ? `at:\n${recovery.unread.keptPath}` : 'next to the library file, named ecm-player.sqlite.tmp (renamed to ecm-player.sqlite.unread-<date> at the next save).'}`
    : ''
  const message =
    recovery.kind === 'unread'
      ? 'Your last changes may be missing.'
      : recovery.kind === 'backup'
        ? 'Your library was restored from backup.'
        : 'Your library could not be read and has been reset to empty.'
  const detail =
    recovery.kind === 'unread'
      ? `The library loaded, but a newer save next to it could not be read. It was not deleted.${kept}`
      : recovery.kind === 'backup'
        ? `The library file was damaged or missing, so the previous saved copy was loaded. Recent changes may be lost.${kept}`
        : `Neither the library file nor its backup could be read, so ECM Player started with an empty library. Rescanning your source folders brings back patients and recordings, but notes, bookmarks, playlists, drawings and settings can't be rebuilt that way. Damaged copies are kept next to the library file, named ecm-player.sqlite.corrupt-<date>.${kept}`
  const win = mainWindow
  const show = (): void => {
    const options = { type: 'warning' as const, title: 'ECM Player', message, detail: detail + alsoUnread, buttons: ['OK'] }
    void (win && !win.isDestroyed() ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options))
  }
  if (win && win.webContents.isLoading()) win.webContents.once('did-finish-load', show)
  else show()
}

// A second instance would load the same DB file and overwrite the first one's
// writes (A-4): it quits and the first window is brought forward instead.
const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) app.quit()
app.on('second-instance', () => {
  if (quitCleanup.startedAgain()) return
  const win = mainWindow
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
})

// The installer's shortcuts carry this id (package.json `build.appId`): without it a pinned app gets
// a second taskbar icon.
app.setAppUserModelId('com.ecmplayer.app')

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return
  // N3: one warning in the window while changes can't be saved to disk (it asks for the state on load).
  setSaveFailingListener((failing) => safeSend(mainWindow, 'library:saveFailing', failing))
  try {
    await initDb()
    // Status flags only -- a bad stored list or a slow share must not stop or delay the app opening (F17).
    void markImportedPackagesMissing().catch(() => undefined)
    try {
      // Guide §7: files borrowed for compare when the app quit or crashed are released
      // under the same rules as "Don't add" (files on disk are never touched).
      const leftovers = releaseAllBorrowed(getDb())
      if (leftovers.removed.length || leftovers.kept.length) {
        // Local log only (AGENTS.md: nothing leaves the device).
        console.info(`[borrowed] released ${leftovers.removed.length} left-over compare file(s), kept ${leftovers.kept.length} with saved data`)
      }
    } catch (err) {
      console.error('[borrowed] startup release failed:', err)
    }
    try {
      // Before any IPC handler runs, so no save can be mid-way through writing a new base.
      // Not while a save that could not be read is kept (N4), from this launch or an earlier one: the drawings it lists are unknown, so none may look orphaned.
      if (!isUnreadSaveKept()) sweepOrphanedAnnotationBases()
    } catch {
      // Housekeeping only -- never block startup on it.
    }
    try {
      // Partly written converter copies / export folders and cache writes a
      // crash or quit interrupted -- before any IPC handler can start new ones.
      configurePartials(app.getPath('userData'))
      sweepPartials()
      sweepCacheParts((getDb().prepare('SELECT thumb_path FROM recordings WHERE thumb_path IS NOT NULL').all() as { thumb_path: string }[]).map((r) => r.thumb_path))
    } catch {
      // Housekeeping only -- never block startup on it.
    }
    // CR-8: these windows show patient data and need no camera, microphone or other permission --
    // only full screen (the Stage's F key).
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => callback(allowPermission(permission)))
    registerAllIpcHandlers(() => mainWindow)
    createWindow()
    // After the window, so a large library never delays it (CR-48); the renderer then reloads the pictures.
    void repairMissingThumbnails()
      .then((repaired) => {
        if (repaired > 0 && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('library:thumbnailsRepaired')
      })
      .catch(() => undefined) // Housekeeping only.
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    dialog.showErrorBox('ECM Player could not start', message)
    app.quit()
    return
  }

  const recovery = getStartupRecovery()
  if (recovery) showRecoveryNotice(recovery)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit cleanup (every path, including the no-ack fallback): see quitCleanup.ts. Converter jobs, transfers and
// library work get up to 10 s to stop, each removing its own partial copy, and a disc copy 3 s: a hung disc
// read may not return. Anything still locked is removed at the next startup.
const quitCleanup = createQuitCleanup({
  isBusy: () => isConverterBusy() || isTransferActive() || hasUnsettledDiscCopies() || libraryWork.isActive(),
  stop: () => {
    abortDiscCopies()
    transfers.stop()
    libraryWork.stop()
    // D1: stopped, not canceled -- the batch is offered again at the next launch.
    if (isConverterBusy()) stopForQuit()
  },
  settle: () => Promise.all([settleAll(10000), settleDiscCopies(3000), transfers.settle(10000), libraryWork.settle(10000)]),
  // E-63: a persist that failed earlier gets one last try before the process ends.
  save: () => getDb().flush(),
  sweepPartials,
  removeDiscCopies,
  relaunch: () => app.relaunch(),
  quit: () => app.quit()
})

function isConverterBusy(): boolean {
  try {
    return hasActiveWork()
  } catch {
    return false
  }
}

app.on('before-quit', (e) => {
  // A second instance has nothing to clean up, and must not touch the first one's files.
  if (gotSingleInstanceLock && !quitCleanup.beforeQuit()) e.preventDefault()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
