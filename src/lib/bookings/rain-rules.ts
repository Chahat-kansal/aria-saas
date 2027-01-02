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
