import { app, ipcMain, BrowserWindow, Menu } from 'electron'
import { autoUpdater } from 'electron-updater'
import {
  createCanopyWindow, getCanopyWindow, openAppWindow, closeAppWindow,
  isAppWindowOpen, registerChromeIpc, signOutOfMachine, isCanopyScreen, showPanes, openEarlierDesktop,
} from './windows'
import {
  fetchCurrentBusiness, fetchRecentActivity, fetchHealthQuick, fetchTodaySales, verifyCanopyPin,
  fetchSavedReports, clockInStaff, clockOutStaff,
} from './api'
import { exportReportToWindows } from './export'

app.whenReady().then(() => {
  // SHELL-1 — kiosk mode holds the window fullscreen with no OS chrome visible underneath;
  // removing the default application menu clears the one sliver of native chrome Electron still
  // adds on top of that by default.
  Menu.setApplicationMenu(null)

  registerChromeIpc()
  registerCanopyIpc()
  createCanopyWindow()

  autoUpdater.checkForUpdatesAndNotify().catch(() => { /* non-fatal — no release published yet */ })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createCanopyWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// CANOPY-SHIFT-1 — every control answers Canopy's own screen only (see isCanopyScreen).
const handle: typeof ipcMain.handle = (channel, fn) => ipcMain.handle(channel, (event, ...args) => {
  if (event.senderFrame !== event.sender.mainFrame || !isCanopyScreen(event.senderFrame?.url)) throw new Error('Not allowed from this page')
  return fn(event, ...args)
})

function registerCanopyIpc(): void {
  handle('canopy:get-business', async () => fetchCurrentBusiness())

  handle('canopy:get-activity', async (_e, businessId: string) => fetchRecentActivity(businessId))

  handle('canopy:get-health', async (_e, businessId: string) => fetchHealthQuick(businessId))

  handle('canopy:get-today-sales', async () => fetchTodaySales())

  handle('canopy:verify-pin', async (_e, businessId: string, pin: string) => verifyCanopyPin(businessId, pin))

  // CANOPY-UNIVERSAL-SEARCH-1 — `kind` widened from the literal 'ariaos'|'pos' union to string, and
  // an optional {route, title} added, both purely additive: the two existing dock callers pass
  // neither and keep resolving through the fixed APP_PATH lookup in windows.ts exactly as before.
  handle('canopy:open-app', (_e, kind: string, opts?: { route?: string; title?: string }) => {
    openAppWindow(kind, opts)
    return true
  })

  handle('canopy:close-app', (_e, kind: string) => {
    closeAppWindow(kind)
    return true
  })

  handle('canopy:is-app-open', (_e, kind: string) => isAppWindowOpen(kind))

  handle('canopy:earlier-desktop', () => { openEarlierDesktop(); return true })

  handle('canopy:sign-out', async () => {
    await signOutOfMachine()
    return true
  })

  // CANOPY-POLISH-1 item 4 — the renderer already re-verifies the owner PIN (scope === 'owner')
  // before ever calling this; nothing here re-checks that, matching every other IPC handler in this
  // file, which all trust the renderer's own gating (there is no separate privileged/unprivileged
  // renderer split in this app — same trust boundary as canopy:sign-out above).
  handle('canopy:exit-app', () => {
    app.quit()
    return true
  })

  handle('canopy:lock', (_e, locked = true) => {
    showPanes(!locked)
    // The lock screen is drawn entirely by the renderer over the existing Canopy window — nothing
    // for the main process to do beyond confirming the window is still there.
    return !!getCanopyWindow()
  })

  // CANOPY-REPORTS-AS-FILES-1 — Files app's real data (item 2).
  handle('canopy:get-saved-reports', async () => fetchSavedReports())

  // CANOPY-REPORTS-AS-FILES-1 — real Windows-side export via native save dialog (item 4).
  handle('canopy:export-report', async (_e, pdfUrl: string, suggestedName: string) =>
    exportReportToWindows(getCanopyWindow(), pdfUrl, suggestedName))

  // CANOPY-STAFF-CLOCK-1 — real staff clock-in/out via the pre-existing timesheets routes.
  handle('canopy:clock-in', async (_e, pin: string) => clockInStaff(pin))
  handle('canopy:clock-out', async (_e, pin: string) => clockOutStaff(pin))
}
