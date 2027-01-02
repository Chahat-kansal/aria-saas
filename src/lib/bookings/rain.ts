/**
 * BEAT-THEM-1 — the rain plan for a day: the forecast for the shop's own address, who is booked outside in it, and what wet days have done to takings here.
 * Nothing moves and nobody is told until a person presses. No forecast is never read as no rain. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { geocodeAddress } from '@/lib/aria/signals/geocode'
import { getRevenueByDay } from '@/lib/aria/revenue-snapshot'
import { addDaysYmd, businessToday } from '@/lib/date-au'
import { carryOut, loadFloor, type Floor, type ShownMove } from './make-room'
import { changeOrder, changeShift, orderPlan, shiftPlan, type ShiftPlan } from './rain-changes'
import { hoursOnly, planRain, rainKey, wetHours, wetTrade, type OrderChange, type WetHour, type WetTrade } from './rain-rules'
import { clock } from './waitlist-rules'

export interface Forecast { hours: Record<string, WetHour[]>; rain: Record<string, number | null> }
const DAYS_BACK = 91, DAYS_ON = 3
/** Open-Meteo, as elsewhere in Aria. With OPEN_METEO_API_KEY set it uses their paid address. null = not known just now. */
export async function readForecast(lat: number, lng: number, tz: string): Promise<Forecast | null> {
  const key = process.env.OPEN_METEO_API_KEY, q = new URLSearchParams({ latitude: String(lat), longitude: String(lng), hourly: 'precipitation,precipitation_probability', daily: 'precipitation_sum', past_days: String(DAYS_BACK), forecast_days: String(DAYS_ON), timezone: tz, ...(key ? { apikey: key } : {}) })
  try {
    const r = await fetch(`https://${key ? 'customer-' : ''}api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(6000) })
    if (!r.ok) { console.error('[rain] forecast refused:', r.status); return null }
    const j = await r.json() as { hourly?: { time?: string[]; precipitation?: Array<number | null>; precipitation_probability?: Array<number | null> }; daily?: { time?: string[]; precipitation_sum?: Array<number | null> } }
    if (!j.hourly?.time?.length || !j.daily?.time?.length) return null
    const hours: Forecast['hours'] = {}, rain: Forecast['rain'] = {}
    // Their 14:00 is the rain that fell from 13:00 to 14:00; their 00:00 belongs to the day before.
    j.hourly.time.forEach((t, i) => { const mm = j.hourly!.precipitation?.[i], chance = j.hourly!.precipitation_probability?.[i]; if (mm == null || chance == null) return; const h = Number(t.slice(11, 13)), day = h ? t.slice(0, 10) : addDaysYmd(t.slice(0, 10), -1); (hours[day] ??= []).push({ hour: h ? h - 1 : 23, mm, chance }) })
    j.daily.time.forEach((d, i) => { rain[d] = j.daily!.precipitation_sum?.[i] ?? null })
    return { hours, rain }
  } catch (e) { console.error('[rain] no forecast:', (e as Error).message); return null }
}

interface Place { name: string; tz: string; at: { lat: number; lng: number } | null }
async function placeOf(bid: string): Promise<Place> {
  const [biz, outs] = await Promise.all([
    supabaseAdmin.from('businesses').select('name, timezone, lat, lng, address, suburb, city').eq('id', bid).maybeSingle(),
    supabaseAdmin.from('pos_outlets').select('lat, lng, address, is_default').eq('business_id', bid),
  ])
  const err = biz.error ?? outs.error; if (err) throw new Error('address read failed: ' + err.message)
  const b = biz.data as { name: string | null; timezone: string | null; lat: number | null; lng: number | null; address: string | null; suburb: string | null; city: string | null } | null
  const all = (outs.data ?? []) as Array<{ lat: number | null; lng: number | null; address: string | null; is_default: boolean | null }>, o = all.find(x => x.is_default) ?? all[0]
  const base = { name: b?.name ?? 'The venue', tz: b?.timezone || 'Australia/Melbourne' }
  for (const x of [o, b]) if (x?.lat != null && x.lng != null) return { ...base, at: { lat: Number(x.lat), lng: Number(x.lng) } }
  for (const s of [o?.address, b?.address, b?.suburb, b?.city]) if (s?.trim()) { const g = await geocodeAddress(s); if (g) return { ...base, at: { lat: g.lat, lng: g.lng } } }
  return { ...base, at: null }
}

export interface RainDay {
  date: string; from: number; to: number; mm: number; chance: number; outside: number; key: string; moves: ShownMove[]; floor: Floor | null
  stay: Array<{ id: string; name: string; party: number; time: string; table: string; why: 'chose' | 'no_room'; message: string }>
  rostered: { people: number; hours: number } | null; deliveries: number
  /** BEAT-THEM-2 — changes to press one at a time. `quiet` is for these hours only. */
  orders: OrderChange[]; shift: ShiftPlan | null; quiet: WetTrade | null
}
export interface RainAnswer { state: 'ok' | 'no_address' | 'no_forecast'; days: RainDay[]; trade: WetTrade | null }
const hhmm = (m: number) => clock(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`)
const words = (shop: string, name: string, time: string, when: string) => `Hi ${name}, it's ${shop}. Rain is forecast for your ${time} booking ${when}, and your table is outside. Would you like to keep it, or shall we look at another table or time?`

async function dayPlan(bid: string, date: string, today: string, shop: string, f: Forecast, now: Date): Promise<RainDay | null> {
  const wet = wetHours(f.hours[date] ?? []); if (!wet.length) return null
  const floor = await loadFloor(bid, date, now), minute = date === today && floor ? floor.minute : -1, ahead = wet.filter(h => (h.hour + 1) * 60 > minute); if (!ahead.length) return null
  const [shifts, due] = await Promise.all([
    allRows(supabaseAdmin.from('staff_shifts').select('staff_member_id, staff_name, start_time, end_time, break_minutes, status').eq('business_id', bid).eq('shift_date', date).order('id')),
    allRows(supabaseAdmin.from('pos_purchase_orders').select('id, status').eq('business_id', bid).eq('expected_date', date).order('id')),
  ])
  if (shifts.error) console.error('[rain] roster:', shifts.error.message)
  if (due.error) console.error('[rain] orders:', due.error.message)
  const p = floor ? planRain(floor.tables, floor.bookings, ahead, floor.buffer) : { moves: [], stay: [], outside: 0 }, name = new Map((floor?.tables ?? []).map(t => [t.id, t.name]))
  const on = ((shifts.data ?? []) as Array<{ staff_member_id: string | null; staff_name: string | null; start_time: string; end_time: string | null; break_minutes: number | null; status: string | null }>).filter(s => !['cancelled', 'open', 'declined'].includes(s.status ?? ''))
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)), hours = on.reduce((n, s) => { if (!s.end_time || !/^\d\d:\d\d/.test(s.start_time)) return n; const a = mins(s.start_time), z = mins(s.end_time); return n + ((z > a ? z : z + 1440) - a - (s.break_minutes ?? 0)) / 60 }, 0)
  const peak = ahead.reduce((a, b) => (b.mm > a.mm ? b : a))
  return {
    date, from: ahead[0].hour * 60, to: (ahead[ahead.length - 1].hour + 1) * 60, mm: Math.round(ahead.reduce((n, h) => n + h.mm, 0) * 10) / 10, chance: peak.chance, outside: p.outside, key: rainKey(p.moves), floor: p.moves.length ? floor : null,
    moves: p.moves.map(m => ({ ...m, from_name: name.get(m.from) ?? 'Table', to_name: name.get(m.to) ?? 'Table' })),
    stay: p.stay.map(({ booking: b, why }) => ({ id: b.id, name: b.name, party: b.party, time: hhmm(b.start), table: name.get(b.table_id) ?? 'Table', why, message: words(shop, b.name.split(' ')[0], hhmm(b.start), date === today ? 'today' : 'on ' + new Date(date + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', timeZone: 'UTC' })) })),
    rostered: shifts.error ? null : { people: new Set(on.map(s => s.staff_member_id ?? s.staff_name)).size, hours: Math.round(hours * 10) / 10 }, deliveries: due.error ? 0 : ((due.data ?? []) as Array<{ status: string | null }>).filter(o => !['received', 'cancelled'].includes(o.status ?? '')).length, orders: [], shift: null, quiet: null,
  }
}

/** Today and the two days after. A dry forecast gives no days at all. */
export async function rainPlan(bid: string, now = new Date()): Promise<RainAnswer> {
  const place = await placeOf(bid); if (!place.at) return { state: 'no_address', days: [], trade: null }
  const f = await readForecast(place.at.lat, place.at.lng, place.tz); if (!f) return { state: 'no_forecast', days: [], trade: null }
  const today = businessToday(place.tz, now), days: RainDay[] = []
  for (let i = 0; i < DAYS_ON; i++) { const d = await dayPlan(bid, addDaysYmd(today, i), today, place.name, f, now); if (d) days.push(d) }
  if (!days.length) return { state: 'ok', days, trade: null }
  const sold = await getRevenueByDay(bid, addDaysYmd(today, -DAYS_BACK), addDaysYmd(today, -1), place.tz).catch((e: Error) => { console.error('[rain] takings:', e.message); return null })
  if (sold?.length) for (const d of days) {
    d.quiet = wetTrade(hoursOnly(sold, d.from, d.to), f.rain)
    const say = (what: string) => (e: Error) => { console.error(`[rain] ${what}:`, e.message); return null }
    const [orders, shift] = await Promise.all([orderPlan(bid, d.date, sold.map(s => s.date), f.rain, place.tz).catch(say('order plan')), shiftPlan(bid, d.date, d.from, d.to, d.quiet.pct, place.tz, place.name).catch(say('roster plan'))])
    d.orders = orders ?? []; d.shift = shift
  }
  return { state: 'ok', days, trade: sold ? wetTrade(sold, f.rain) : null }
}

/** Brings them in, if the plan is still the one on the screen. */
export async function bringIn(bid: string, date: string, key: string, now = new Date()): Promise<{ ok: true; id: string; moved: number } | { ok: false; error: string }> {
  const d = (await rainPlan(bid, now)).days.find(x => x.date === date)
  if (!d || !d.moves.length || d.key !== key) return { ok: false, error: 'The bookings or the forecast changed just now, so nothing was moved. Look again.' }
  const r = await carryOut(bid, date, d.moves, { why: 'rain', label: '' }, now)
  return r.ok ? { ...r, moved: d.moves.length } : r
}

/** One change to an order or the roster, if it is still what was on the screen. */
export async function approveRain(bid: string, date: string, what: { line_id: string; to: number } | { shift_id: string; to: string }, by: { user_id: string | null; name: string }, now = new Date()): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const d = (await rainPlan(bid, now)).days.find(x => x.date === date), gone = { ok: false as const, error: 'The forecast or the plan changed just now, so nothing was done. Look again.' }; if (!d) return gone
  if ('line_id' in what) { const c = d.orders.find(o => o.line_id === what.line_id && o.to === what.to); return c ? changeOrder(bid, date, c) : gone }
  return d.shift && d.shift.shift_id === what.shift_id && d.shift.to === what.to ? changeShift(bid, date, d.shift, (await placeOf(bid)).tz, by) : gone
}
export const shopZone = async (bid: string) => (await placeOf(bid)).tz
