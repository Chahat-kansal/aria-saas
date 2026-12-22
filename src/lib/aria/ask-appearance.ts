/**
 * ASK-LOOK-1/2 — light or dark for Ask Aria, remembered on this device. Light until the owner chooses.
 *
 * ASK-LOOK-2 (23 Dec, founder: "once you go back or change page it reverts"): kept in TWO places. localStorage belongs
 * to one exact address, so ariaos.site and www.ariaos.site each had their own answer; the cookie covers both. The
 * attribute is set by a script in the root layout before the first paint and is never taken off by leaving Ask: it only
 * colours Ask's own surfaces, and removing it on the way out could race the next screen putting it back.
 */
export type AskAppearance = 'light' | 'dark'
const KEY = 'aria_ask_appearance'
export const DARK_ATTR = 'data-ax-dark'

const fromCookie = (): string | null => {
  try { return /(?:^|;\s*)aria_ask_appearance=(dark|light)/.exec(document.cookie)?.[1] ?? null } catch { return null }
}
export function readAskAppearance(): AskAppearance {
  // The cookie first: it is the one both addresses write, so it holds the latest choice.
  let v = fromCookie()
  if (!v) try { v = window.localStorage.getItem(KEY) } catch { /* storage blocked */ }
  return v === 'dark' ? 'dark' : 'light'
}
export function writeAskAppearance(v: AskAppearance): void {
  try { window.localStorage.setItem(KEY, v) } catch { /* the cookie still holds it */ }
  try {
    const shared = /(^|\.)ariaos\.site$/.test(window.location.hostname) ? ';domain=ariaos.site' : ''
    document.cookie = `${KEY}=${v};path=/;max-age=31536000;samesite=lax${window.location.protocol === 'https:' ? ';secure' : ''}${shared}`
  } catch { /* localStorage still holds it */ }
}
export function applyAskAppearance(v: AskAppearance): void {
  document.documentElement.toggleAttribute(DARK_ATTR, v === 'dark')
}
/** Runs in <head> order before paint, so a dark Ask never flashes white. Same reading order as readAskAppearance. */
export const ASK_APPEARANCE_BOOT = `(function(){try{var m=/(?:^|;\\s*)aria_ask_appearance=(dark|light)/.exec(document.cookie),v=m&&m[1];if(!v)v=localStorage.getItem('aria_ask_appearance');if(v==='dark')document.documentElement.setAttribute('data-ax-dark','')}catch(e){}})()`
