/** CANOPY-OS-1 — the window system. It knows nothing about any app: it moves boxes about inside `area` (the desktop, less the bar and dock). */
export interface Area { w: number; h: number }
export interface Box { x: number; y: number; w: number; h: number }
export type Fill = 'full' | 'left' | 'right' | null
export interface Win extends Box { id: string; app: string; title: string; route: string | null; z: number; hidden: boolean; fill: Fill }
export interface OpenAsk { id: string; app: string; title: string; route: string | null; w: number; h: number }
export type Act =
  | { do: 'open'; win: OpenAsk } | { do: 'focus' | 'close' | 'hide'; id: string } | { do: 'move'; id: string; x: number; y: number } | { do: 'size'; id: string; box: Partial<Box> }
  | { do: 'fill'; id: string; fill: Fill } | { do: 'hideAll' } | { do: 'tile' } | { do: 'restore'; wins: Win[] } | { do: 'closeAll' } | { do: 'refit'; was: Area }

export const MIN = { w: 340, h: 280 }, NARROW = 720, GAP = 10
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), n))
export const topZ = (wins: Win[]) => wins.reduce((m, w) => Math.max(m, w.z), 0)
/** The one in front, or none. */
export const front = (wins: Win[]) => wins.filter(w => !w.hidden).sort((a, b) => b.z - a.z)[0] ?? null

/** Where a window is really drawn. Filled ones follow the desktop's size, and no window can be lost off the edge of a smaller screen. */
export function drawn(w: Win, a: Area): Box {
  if (w.fill === 'full' || a.w < NARROW) return { x: 0, y: 0, w: a.w, h: a.h }
  if (w.fill) { const half = (a.w - GAP * 3) / 2; return { x: w.fill === 'left' ? GAP : GAP * 2 + half, y: GAP, w: half, h: a.h - GAP * 2 } }
  const width = clamp(w.w, MIN.w, a.w), height = clamp(w.h, MIN.h, a.h)
  return { x: clamp(w.x, 120 - width, a.w - 120), y: clamp(w.y, 0, a.h - 44), w: width, h: height }
}
/** Dropping a window by its title at an edge fills that side; at the top it fills the desktop. */
export const edgeFill = (px: number, py: number, a: Area): Fill => a.w < NARROW ? null : py <= 4 ? 'full' : px <= 12 ? 'left' : px >= a.w - 12 ? 'right' : null

export function step(wins: Win[], act: Act, a: Area): Win[] {
  const up = (id: string, f: (w: Win) => Partial<Win>) => wins.map(w => (w.id === id ? { ...w, ...f(w) } : w))
  switch (act.do) {
    case 'open': {
      const has = wins.find(w => w.id === act.win.id)
      if (has) return up(has.id, () => ({ hidden: false, z: topZ(wins) + 1, route: act.win.route ?? has.route }))
      const w = Math.round(clamp(Math.min(act.win.w, a.w * 0.68), MIN.w, a.w - 40)), h = Math.round(clamp(Math.min(act.win.h, a.h * 0.84), MIN.h, a.h - 24)), n = wins.filter(x => !x.hidden).length
      // Each new window sits a little down and across from the last, and starts again before it runs out of room.
      const x = clamp((a.w - w) / 2 + ((n % 5) - 1) * 84, 12, a.w - w - 12), y = clamp((a.h - h) / 2 + ((n % 5) - 1) * 34, 8, a.h - h - 8)
      return [...wins, { ...act.win, x: Math.round(x), y: Math.round(y), w, h, z: topZ(wins) + 1, hidden: false, fill: null }]
    }
    case 'focus': return front(wins)?.id === act.id ? wins : up(act.id, () => ({ hidden: false, z: topZ(wins) + 1 }))
    case 'close': return wins.filter(w => w.id !== act.id)
    case 'hide': return up(act.id, () => ({ hidden: true }))
    case 'hideAll': return wins.some(w => !w.hidden) ? wins.map(w => ({ ...w, hidden: true })) : wins.map(w => ({ ...w, hidden: false }))
    case 'closeAll': return []
    case 'move': return up(act.id, () => ({ x: Math.round(act.x), y: Math.round(act.y), fill: null }))
    case 'size': return up(act.id, w => ({ ...act.box, w: Math.max(MIN.w, act.box.w ?? w.w), h: Math.max(MIN.h, act.box.h ?? w.h), fill: null }))
    case 'fill': return up(act.id, () => ({ fill: act.fill, hidden: false, z: topZ(wins) + 1 }))
    case 'tile': {
      const on = wins.filter(w => !w.hidden).sort((p, q) => q.z - p.z).slice(0, a.h > 760 ? 4 : 3), n = on.length
      if (!n) return wins
      // The one in front gets the big half; the next two or three share the other side, and any more step into the dock. Two are halves, one fills.
      if (n === 1) return up(on[0].id, () => ({ fill: 'full' as const }))
      const big = Math.round((a.w - GAP * 3) * (n === 2 ? 0.5 : 0.6)), side = a.w - GAP * 3 - big, each = (a.h - GAP * n) / (n - 1)
      const at = new Map<string, Box>(on.map((w, i) => [w.id, i === 0 ? { x: GAP, y: GAP, w: big, h: a.h - GAP * 2 } : { x: GAP * 2 + big, y: Math.round(GAP + (i - 1) * (each + GAP)), w: side, h: Math.max(MIN.h, Math.round(each)) }]))
      return wins.map(w => { const b = at.get(w.id); return b ? { ...w, ...b, fill: null } : { ...w, hidden: true } })
    }
    case 'restore': return act.wins
    // The desktop changed size (the dock moved, the screen turned): one that was wholly on it stays wholly on it. One left hanging over the edge on purpose is left.
    case 'refit': return wins.map(w => (w.fill || w.x < 0 || w.x + w.w > act.was.w + 1 || w.y + w.h > act.was.h + 1 ? w : (() => { const ww = Math.min(w.w, a.w), hh = Math.min(w.h, a.h); return { ...w, w: ww, h: hh, x: Math.max(0, Math.min(w.x, a.w - ww)), y: Math.max(0, Math.min(w.y, a.h - hh)) } })()))
  }
}

/** What was open last time, checked: a saved layout is only ever read as boxes and Aria's own addresses. */
export function readSaved(raw: string | null, known: (app: string) => boolean): Win[] {
  try {
    const l = JSON.parse(raw ?? '[]') as Win[]
    if (!Array.isArray(l)) return []
    return l.filter(w => w && typeof w.id === 'string' && known(w.app) && [w.x, w.y, w.w, w.h, w.z].every(Number.isFinite) && (w.route === null || isPage(w.route)))
      .slice(0, 12).map(w => ({ id: w.id, app: w.app, title: String(w.title), route: w.route, x: w.x, y: w.y, w: w.w, h: w.h, z: w.z, hidden: !!w.hidden, fill: w.fill === 'full' || w.fill === 'left' || w.fill === 'right' ? w.fill : null }))
  } catch { return [] }
}
/** One of Aria's own pages, and never the desktop inside itself. */
export const isPage = (r: unknown): r is string => typeof r === 'string' && /^\/(dashboard|pos|inventory|visa)(\/|\?|$)/.test(r) && !r.includes('..')
