// FIX-ROUND-4B Phase 1 — the floating 🧠 / A buttons kept covering page content on a phone
// (Website chat's colour field, the Scheduled reports empty state, Customer hub links' help text).
// Earlier rounds fixed each page by hand (`m-fab-clear`, `m-bottom-bar`), and each hand fix only moved
// the overlap somewhere else: lifting the buttons above Website chat's preview control is exactly
// what put them on top of its colour field. This is the general rule instead, so it cannot recur:
//
//   on a phone (≤640px), whenever the buttons would sit on top of text or a control, they tuck to a
//   thin tab at the right edge (still tappable); while the page scrolls they tuck; while a field has
//   focus (keyboard up) they hide. When nothing is underneath them they show as before.
//
// The pure decision lives here (unit-tested). The DOM wiring is components/ui/FabDodge.tsx.

export type FabState = 'shown' | 'tucked' | 'hidden'

export interface Rect { left: number; top: number; right: number; bottom: number }

export interface FabInputs {
  /** Viewport is a phone (≤640px). Desktop never changes. */
  phone: boolean
  /** A text field / select / editable element currently has focus. */
  inputFocused: boolean
  /** The page is mid-scroll (cleared ~180ms after the last scroll event). */
  scrolling: boolean
  /** At rest, the buttons' home position sits on top of text or a control. */
  covering: boolean
}

export function decideFabState(i: FabInputs): FabState {
  if (!i.phone) return 'shown'
  if (i.inputFocused) return 'hidden'
  if (i.scrolling) return 'tucked'
  if (i.covering) return 'tucked'
  return 'shown'
}

export function rectsIntersect(a: Rect, b: Rect, slack = 0): boolean {
  return a.left < b.right - slack && b.left < a.right - slack && a.top < b.bottom - slack && b.top < a.bottom - slack
}

/** Elements that count as "content" the buttons must not sit on. */
export const INTERACTIVE_SELECTOR =
  'input, textarea, select, button, a[href], label, [role="button"], [role="tab"], [role="link"], [contenteditable="true"]'

/** The floating buttons themselves. */
export const FAB_SELECTOR = '.aria-fab-talk, .aria-fab-brain'

/** Body attribute that globals.css reads. */
export const FAB_STATE_ATTR = 'data-fab-state'

/**
 * Sample points across a button's home rect (centre + four inset corners) — the places a
 * finger or an eye would notice something hidden.
 */
export function samplePoints(r: Rect, inset = 6): Array<[number, number]> {
  const cx = (r.left + r.right) / 2
  const cy = (r.top + r.bottom) / 2
  return [
    [cx, cy],
    [r.left + inset, r.top + inset],
    [r.right - inset, r.top + inset],
    [r.left + inset, r.bottom - inset],
    [r.right - inset, r.bottom - inset],
  ]
}
