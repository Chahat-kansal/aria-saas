'use client'
/** ARIA-PHONE-6 — a finger turning something in 3D: one finger turns and tilts, two zoom and slide, letting go lets it run on. Draws only while something moves. */
export interface View { turn: number; lift: number; zoom: number; x: number; z: number }
export interface Limits { turn?: [number, number]; lift: [number, number]; zoom: [number, number]; /** How far two fingers may slide it, in metres. */ slide?: [number, number] }
const clamp = (v: number, [a, b]: [number, number]) => Math.max(a, Math.min(b, v))

export function turnable(el: HTMLElement, start: View, lim: Limits, o: { draw: (v: View) => void; tap: (x: number, y: number) => void; speed?: number; still: boolean }) {
  const v: View = { ...start }, go: View = { ...start }, pts = new Map<number, { x: number; y: number }>()
  let raf = 0, last = 0, spin = 0, moved = 0, downAt = 0, pinch: { d: number; zoom: number; x: number; y: number } | null = null, dead = false
  const k = o.speed ?? 0.008
  const fit = () => { if (lim.turn) go.turn = clamp(go.turn, lim.turn); go.lift = clamp(go.lift, lim.lift); go.zoom = clamp(go.zoom, lim.zoom); if (lim.slide) { go.x = clamp(go.x, [-lim.slide[0], lim.slide[0]]); go.z = clamp(go.z, [-lim.slide[1], lim.slide[1]]) } }
  const step = (now: number) => {
    raf = 0; if (dead) return
    const dt = Math.min(50, now - last || 16); last = now
    if (!pts.size && Math.abs(spin) > 0.00004) { go.turn += spin * dt; spin *= Math.exp(-dt / 320); fit() } else if (!pts.size) spin = 0
    const e = o.still ? 1 : 1 - Math.exp(-dt / 55); let off = 0
    for (const n of ['turn', 'lift', 'zoom', 'x', 'z'] as const) { v[n] += (go[n] - v[n]) * e; off += Math.abs(go[n] - v[n]) }
    o.draw(v)
    if (off > 0.0006 || spin) wake()
  }
  const wake = () => { if (!raf && !dead) { raf = requestAnimationFrame(step) } }
  const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }
  const slide = (dx: number, dy: number) => { if (!lim.slide) return; const s = 0.012 / v.zoom; go.x -= (dx * Math.cos(v.turn) + dy * Math.sin(v.turn)) * s; go.z -= (-dx * Math.sin(v.turn) + dy * Math.cos(v.turn)) * s }
  const down = (e: PointerEvent) => { if (e.button > 0) return; try { el.setPointerCapture(e.pointerId) } catch { /* already gone */ } pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); spin = 0; last = performance.now(); if (pts.size === 1) { moved = 0; downAt = e.timeStamp } if (pts.size === 2) { const t = two(); pinch = { ...t, zoom: go.zoom }; moved = 99 } }
  const move = (e: PointerEvent) => {
    const p = pts.get(e.pointerId); if (!p) return
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.hypot(dx, dy)
    if (pinch && pts.size === 2) { const t = two(); go.zoom = pinch.zoom * (t.d / pinch.d); slide(t.x - pinch.x, t.y - pinch.y); pinch.x = t.x; pinch.y = t.y } else if (pts.size === 1 && moved > 6) { go.turn -= dx * k; go.lift += dy * 0.006; spin = o.still ? 0 : (-dx * k) / 16 }
    fit(); wake()
  }
  const up = (e: PointerEvent) => {
    if (!pts.delete(e.pointerId)) return
    if (pts.size < 2) pinch = null
    if (e.type === 'pointerup' && !pts.size && moved < 8 && e.timeStamp - downAt < 450) { const r = el.getBoundingClientRect(); o.tap(e.clientX - r.left, e.clientY - r.top) }
    wake()
  }
  const wheel = (e: WheelEvent) => { e.preventDefault(); go.zoom *= Math.exp(-e.deltaY * 0.0015); fit(); wake() }
  /* a keyboard turns it too */
  const key = (e: KeyboardEvent) => { const d = ({ ArrowLeft: [0.2, 0], ArrowRight: [-0.2, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12] } as Record<string, [number, number]>)[e.key]; if (d) { e.preventDefault(); go.turn += d[0]; go.lift += d[1] } else if (e.key === '+' || e.key === '=') go.zoom *= 1.2; else if (e.key === '-') go.zoom /= 1.2; else return; fit(); wake() }
  el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('keydown', key)
  fit(); wake()
  return {
    view: v, wake,
    to(n: Partial<View>) { Object.assign(go, n); spin = 0; fit(); wake() },
    close() { dead = true; cancelAnimationFrame(raf); el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('wheel', wheel); el.removeEventListener('keydown', key) },
  }
}
