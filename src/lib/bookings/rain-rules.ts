/** BEAT-THEM-1 — the rain plan: who is booked outside while it rains, where they can sit inside, and what wet days have meant here before. Pure, no AI. */
import { planRoom, type Move, type RoomBooking, type RoomTable } from './make-room-rules'

/** `hour` 13 is the time from 1 pm to 2 pm. */
export interface WetHour { hour: number; mm: number; chance: number }
/** Worth bringing people in for: at least as likely as not, and more than a few drops. */
export const MIN_CHANCE = 50, MIN_MM = 0.5
/** A day with more rain than this is a wet one. The same line the stock forecast draws. */
export const WET_DAY_MM = 2
export const wetHours = (hours: WetHour[]): WetHour[] => hours.filter(h => h.chance >= MIN_CHANCE && h.mm >= MIN_MM)
export const inRain = (b: Pick<RoomBooking, 'start' | 'duration'>, wet: WetHour[]) => wet.some(h => h.hour * 60 < b.start + b.duration && (h.hour + 1) * 60 > b.start)

export interface RainPlan { /** In the order they must be made. */ moves: Move[]; /** Outside in the rain, and not moved. */ stay: Array<{ booking: RoomBooking; why: 'chose' | 'no_room' }>; outside: number }
/** Biggest groups first, because they have the fewest places to go. Nobody is moved twice, and nobody is moved outside. */
export function planRain(tables: Array<RoomTable & { outdoors: boolean }>, bookings: RoomBooking[], wet: WetHour[], buffer: number): RainPlan {
  const out = new Set(tables.filter(t => t.outdoors).map(t => t.id)), inside = tables.map(t => (t.outdoors ? { ...t, target: false, open: false } : { ...t, target: t.open }))
  let now = bookings.map(b => ({ ...b })); const moves: Move[] = [], stay: RainPlan['stay'] = []
  const wetOnes = bookings.filter(b => out.has(b.table_id) && inRain(b, wet)).sort((a, b) => b.party - a.party || a.start - b.start || a.id.localeCompare(b.id))
  for (const b of wetOnes) {
    if (!b.movable || b.area) { stay.push({ booking: b, why: 'chose' }); continue }
    const p = planRoom({ party: b.party, start: b.start, duration: b.duration }, inside, now.filter(x => x.id !== b.id), buffer)
    if (!p) { stay.push({ booking: b, why: 'no_room' }); continue }
    const all = [...p.moves, { booking_id: b.id, name: b.name, party: b.party, start: b.start, from: b.table_id, to: p.table_id }], to = new Map(all.map(m => [m.booking_id, m.to]))
    moves.push(...all); now = now.map(x => (to.has(x.id) ? { ...x, table_id: to.get(x.id)!, movable: false } : x))
  }
  return { moves, stay, outside: wetOnes.length }
}
/** The same question for the rainy hours only: takings between two hours, wet days beside dry ones of the same weekday. */
export const hoursOnly = (days: Array<{ date: string; by_hour: Record<number, number> }>, from: number, to: number) => days.map(d => ({ date: d.date, revenue: Object.entries(d.by_hour).reduce((n, [h, v]) => n + (Number(h) * 60 < to && (Number(h) + 1) * 60 > from ? v : 0), 0) }))

// ── the next order ───────────────────────────────────────────────────────────────────────────────
export interface OrderLine { id: string; order_id: string; order: string; product_id: string; name: string; qty: number; /** Ordered by the case: how many are in one. Only whole cases change, and one always stays. */ pack?: number }
export interface OrderChange { line_id: string; order_id: string; order: string; name: string; from: number; to: number; wet: number; dry: number; wet_days: number }
/** What sells on a wet day of this weekday against a dry one, in units. A day the shop traded and sold none counts as none. Null = too few wet days. */
export function wetUnits(date: string, traded: string[], sold: Record<string, number>, rain: Record<string, number | null | undefined>): { wet: number; dry: number; wet_days: number } | null {
  const dow = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay(), known = traded.filter(d => typeof rain[d] === 'number'), dry = known.filter(d => rain[d]! <= WET_DAY_MM), wet = known.filter(d => rain[d]! > WET_DAY_MM)
  const dryOf = (k: number) => dry.filter(d => dow(d) === k).map(d => sold[d] ?? 0), pairs = wet.map(d => ({ n: sold[d] ?? 0, usual: dryOf(dow(d)) })).filter(p => p.usual.length >= 2 && middle(p.usual) > 0), usual = dryOf(dow(date))
  if (pairs.length < MIN_WET_DAYS || usual.length < 2) return null
  const share = middle(pairs.map(p => p.n / middle(p.usual))), d = middle(usual); return { dry: Math.round(d), wet: Math.round(d * share), wet_days: pairs.length }
}
/** Only the rainy day's own difference comes off or goes on: the rest of an order is for other days. */
export function orderChanges(lines: OrderLine[], units: Map<string, ReturnType<typeof wetUnits>>): OrderChange[] {
  return lines.flatMap(l => { const u = units.get(l.product_id); if (!u) return []; const by = u.wet - u.dry, pack = l.pack && l.pack > 1 ? l.pack : 1, to = Math.max(pack > 1 ? pack + (l.qty % pack) : 0, l.qty + Math.trunc(by / pack) * pack); return Math.abs(by) < 2 || Math.abs(by) < u.dry * 0.15 || to === l.qty ? [] : [{ line_id: l.id, order_id: l.order_id, order: l.order, name: l.name, from: l.qty, to, ...u }] })
}

// ── the roster ───────────────────────────────────────────────────────────────────────────────────
export interface RosterShift { id: string; staff_member_id: string; name: string; start: string; end: string; locked: boolean; absent: boolean }
export interface ShiftChange { shift_id: string; name: string; from: string; to: string; hours: number }
export const QUIET = -20, LEAST_ON = 2, LEAST_SHIFT = 180
const min = (iso: string, day: string) => (iso.slice(0, 10) > day ? 1440 : 0) + Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16))
/** One shift that could end up to two hours sooner: it ends while it rains, two others stay on, and it is still three hours long. `pct` is for the rainy hours. */
export function shorterShift(day: string, shifts: RosterShift[], from: number, to: number, pct: number | null): ShiftChange | null {
  if (pct === null || pct > QUIET) return null
  const on = shifts.filter(s => !s.absent).map(s => ({ ...s, a: min(s.start, day), z: min(s.end, day) })), rain = to - from
  for (const s of [...on].filter(x => !x.locked && x.z > from && x.z <= to + 60).sort((a, b) => b.a - a.a || a.id.localeCompare(b.id))) for (const cut of [120, 60]) {
    const z = s.z - cut; if (cut > rain || z < from || z - s.a < LEAST_SHIFT) continue
    let ok = true; for (let m = z; m < s.z; m += 15) if (new Set(on.filter(o => o.staff_member_id !== s.staff_member_id && o.a <= m && o.z > m).map(o => o.staff_member_id)).size < LEAST_ON) { ok = false; break }
    if (ok) { const e = z % 1440, d = z >= 1440 ? s.end.slice(0, 10) : day; return { shift_id: s.id, name: s.name, from: s.end, to: `${d}T${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}:00`, hours: cut / 60 } }
  }
  return null
}
export const rainKey = (m: Array<Pick<Move, 'booking_id' | 'from' | 'to'>>) => m.map(x => `${x.booking_id}:${x.from}>${x.to}`).join('|')

export interface WetTrade { /** Takings on wet days against dry ones of the same weekday. Null = too few to say. */ pct: number | null; wet_days: number }
export const MIN_WET_DAYS = 5
export const middle = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
/** Each wet trading day beside the usual dry day of the same weekday. A day with no sale is left out: closed and quiet look the same from here. */
export function wetTrade(days: Array<{ date: string; revenue: number }>, rain: Record<string, number | null | undefined>): WetTrade {
  const dow = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay(), dry = new Map<number, number[]>(), ratios: number[] = []
  const known = days.filter(d => d.revenue > 0 && typeof rain[d.date] === 'number')
  for (const d of known) if (rain[d.date]! <= WET_DAY_MM) dry.set(dow(d.date), [...(dry.get(dow(d.date)) ?? []), d.revenue])
  for (const d of known) { const usual = dry.get(dow(d.date)) ?? []; if (rain[d.date]! > WET_DAY_MM && usual.length >= 2) ratios.push(d.revenue / middle(usual)) }
  return { wet_days: ratios.length, pct: ratios.length >= MIN_WET_DAYS ? Math.round((middle(ratios) - 1) * 100) : null }
}
