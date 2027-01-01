/**
 * ARIA-PHONE-2 — how the phone moves. Everything on it that slides is either under a thumb or on a spring, never on a timer:
 * a spring can be caught half way and sent back, and it starts at the speed the thumb let go.
 */
export interface Spring { stop: () => { x: number; v: number } }
export const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** One step of a spring. `response` is roughly how many seconds it takes; `damping` 1 settles without a bounce. Pure, so it can be tested. */
export function springStep(x: number, v: number, to: number, dt: number, response: number, damping: number): { x: number; v: number } {
  const w = (2 * Math.PI) / response, n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n
  for (let i = 0; i < n; i++) { v += (-w * w * (x - to) - 2 * damping * w * v) * h; x += v * h }
  return { x, v }
}

export function spring(o: { from: number; to: number; v?: number; response?: number; damping?: number; eps?: number; on: (x: number) => void; done?: () => void }): Spring {
  let x = o.from, v = o.v ?? 0, last = 0, raf = 0, live = true
  const eps = o.eps ?? 0.001
  const end = () => { live = false; x = o.to; v = 0; o.on(x); o.done?.() }
  if (reduced()) { end(); return { stop: () => ({ x, v }) } }
  const frame = (t: number) => {
    if (!live) return
    // a page that was busy for a moment carries on from where it was, it does not jump
    const dt = last ? Math.min(0.034, (t - last) / 1000) : 1 / 60
    last = t
    ;({ x, v } = springStep(x, v, o.to, dt, o.response ?? 0.38, o.damping ?? 0.86))
    if (Math.abs(x - o.to) < eps && Math.abs(v) < eps * 12) { end(); return }
    o.on(x)
    raf = requestAnimationFrame(frame)
  }
  raf = requestAnimationFrame(frame)
  return { stop: () => { live = false; cancelAnimationFrame(raf); return { x, v } } }
}

/** Speed of a thumb in px per second, from the last tenth of a second only: a pause before letting go counts as a stop.
    A busy phone may report the thumb less often than that; then the last two reports are used. */
export class Speed {
  private p: [number, number][] = []
  add(pos: number, t: number) { this.p.push([pos, t]); while (this.p.length > 2 && t - this.p[0][1] > 100) this.p.shift() }
  at(t: number) { let a = this.p.filter(q => t - q[1] <= 100); if (a.length === 1 && this.p.length > 1) a = this.p.slice(-2); if (a.length < 2) return 0; const f = a[0], l = a[a.length - 1]; return l[1] === f[1] ? 0 : ((l[0] - f[0]) / (l[1] - f[1])) * 1000 }
}
/** Where a flick would come to rest. Decides open or shut by where it was going, not only by where it was let go. */
export const project = (x: number, v: number) => x + (v / 1000) * 220
/** Past the end a drag gets heavier instead of stopping dead. */
export const rubber = (over: number, size: number) => (1 - 1 / ((over * 0.55) / size + 1)) * size
export const buzz = (ms = 8) => { try { navigator.vibrate?.(ms) } catch { /* this phone does not */ } }

/** A panel that is somewhere between shut (0) and open (1). The thumb and the spring both move the same number. */
export class Slider {
  p: number
  private s: Spring | null = null
  constructor(start: number, private on: (p: number) => void, private settled: (open: boolean) => void) { this.p = start }
  /** Take hold of it, even mid-flight. */
  grab() { const r = this.s?.stop(); this.s = null; if (r) this.p = r.x; return this.p }
  set(p: number) { this.p = p; this.on(p) }
  go(open: boolean, v = 0) {
    this.grab()
    this.s = spring({ from: this.p, to: open ? 1 : 0, v, damping: Math.abs(v) > 1.5 ? 0.84 : 1, response: 0.36, on: p => { this.p = p; this.on(p) }, done: () => { this.s = null; this.settled(open) } })
  }
  /** Let go: `v` in panels per second, `from` where it was taken hold of. A quarter of the way is enough to mean it. */
  release(v: number, from = this.p) { this.go(project(this.p, v) > (from < 0.5 ? 0.25 : 0.75), v) }
}
