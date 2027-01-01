import { contextBridge, ipcRenderer } from 'electron'

// SHELL-1 — the only bridge between the Canopy renderer and the main process. Every "real data" call
// goes through here to an IPC handler in src/main/index.ts, which in turn calls the real, unmodified
// AriaOS API over HTTPS from the main process (see src/main/api.ts for why it has to be the main
// process, not the renderer, making that call).
const api = {
  getBusiness: () => ipcRenderer.invoke('canopy:get-business'),
  getActivity: (businessId: string) => ipcRenderer.invoke('canopy:get-activity', businessId),
  getHealth: (businessId: string) => ipcRenderer.invoke('canopy:get-health', businessId),
  getTodaySales: () => ipcRenderer.invoke('canopy:get-today-sales'),
  verifyPin: (businessId: string, pin: string) => ipcRenderer.invoke('canopy:verify-pin', businessId, pin),
  // CANOPY-UNIVERSAL-SEARCH-1 — kind widened from 'ariaos'|'pos' to string, {route, title} added as
  // an additive optional third field (openApp)/second field is unaffected on close/isOpen since
  // those only ever need the kind to look the pane up, never re-open it. Existing callers (dock
  // AriaOS/POS) pass just the kind and are unaffected.
  openApp: (kind: string, opts?: { route?: string; title?: string }) => ipcRenderer.invoke('canopy:open-app', kind, opts),
  closeApp: (kind: string) => ipcRenderer.invoke('canopy:close-app', kind),
  isAppOpen: (kind: string) => ipcRenderer.invoke('canopy:is-app-open', kind),
  setLocked: (locked: boolean) => ipcRenderer.invoke('canopy:lock', locked),
  signOut: () => ipcRenderer.invoke('canopy:sign-out'),
  earlierDesktop: () => ipcRenderer.invoke('canopy:earlier-desktop'),
  exitApp: () => ipcRenderer.invoke('canopy:exit-app'),
  onAppClosed: (cb: (kind: string) => void) => {
    const listener = (_e: unknown, kind: string) => cb(kind)
    ipcRenderer.on('canopy:app-closed', listener)
    return () => ipcRenderer.removeListener('canopy:app-closed', listener)
  },
  // CANOPY-REPORTS-AS-FILES-1 — real per-business saved reports for the Files app (item 2).
  getSavedReports: () => ipcRenderer.invoke('canopy:get-saved-reports'),
  // CANOPY-REPORTS-AS-FILES-1 — Windows-side export via native save dialog (item 4).
  exportReport: (pdfUrl: string, suggestedName: string) => ipcRenderer.invoke('canopy:export-report', pdfUrl, suggestedName),
  // CANOPY-STAFF-CLOCK-1 — real staff clock-in/out via the pre-existing timesheets routes.
  clockIn: (pin: string) => ipcRenderer.invoke('canopy:clock-in', pin),
  clockOut: (pin: string) => ipcRenderer.invoke('canopy:clock-out', pin),
}

contextBridge.exposeInMainWorld('canopyAPI', api)

export type CanopyAPI = typeof api
