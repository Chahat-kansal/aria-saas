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

// FIX-ROUND-7 P6 (phone audit 5, row 31/59) — the dodge still missed Website chat's hex field and
// Customer hub links' help text. Cause: samplePoints() probed only INSIDE the button (corners inset 6px).
// Those overlaps were slivers along the button's LEFT edge (hex field right edge 445, button left ~443;
// help text ending ~438 beside a button whose ring reaches past its box) — no probe ever landed on them.
// The probe now covers the button plus a clearance margin (its ring and a finger's slack), with extra
// points along the left and top edges where content meets a right-docked button.
export const FAB_CLEARANCE_PX = 8

export function expandRect(r: Rect, by: number): Rect {
  return { left: r.left - by, top: r.top - by, right: r.right + by, bottom: r.bottom + by }
}

/** Points probed for "is something under the buttons": the padded rect's centre, corners, and left/top edges. */
export function probePoints(r: Rect, clearance = FAB_CLEARANCE_PX): Array<[number, number]> {
  const p = expandRect(r, clearance)
  const cy = (p.top + p.bottom) / 2
  const cx = (p.left + p.right) / 2
  const x0 = p.left + 1
  const y0 = p.top + 1
  return [
    ...samplePoints(p, 1),
    [x0, cy], [x0, (p.top + cy) / 2], [x0, (cy + p.bottom) / 2], // left edge
    [cx, y0], [(p.left + cx) / 2, y0],                           // top edge
  ]
}

// FIX-ROUND-8 P4 (phone audit 6, W6) — the same rule for a page's OWN floating control. Website chat's fixed
// "Preview widget" button sat on the Greeting field. `m-bottom-bar` only lifts the 🧠/A buttons above such a
// control; nothing stopped the control itself covering a field. A floating control marked `m-float-dodge`
// now follows decideFabState exactly like the 🧠/A buttons: it tucks to a tab at the right edge while it
// would sit on text or a control (or the page scrolls), and hides while a field has focus. Opt-in, because
// some floating bars are meant to sit over content (the wholesale cart bar) — tucking those would hide them.
export const FLOAT_DODGE_SELECTOR = '.m-float-dodge'
export const FLOAT_STATE_ATTR = 'data-float-state'
