/**
 * PARITY-RESEARCH P2 — the "Search the web" switch, remembered per device like Quick/Think.
 * Client-safe (no server imports). Off is the default and changes nothing about a turn.
 */
const KEY = 'aria.ask.webSearch'

export function readWebMode(): boolean {
  try {
    if (typeof window === 'undefined') return false
    return window.localStorage.getItem(KEY) === 'on'
  } catch {
    return false
  }
}

export function writeWebMode(on: boolean): void {
  try {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch { /* applies to this session; just not remembered */ }
}
