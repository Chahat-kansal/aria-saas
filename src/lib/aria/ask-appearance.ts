/**
 * ASK-LOOK-1 — light or dark for Ask Aria, remembered on this device. Light until the owner chooses.
 * The choice is an attribute on <html> while Ask is open, because its sheets are portalled to <body>.
 */
export type AskAppearance = 'light' | 'dark'
const KEY = 'aria_ask_appearance'
export const DARK_ATTR = 'data-ax-dark'

export function readAskAppearance(): AskAppearance {
  try { return window.localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light' } catch { return 'light' }
}
export function writeAskAppearance(v: AskAppearance): void {
  try { window.localStorage.setItem(KEY, v) } catch { /* private mode: the choice lasts for this visit */ }
}
export function applyAskAppearance(v: AskAppearance): void {
  document.documentElement.toggleAttribute(DARK_ATTR, v === 'dark')
}
export function clearAskAppearance(): void {
  document.documentElement.removeAttribute(DARK_ATTR)
}
