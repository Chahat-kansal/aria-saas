/** TEAM-2 — how this phone can put the app on its home screen, and when the wall tablet may restart itself. Pure. */
export type InstallWay = 'installed' | 'button' | 'safari' | 'open_safari' | 'menu'
export function installWay(p: { standalone: boolean; prompt: boolean; ua: string; touchMac: boolean }): InstallWay {
  if (p.standalone) return 'installed'
  if (p.prompt) return 'button'
  // An iPad says it is a Mac; touch gives it away.
  if (/iPhone|iPad|iPod/.test(p.ua) || p.touchMac) return /CriOS|FxiOS|EdgiOS|GSA|FBAN|FBAV|Instagram|Line\//.test(p.ua) || !/Safari/.test(p.ua) ? 'open_safari' : 'safari'
  return 'menu'
}

export const RESTART_AFTER_H = 20
/**
 * A tablet that is never closed never picks up a fix. Once it has been open most of a day, it reloads itself in the small hours at the
 * venue: never with a name open, never with a tap still to be sent, never without a connection (it might not come back).
 */
export function mayRestart(p: { open_ms: number; venue_hour: number; someone_open: boolean; waiting: number; online: boolean }): boolean {
  return p.online && !p.someone_open && p.waiting === 0 && p.venue_hour >= 3 && p.venue_hour < 5 && p.open_ms >= RESTART_AFTER_H * 3600_000
}
