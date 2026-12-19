/**
 * PARITY-15A PHASE 3 — ONE SWITCH: LESS MOTION, AND NO 3D AVATAR (parity row Q5).
 *
 * Two inputs decide how much the dashboard and Ask Aria move:
 *
 *   · the operating system's `prefers-reduced-motion` — honoured in CSS by DashboardShell for every
 *     animation and transition under it (the Ask stylesheet already honoured it for its own rules);
 *   · Aria's own switch, below — for an owner who has not set the OS option, or wants it only here.
 *     ON also replaces the 3D talking avatar with a still label: the avatar is an 18 MB WebGL model
 *     that animates continuously, which is both motion and battery on a phone.
 *
 * The OS setting alone does NOT hide the avatar. That keeps today's behaviour for every owner who
 * has not asked for anything (decision recorded in RUN-PARITY-15A.md); the switch is the explicit ask.
 *
 * Stored per device in localStorage — no schema, nothing about the business, revertible by a tap.
 */

export const MOTION_PREF_KEY = 'aria:reduce-motion'
export const MOTION_PREF_EVENT = 'aria:motion-pref'
/** set on <html> while the switch is on; DashboardShell's CSS keys off it */
export const MOTION_ATTR = 'data-aria-motion'

/** Only the exact string 'on' means on. Anything else, including a missing or garbled value, is off. */
export function parseMotionPref(raw: string | null | undefined): boolean {
  return raw === 'on'
}

export function readMotionPref(): boolean {
  try {
    if (typeof window === 'undefined') return false
    return parseMotionPref(window.localStorage.getItem(MOTION_PREF_KEY))
  } catch {
    return false
  }
}

/** Reflect the switch on <html> so CSS can act on it. */
export function applyMotionPref(reduced: boolean): void {
  if (typeof document === 'undefined') return
  if (reduced) document.documentElement.setAttribute(MOTION_ATTR, 'reduced')
  else document.documentElement.removeAttribute(MOTION_ATTR)
}

export function writeMotionPref(reduced: boolean): void {
  try {
    if (typeof window === 'undefined') return
    if (reduced) window.localStorage.setItem(MOTION_PREF_KEY, 'on')
    else window.localStorage.removeItem(MOTION_PREF_KEY)
  } catch { /* private mode: the switch still applies for this page */ }
  applyMotionPref(reduced)
  try { window.dispatchEvent(new Event(MOTION_PREF_EVENT)) } catch { /* no window */ }
}

/**
 * The CSS that does the reducing. Every animation and transition under `.aria-shell` is cut to
 * effectively instant — for the OS setting, and for Aria's switch. Exported so the test can assert
 * both selectors are present in what DashboardShell actually injects.
 */
export const REDUCED_MOTION_CSS = `
@media (prefers-reduced-motion: reduce){
  .aria-shell *,.aria-shell *::before,.aria-shell *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}
}
html[${MOTION_ATTR}="reduced"] .aria-shell *,html[${MOTION_ATTR}="reduced"] .aria-shell *::before,html[${MOTION_ATTR}="reduced"] .aria-shell *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}
`

/**
 * Visible focus for keyboard users on controls whose own styles remove it. Text boxes are left to
 * their existing focus styling; the Ask welcome box gets a ring because its CSS sets outline:0 and
 * gives it nothing in its place.
 */
export const FOCUS_RING_CSS = `
.aria-shell :is(a,button,summary,select,[role="button"],[role="option"],[role="menuitem"],[role="tab"],[tabindex]:not([tabindex="-1"])):focus-visible{outline:2px solid #7FB897!important;outline-offset:2px}
.aria-shell .bigask:focus-within{box-shadow:0 0 0 3px rgba(127,184,151,.6)}
.aria-skip{position:absolute;left:8px;top:-48px;z-index:1001;padding:8px 14px;border-radius:8px;background:#2D5240;color:#fff;font-size:13px;font-weight:600}
.aria-skip:focus{top:8px}
`
