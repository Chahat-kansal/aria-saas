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
export const buzz = (ms: number | number[] = 8) => { try { navigator.vibrate?.(ms) } catch { /* this phone does not */ } }

/** A whole spring worked out at once, 60 steps a second. Handed to the browser as one animation, it runs on the graphics chip and stays smooth while the page is busy. */
export function curve(o: { v?: number; response?: number; damping?: number }): number[] {
  const ps = [0]
  let x = 0, v = o.v ?? 0
  if (!reduced()) for (let i = 0; i < 90; i++) { ({ x, v } = springStep(x, v, 1, 1 / 60, o.response ?? 0.38, o.damping ?? 0.86)); ps.push(x); if (Math.abs(x - 1) < 0.0015 && Math.abs(v) < 0.02) break }
  ps.push(1)
  return ps
}
export const lengthOf = (ps: number[]) => Math.max(1, ((ps.length - 1) * 1000) / 60)

/** One thing to move with a panel, and how it looks at any point of the way. Only transform and opacity: the browser can move those without drawing again. */
export type Part = [el: HTMLElement, at: (p: number) => { transform?: string; opacity?: string }]
/** A panel that is somewhere between shut (0) and open (1). The thumb moves it directly; let go, the browser runs the rest. */
export class Slider {
  p: number
  private run: { ps: number[]; from: number; to: number; t: number; all: Animation[]; timer: number } | null = null
  constructor(start: number, private parts: () => Part[], private settled: (open: boolean) => void, private feel: { response?: number; damping?: number } = {}) { this.p = start }
  /** Take hold of it, even mid-flight: where it is now is read from the clock, not from the page. */
  grab() {
    const r = this.run
    if (r) {
      const i = Math.min(r.ps.length - 1, ((performance.now() - r.t) * 60) / 1000), a = Math.floor(i), b = Math.min(r.ps.length - 1, a + 1)
      this.p = r.from + (r.to - r.from) * (r.ps[a] + (r.ps[b] - r.ps[a]) * (i - a))
      this.run = null; window.clearTimeout(r.timer); this.set(this.p); r.all.forEach(x => x.cancel())
    }
    return this.p
  }
  set(p: number) { this.p = p; for (const [el, at] of this.parts()) Object.assign(el.style, at(p)) }
  go(open: boolean, v = 0) {
    this.grab()
    const from = this.p, to = open ? 1 : 0, d = to - from
    if (Math.abs(d) < 0.002) { this.set(to); this.settled(open); return }
    const ps = curve({ v: v / d, response: this.feel.response ?? 0.36, damping: Math.abs(v) > 1.2 ? 0.86 : this.feel.damping ?? 0.96 }), ms = lengthOf(ps), parts = this.parts()
    const all = parts.map(([el, at]) => el.animate(ps.map(x => at(from + d * x)), { duration: ms, easing: 'linear', fill: 'forwards' }))
    const me = { ps, from, to, t: performance.now(), all, timer: 0 }
    me.timer = window.setTimeout(() => { if (this.run !== me) return; this.run = null; this.set(to); all.forEach(x => x.cancel()); this.settled(open) }, ms + 20)
    this.run = me
  }
  /** Let go: `v` in panels per second, `from` where it was taken hold of. A quarter of the way is enough to mean it. */
  release(v: number, from = this.p) { this.go(project(this.p, v) > (from < 0.5 ? 0.25 : 0.75), v) }
}
