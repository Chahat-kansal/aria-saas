/** CANOPY-WAYS-1 — a way of working: which apps are open, and where. Four come with Canopy; the owner keeps their own by arranging the windows and saying so. Pure. */
import { APPS, pageApp, type CanopyApp } from './apps'
import { front, type Act, type Area, type Win } from './windows'
import type { ShiftView } from './shift'

export interface Way { id: string; name: string; say: string; apps: string[]; /** The first app's part of the width. */ share?: number; /** The owner's own: each window's place, as a part of the desktop. */ at?: Array<{ x: number; y: number; w: number; h: number }> }
const page = (route: string) => 'page:' + route
const NAMES: Record<string, string> = { [page('/dashboard/staff/roster')]: 'Roster', [page('/dashboard/staff/timesheets')]: 'Timesheets' }
export const WAYS: Way[] = [
  { id: 'sell', name: 'Selling', say: 'The Till, orders beside it', apps: ['till', 'orders', 'kitchen'], share: 0.66 },
  { id: 'order', name: 'Ordering', say: 'Stock, orders, suppliers', apps: ['stock', 'purchases', 'suppliers'], share: 0.6 },
  { id: 'roster', name: 'Roster', say: 'The week beside your bookings', apps: [page('/dashboard/staff/roster'), 'bookings'], share: 0.64 },
  { id: 'close', name: 'Closing', say: 'Count up, and check the hours', apps: ['today', page('/dashboard/staff/timesheets')], share: 0.5 },
]
/** An app by its id, a page kept as one included. `more` is what this computer knows besides. */
export const appOf = (id: string, more: CanopyApp[] = []): CanopyApp | undefined => APPS.find(a => a.id === id) ?? more.find(a => a.id === id) ?? (id.startsWith('page:') ? pageApp(id.slice(5), NAMES[id] ?? 'Aria') : undefined)
/** What to do to the windows. Apps this shop does not have are left out. */
export function arrangeFor(w: Way, industry: string | null, more: CanopyApp[] = []): Act {
  const l = w.apps.map((id, i) => ({ a: appOf(id, more), at: w.at?.[i] })).filter((x): x is { a: CanopyApp; at: undefined | { x: number; y: number; w: number; h: number } } => !!x.a && (!x.a.fits || x.a.fits(industry)))
  return { do: 'arrange', wins: l.map(({ a }) => ({ id: a.id, app: a.id, title: a.name, route: a.route, w: a.w, h: a.h, min: a.min })), share: w.share, at: w.at ? l.map(x => x.at!) : undefined }
}
const seen = (wins: Win[]) => wins.filter(w => !w.hidden)
/** The same windows in the same places? Then that way of working is the one in use. */
export const placesOf = (wins: Win[]) => seen(wins).map(w => [w.id, w.x, w.y, w.w, w.h, w.fill ?? ''].join()).sort().join('|')
/** Keep what is on the desktop now as the owner's own. */
export function keepWay(name: string, wins: Win[], a: Area, drawnAt: (w: Win) => { x: number; y: number; w: number; h: number }): Way {
  const f = front(wins), l = seen(wins).sort((p, q) => Number(q === f) - Number(p === f) || q.z - p.z).slice(0, 6), r = (n: number, of: number) => Math.round((n / of) * 1000) / 1000
  return { id: 'own:' + name.toLowerCase(), name, say: l.map(w => w.title).join(', '), apps: l.map(w => w.app), at: l.map(w => { const b = drawnAt(w); return { x: r(b.x, a.w), y: r(b.y, a.h), w: r(b.w, a.w), h: r(b.h, a.h) } }) }
}
export function readWays(raw: string | null): Way[] {
  try { const l = JSON.parse(raw ?? '[]') as Way[]; return Array.isArray(l) ? l.filter(w => w && typeof w.id === 'string' && w.id.startsWith('own:') && typeof w.name === 'string' && Array.isArray(w.apps) && w.apps.every(x => typeof x === 'string') && Array.isArray(w.at) && w.at.length === w.apps.length && w.at.every(b => b && [b.x, b.y, b.w, b.h].every(Number.isFinite))).slice(0, 6).map(w => ({ id: w.id, name: w.name.slice(0, 24), say: String(w.say ?? ''), apps: w.apps.slice(0, 6), at: w.at!.slice(0, 6) })) : [] } catch { return [] }
}

/** How today's sales stand against a usual day like this, up to this minute. null when there are too few days behind it to say. */
export function againstUsual(v: Pick<ShiftView, 'sales' | 'now_hour' | 'phase' | 'overdue'>): { by: number; usual: number } | null {
  const s = v.sales; if (!s || v.phase !== 'running' || v.overdue || s.usual_days < 2) return null
  let usual = 0; for (const [h, n] of Object.entries(s.usual_by_hour)) usual += n * Math.max(0, Math.min(1, v.now_hour - Number(h)))
  return usual < 20 ? null : { by: Math.round(s.total - usual), usual }
}

/** How wide a way is in the switch. Worked out from its name, so the light behind it can move without measuring. */
export const segment = (name: string) => Math.max(78, Math.min(150, Math.round(name.length * 8.2 + 30)))
const MORE = 46, BESIDE = 158
/** What fits in the switch. Canopy's own four stay together: when they don't all fit, all of them go under one button. `beside`: there is room to keep or forget a layout right next to it. */
export function fitWays(ways: Way[], room: number, act: boolean): { shown: Way[]; rest: Way[]; beside: boolean } {
  const all = 8 + ways.reduce((n, w) => n + segment(w.name), 0)
  if (all <= room) { const beside = act && all + BESIDE <= room; if (beside || !act || all + MORE <= room) return { shown: ways, rest: [], beside } }
  let used = 8 + MORE, n = 0
  while (n < ways.length && used + segment(ways[n].name) <= room) used += segment(ways[n++].name)
  return n < Math.min(4, ways.length) ? { shown: [], rest: ways, beside: false } : { shown: ways.slice(0, n), rest: ways.slice(n), beside: false }
}
