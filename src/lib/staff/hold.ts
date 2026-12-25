/**
 * TEAM-7 — press and hold. How long a finger was down is read from the press and the release themselves, not from whether a timer got its turn:
 * on a busy phone the release is handled before the timer, and a long press was taken for a tap. The timer still opens the menu while the finger
 * is down, when it can. A phone's own long press (contextmenu) counts too. Client-safe.
 */
export const HOLD_MS = 460, SLIP = 12

type Win = Pick<Window, 'addEventListener' | 'removeEventListener'>
/** `fire` runs once, at most. A finger that slides is scrolling, not holding. Answers with the way to call it off. */
export function holdPress(start: { x: number; y: number; at: number }, fire: () => void, win: Win = window): () => void {
  let over = false
  const off = () => { over = true; clearTimeout(t); win.removeEventListener('pointermove', mv); win.removeEventListener('pointerup', up); win.removeEventListener('pointercancel', off); win.removeEventListener('contextmenu', own, true) }
  const go = () => { if (over) return; off(); fire() }
  const mv = (e: Event) => { const p = e as PointerEvent; if (Math.hypot(p.clientX - start.x, p.clientY - start.y) > SLIP) off() }
  const up = (e: Event) => { if (e.timeStamp - start.at >= HOLD_MS) go(); else off() }
  const own = (e: Event) => { e.preventDefault(); e.stopPropagation(); go() }
  const t = setTimeout(go, HOLD_MS)
  win.addEventListener('pointermove', mv); win.addEventListener('pointerup', up); win.addEventListener('pointercancel', off); win.addEventListener('contextmenu', own, true)
  return off
}
