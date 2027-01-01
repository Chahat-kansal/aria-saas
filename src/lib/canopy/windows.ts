/** CANOPY-OS-1 — the window system. It knows nothing about any app: it moves boxes about inside `area` (the desktop, less the bar and dock). */
export interface Area { w: number; h: number }
export interface Box { x: number; y: number; w: number; h: number }
export type Fill = 'full' | 'left' | 'right' | null
export interface Win extends Box { id: string; app: string; title: string; route: string | null; z: number; hidden: boolean; fill: Fill; /** The narrowest this app still works at. */ min?: number }
export interface OpenAsk { id: string; app: string; title: string; route: string | null; w: number; h: number; min?: number }
export type Act =
  | { do: 'open'; win: OpenAsk } | { do: 'focus' | 'close' | 'hide'; id: string } | { do: 'move'; id: string; x: number; y: number } | { do: 'size'; id: string; box: Partial<Box> }
  | { do: 'fill'; id: string; fill: Fill } | { do: 'hideAll' } | { do: 'tile' } | { do: 'restore'; wins: Win[] } | { do: 'closeAll' } | { do: 'refit'; was: Area }
  /** A way of working: these open, in these places, and everything else steps into the dock. */
  | { do: 'arrange'; wins: OpenAsk[]; share?: number; at?: Box[] }

export const MIN = { w: 340, h: 280 }, NARROW = 720, GAP = 10, LOW = 600
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), n))
/** Room an app needs to be used at all, as far as this desktop has it. */
const least = (w: { min?: number }, a: Area) => Math.min(Math.max(MIN.w, w.min ?? 0), Math.max(MIN.w, a.w - GAP * 2))
export const topZ = (wins: Win[]) => wins.reduce((m, w) => Math.max(m, w.z), 0)
/** The one in front, or none. */
export const front = (wins: Win[]) => wins.filter(w => !w.hidden).sort((a, b) => b.z - a.z)[0] ?? null

/** Where a window is really drawn. Filled ones follow the desktop's size, and no window can be lost off the edge of a smaller screen. */
export function drawn(w: Win, a: Area, all: Win[] = []): Box {
  if (w.fill === 'full' || a.w < NARROW) return { x: 0, y: 0, w: a.w, h: a.h }
  if (w.fill) { // a half, unless one of the two needs more than that: then the other gets what is left
    const half = (a.w - GAP * 3) / 2, other = all.find(o => o.id !== w.id && !o.hidden && (o.fill === 'left' || o.fill === 'right') && o.fill !== w.fill), mine = Math.max(half, least(w, a))
    const width = mine > half ? mine : Math.max(MIN.w, Math.min(half, a.w - GAP * 3 - (other ? least(other, a) : 0)))
    return { x: w.fill === 'left' ? GAP : a.w - GAP - width, y: GAP, w: width, h: a.h - GAP * 2 }
  }
  const width = clamp(w.w, least(w, a), a.w), height = clamp(w.h, MIN.h, a.h)
  return { x: clamp(w.x, 120 - width, a.w - 120), y: clamp(w.y, 0, a.h - 44), w: width, h: height }
}
/** Dropping a window by its title at an edge fills that side; at the top it fills the desktop. */
export const edgeFill = (px: number, py: number, a: Area): Fill => a.w < NARROW ? null : py <= 4 ? 'full' : px <= 12 ? 'left' : px >= a.w - 12 ? 'right' : null

export function step(wins: Win[], act: Act, a: Area): Win[] {
  const up = (id: string, f: (w: Win) => Partial<Win>) => wins.map(w => (w.id === id ? { ...w, ...f(w) } : w))
  switch (act.do) {
    case 'open': {
      const has = wins.find(w => w.id === act.win.id)
      if (has) return up(has.id, () => ({ hidden: false, z: topZ(wins) + 1, route: act.win.route ?? has.route, min: act.win.min ?? has.min }))
      // On a low screen (a laptop with the browser’s own bars above it) a page gets all the room there is, and Smaller still makes it a window.
      const page = !!act.win.route, w = Math.round(clamp(page ? Math.min(Math.max(act.win.w, a.w * 0.74), a.w * 0.82) : Math.min(act.win.w, a.w * 0.68), least(act.win, a), a.w - 40)), h = Math.round(clamp(page ? a.h * 0.93 : Math.min(act.win.h, a.h * 0.93), MIN.h, a.h - 16)), n = wins.filter(x => !x.hidden).length
      // Each new window sits a little down and across from the last, and starts again before it runs out of room.
      const x = clamp((a.w - w) / 2 + ((n % 5) - 1) * 84, 12, a.w - w - 12), y = clamp((a.h - h) / 2 + ((n % 5) - 1) * 34, 8, a.h - h - 8)
      return [...wins, { ...act.win, x: Math.round(x), y: Math.round(y), w, h, z: topZ(wins) + 1, hidden: false, fill: (page || act.win.app === 'today') && a.h < LOW ? 'full' : null }]
    }
    case 'focus': return front(wins)?.id === act.id ? wins : up(act.id, () => ({ hidden: false, z: topZ(wins) + 1 }))
    case 'close': return wins.filter(w => w.id !== act.id)
    case 'hide': return up(act.id, () => ({ hidden: true }))
    case 'hideAll': return wins.some(w => !w.hidden) ? wins.map(w => ({ ...w, hidden: true })) : wins.map(w => ({ ...w, hidden: false }))
    case 'closeAll': return []
    case 'move': return up(act.id, () => ({ x: Math.round(act.x), y: Math.round(act.y), fill: null }))
    case 'size': return up(act.id, w => ({ ...act.box, w: Math.max(least(w, a), act.box.w ?? w.w), h: Math.max(MIN.h, act.box.h ?? w.h), fill: null }))
    case 'fill': return up(act.id, () => ({ fill: act.fill, hidden: false, z: topZ(wins) + 1 }))
    case 'tile': {
      const on = wins.filter(w => !w.hidden).sort((p, q) => q.z - p.z).slice(0, a.h > 760 ? 4 : 3), n = on.length
      if (!n) return wins
      // The one in front gets the big half; the next two or three share the other side, and any more step into the dock. Two are halves, one fills.
      if (n === 1) return up(on[0].id, () => ({ fill: 'full' as const }))
      return share(wins, on, n === 2 ? 0.5 : 0.6, a)
    }
    case 'arrange': {
      const ids = new Set(act.wins.map(w => w.id)), top = topZ(wins), n = act.wins.length
      const on = act.wins.map((w, i): Win => { const has = wins.find(x => x.id === w.id); return { ...(has ?? { ...w, x: 0, y: 0 }), min: w.min, route: has?.route ?? w.route, hidden: false, fill: null, z: top + n - i } })
      const all = [...wins.filter(w => !ids.has(w.id)).map(w => ({ ...w, hidden: true })), ...on]
      if (act.at) return all.map(w => { const i = on.indexOf(w), b = act.at?.[i]; return b ? { ...w, x: Math.round(b.x * a.w), y: Math.round(b.y * a.h), w: Math.max(least(w, a), Math.round(b.w * a.w)), h: Math.max(MIN.h, Math.round(b.h * a.h)) } : w })
      return n < 2 ? all.map(w => (ids.has(w.id) ? { ...w, fill: 'full' as const } : w)) : share(all, on, act.share ?? 0.6, a)
    }
    case 'restore': return act.wins
    // The desktop changed size (the dock moved, the screen turned): one that was wholly on it stays wholly on it. One left hanging over the edge on purpose is left.
    case 'refit': return wins.map(w => (w.fill || w.x < 0 || w.x + w.w > act.was.w + 1 || w.y + w.h > act.was.h + 1 ? w : (() => { const ww = Math.min(w.w, a.w), hh = Math.min(w.h, a.h); return { ...w, w: ww, h: hh, x: Math.max(0, Math.min(w.x, a.w - ww)), y: Math.max(0, Math.min(w.y, a.h - hh)) } })()))
  }
}

/**
 * One big part and a column beside it. The big part goes to a window that cannot work narrow (the Till), else to the first. When there is no
 * room left beside it, it gets the whole desktop and the others wait in the dock: a Till nobody can sell on is worse than one app at a time.
 */
function share(wins: Win[], on: Win[], part: number, a: Area): Win[] {
  const big = on.find(w => (w.min ?? 0) > MIN.w) ?? on[0], rest = on.filter(w => w !== big), n = rest.length, room = a.w - GAP * 3, wide = Math.max(Math.round(room * part), least(big, a)), side = room - wide
  if (side < MIN.w) return wins.map(w => (w.id === big.id ? { ...w, fill: 'full' as const, hidden: false, z: topZ(wins) + 1 } : { ...w, hidden: true }))
  const each = Math.round((a.h - GAP * (n + 1)) / n), at = new Map<string, Box>([[big.id, { x: GAP, y: GAP, w: wide, h: a.h - GAP * 2 }], ...rest.map((w, i): [string, Box] => [w.id, { x: GAP * 2 + wide, y: GAP + i * (each + GAP), w: side, h: Math.max(MIN.h, each) }])])
  return wins.map(w => { const b = at.get(w.id); return b ? { ...w, ...b, fill: null } : { ...w, hidden: true } })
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
