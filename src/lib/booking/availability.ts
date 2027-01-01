/**
 * EXTERNAL-1 — which times can really be booked. Moved out of /api/bookings/availability so the page that
 * SHOWS the times and the routes that TAKE a booking or move one use the same answer. Before this:
 *  · today listed hours that had already passed;
 *  · a day the owner marked closed in trading hours was still bookable;
 *  · moving a booking checked nothing: any date and time was accepted, onto a table that was taken.
 */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { holdEnded } from '@/lib/bookings/deposit-store'
import { daySpan } from '@/lib/trading-hours'
import { businessToday, toAESTWallClock } from '@/lib/date-au'

export function toMin(t: string | null): number | null {
  if (!t) return null
  const parts = t.split(':').map(Number)
  return parts[0] * 60 + (parts[1] ?? 0)
}

export function toHHMM(mins: number): string {
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
}

function nextDay(date: string): string {
  const d = new Date(date + 'T12:00:00')
  d.setDate(d.getDate() + 1)
  return d.toISOString().slice(0, 10)
}

export interface PosTableRow {
  id: string
  name: string | null
  display_name: string | null
  seats: number | null
  shape: string | null
  pos_x: number | null
  pos_y: number | null
  width: number | null
  height: number | null
  rotation: number | null
  seating_area: string | null
  is_guest_selectable: boolean | null
  element_type: string | null
}

type Booked = { start: number; dur: number; table_id: string | null }

export type DayAvailability =
  | { ok: false; error: string; status: number }
  | {
    ok: true
    open: boolean
    times: { time: string; available: boolean }[]
    mode: string
    hasTables: boolean
    eligibleTables: PosTableRow[]
    decorative: PosTableRow[]
    tableFreeAt: (tableId: string, minute: number) => boolean
    duration: number
  }

export async function dayAvailability(o: {
  businessId: string; date: string; serviceId?: string | null; partySize: number
  /** A booking being moved must not block its own new time. */
  ignoreBookingId?: string | null
  at?: Date
}): Promise<DayAvailability> {
  const { businessId, date, partySize } = o
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(date + 'T12:00:00Z').getTime())) return { ok: false, error: 'That date is not valid.', status: 400 }
  const dow = new Date(date + 'T12:00:00Z').getUTCDay()
  const [availRes, svcRes, existRes, bizRes, tablesRes, hoursRes] = await Promise.all([
    supabaseAdmin.from('booking_availability').select('start_time,end_time,buffer_minutes,is_available')
      .eq('business_id', businessId).eq('day_of_week', dow).maybeSingle(),
    o.serviceId
      ? supabaseAdmin.from('booking_services').select('duration_minutes').eq('id', o.serviceId).eq('business_id', businessId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    allRows(supabaseAdmin.from('bookings').select('id,booking_time,duration_minutes,table_id,status,source,deposit_amount,deposit_paid,created_at')
      .eq('business_id', businessId).gte('booking_date', date).lt('booking_date', nextDay(date)).neq('status', 'cancelled').order('id')),
    supabaseAdmin.from('businesses').select('booking_table_mode,timezone').eq('id', businessId).maybeSingle(),
    supabaseAdmin.from('pos_tables')
      .select('id,name,display_name,seats,shape,pos_x,pos_y,width,height,rotation,seating_area,is_guest_selectable,element_type')
      .eq('business_id', businessId).is('archived_at', null),
    supabaseAdmin.from('business_hours').select('is_closed, open_time, close_time').eq('business_id', businessId).eq('day_of_week', dow).maybeSingle(),
  ])
  // A failed read of the existing bookings would show every time as free. Say so instead.
  const err = availRes.error ?? existRes.error ?? bizRes.error ?? tablesRes.error ?? svcRes.error ?? hoursRes.error
  if (err) { console.error('[booking availability]', err.message); return { ok: false, error: 'We could not check the times just now. Please try again.', status: 500 } }

  const mode = (bizRes.data as { booking_table_mode?: string } | null)?.booking_table_mode ?? 'auto'
  const tz = (bizRes.data as { timezone?: string | null } | null)?.timezone ?? null
  const all = (tablesRes.data ?? []) as PosTableRow[]
  const bookable = all.filter(t => (t.element_type ?? 'table') === 'table')
  const decorative = all.filter(t => (t.element_type ?? 'table') !== 'table')
  // FLOOR-1: in 'table' mode only tables a guest may pick count, so a slot the confirm step cannot fulfil never shows.
  const eligibleTables = bookable.filter(t => (t.seats ?? 0) >= partySize && (mode !== 'table' || t.is_guest_selectable))
  const hasTables = bookable.length > 0
  const avail = availRes.data
  const duration = (svcRes.data as { duration_minutes: number } | null)?.duration_minutes ?? 60
  const buffer = (avail?.buffer_minutes as number | null) ?? 15

  const booked: Booked[] = ((existRes.data ?? []) as Array<{ id: string; booking_time: string | null; duration_minutes: number | null; table_id: string | null } & Parameters<typeof holdEnded>[0]>)
    .filter(b => b.id !== o.ignoreBookingId && !holdEnded(b, (o.at ?? new Date()).getTime())) // MS-BOOK: a deposit nobody paid holds no table
    .map(b => ({ start: toMin(b.booking_time), dur: b.duration_minutes ?? 60, table_id: b.table_id }))
    .filter((b): b is Booked => b.start !== null)
  const clash = (b: Booked, t: number) => !(t + duration <= b.start || t >= b.start + b.dur + buffer)
  const tableFreeAt = (tableId: string, t: number) => !booked.some(b => b.table_id === tableId && clash(b, t))
  // No floor plan at all: one booking at a time for the whole venue, exactly as before FLOOR-1.
  const free = (t: number) => hasTables ? eligibleTables.some(tb => tableFreeAt(tb.id, t)) : !booked.some(b => clash(b, t))

  const today = businessToday(tz, o.at)
  const wall = toAESTWallClock((o.at ?? new Date()).toISOString(), tz)
  const now = wall.getUTCHours() * 60 + wall.getUTCMinutes()
  const open = !!avail?.is_available && !(hoursRes.data as { is_closed?: boolean | null } | null)?.is_closed && date >= today
  const times: { time: string; available: boolean }[] = []
  if (open) {
    let start = toMin(avail!.start_time as string) ?? 540, end = toMin(avail!.end_time as string) ?? 1020
    // The booking hours are their own setting, and they offered 7:00 am at a shop that opens at 9:00. Opening hours win when they are set.
    const hours = hoursRes.data as { open_time?: string | null; close_time?: string | null } | null
    const opens = toMin(hours?.open_time ?? null), span = daySpan({ open_time: hours?.open_time ?? null, close_time: hours?.close_time ?? null, is_closed: false })
    const closes = span ? span.close : toMin(hours?.close_time ?? null), late = !!span && span.close > 1440
    // A place that closes after midnight: booking hours that end after midnight, or at the last minute of the day, run on until it closes.
    if (late && (end <= start || end >= 1439)) end = end <= start ? end + 1440 : span!.close
    if (opens !== null && opens > start) start = opens
    if (closes !== null && closes > (opens ?? 0) && closes < end) end = closes
    // A booking belongs to the date it starts on, so the last start is before midnight.
    for (let t = start; t + duration <= end && t < 1440; t += 30) {
      if (date === today && t <= now) continue
      times.push({ time: toHHMM(t), available: free(t) })
    }
  }
  return { ok: true, open, times, mode, hasTables, eligibleTables, decorative, tableFreeAt, duration }
}

/** The table a moved booking sits at: its own if still free then, else the smallest free one that fits. */
export function tableFor(day: Extract<DayAvailability, { ok: true }>, time: string, current: string | null): string | null {
  const t = toMin(time)
  if (t === null || !day.hasTables) return null
  const free = day.eligibleTables.filter(tb => day.tableFreeAt(tb.id, t))
  return (free.find(tb => tb.id === current) ?? [...free].sort((a, b) => (a.seats ?? 0) - (b.seats ?? 0))[0])?.id ?? null
}
