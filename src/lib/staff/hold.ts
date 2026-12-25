/**
 * TEAM-7 — press and hold. How long a finger was down is read from the press and the release themselves, not from whether a timer got its turn:
 * on a busy phone the release is handled before the timer, and a long press was taken for a tap. The timer still opens the menu while the finger
 * is down, when it can. A phone's own long press (contextmenu) counts too. Client-safe.
 */
export const HOLD_MS = 460, SLIP = 12

type Win = Pick<Window, 'addEventListener' | 'removeEventListener'>
/**
 * The rest of the press that opened a menu is not a press on the menu. The finger is still down, or has only just lifted, and by then the menu is drawn
 * under it: the click that follows landed on whatever item was there, and "Edit" opened the shift. A click has always a press of its own before it, so
 * everything until the next one is dropped, however late a busy phone delivers it. The phone's own long press after ours is dropped too: it shut the menu.
 */
export function ownPress(win: Win = window): () => void {
  const drop = (e: Event) => { e.preventDefault(); e.stopPropagation() }
  const off = () => { win.removeEventListener('click', drop, true); win.removeEventListener('contextmenu', drop, true); win.removeEventListener('pointerdown', off, true); win.removeEventListener('keydown', off, true) }
  win.addEventListener('click', drop, true); win.addEventListener('contextmenu', drop, true); win.addEventListener('pointerdown', off, true); win.addEventListener('keydown', off, true)
  return off
}
/** `fire` runs once, at most. A finger that slides is scrolling, not holding. Answers with the way to call it off. */
export function holdPress(start: { x: number; y: number; at: number }, fire: () => void, win: Win = window): () => void {
  let over = false
  const off = () => { over = true; clearTimeout(t); win.removeEventListener('pointermove', mv); win.removeEventListener('pointerup', up); win.removeEventListener('pointercancel', up); win.removeEventListener('contextmenu', own, true) }
  const go = () => { if (over) return; off(); ownPress(win); fire() }
  const mv = (e: Event) => { const p = e as PointerEvent; if (Math.hypot(p.clientX - start.x, p.clientY - start.y) > SLIP) off() }
  // A phone that calls the press off after it was long enough has seen a long press too. Sliding is caught above, before it.
  const up = (e: Event) => { if (e.timeStamp - start.at >= HOLD_MS) go(); else off() }
  const own = (e: Event) => { e.preventDefault(); e.stopPropagation(); go() }
  const t = setTimeout(go, HOLD_MS)
  win.addEventListener('pointermove', mv); win.addEventListener('pointerup', up); win.addEventListener('pointercancel', up); win.addEventListener('contextmenu', own, true)
  return off
}
