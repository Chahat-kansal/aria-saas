/**
 * BEAT-THEM-1 — making room, against the real bookings. Nothing moves until a person presses. Each change is made only if the booking is still where it was on
 * the screen; if one cannot be made, or somebody booked in between, every change already made is put back. Guests are told nothing: their time is the same. Server only.
 */
import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { toMin } from '@/lib/booking/availability'
import { addDaysYmd, businessToday, toAESTWallClock } from '@/lib/date-au'
import { holdEnded } from './deposit-store'
import { clashes, planKey, planRoom, tidyMoves, type Move, type MoveEntry, type RoomBooking, type RoomPlan, type RoomTable, type RoomWant } from './make-room-rules'
import { changeMoves, loadMoves } from './table-moves'
import { isOutdoors } from '@/lib/booking/outside'

export interface FloorTable extends RoomTable { x: number; y: number; w: number; h: number; round: boolean; outdoors: boolean }
export interface FloorBooking extends RoomBooking { /** They, or staff, chose this table. */ chose: boolean }
export interface Floor { today: string; minute: number; tz: string; buffer: number; tables: FloorTable[]; bookings: FloorBooking[] }
type Row = { id: string; customer_name: string | null; party_size: number | null; booking_time: string | null; duration_minutes: number | null; table_id: string | null; status: string | null; source: string | null; deposit_amount: number | null; deposit_paid: boolean | null; created_at: string | null }
type TableRow = { id: string; name: string | null; display_name: string | null; seats: number | null; status: string | null; element_type: string | null; seating_area: string | null; section: string | null; zone: string | null; is_guest_selectable: boolean | null; shape: string | null; pos_x: number | null; pos_y: number | null; width: number | null; height: number | null }

/** One day's tables and who is booked at them. null = this shop has no tables in Aria. */
export async function loadFloor(bid: string, date: string, now = new Date()): Promise<Floor | null> {
  const dow = new Date(date + 'T12:00:00Z').getUTCDay()
  const [biz, tables, rows, hours, doc] = await Promise.all([
    supabaseAdmin.from('businesses').select('timezone, booking_table_mode').eq('id', bid).maybeSingle(),
    supabaseAdmin.from('pos_tables').select('id, name, display_name, seats, status, element_type, seating_area, section, zone, is_guest_selectable, shape, pos_x, pos_y, width, height').eq('business_id', bid).is('archived_at', null),
    allRows(supabaseAdmin.from('bookings').select('id, customer_name, party_size, booking_time, duration_minutes, table_id, status, source, deposit_amount, deposit_paid, created_at').eq('business_id', bid).gte('booking_date', date).lt('booking_date', addDaysYmd(date, 1)).neq('status', 'cancelled').order('id')),
    supabaseAdmin.from('booking_availability').select('buffer_minutes').eq('business_id', bid).eq('day_of_week', dow).maybeSingle(),
    loadMoves(bid),
  ])
  const err = biz.error ?? tables.error ?? rows.error ?? hours.error
  if (err) throw new Error('floor read failed: ' + err.message)
  const b = biz.data as { timezone: string | null; booking_table_mode: string | null } | null, tz = b?.timezone || 'Australia/Melbourne', today = businessToday(tz, now), wall = toAESTWallClock(now.toISOString(), tz), minute = wall.getUTCHours() * 60 + wall.getUTCMinutes()
  const real = ((tables.data ?? []) as TableRow[]).filter(t => (t.element_type ?? 'table') === 'table')
  if (!real.length) return null
  const placed = new Map(doc.placed.map(p => [p.id, p])), pickOnly = b?.booking_table_mode === 'table'
  return {
    today, minute, tz, buffer: (hours.data as { buffer_minutes: number | null } | null)?.buffer_minutes ?? 15,
    tables: real.map(t => {
      const free = date !== today || (t.status ?? 'available') === 'available'
      return { id: t.id, name: t.display_name ?? t.name ?? 'Table', seats: t.seats ?? 0, area: t.seating_area, target: free && (!pickOnly || !!t.is_guest_selectable), open: free, x: t.pos_x ?? 0, y: t.pos_y ?? 0, w: t.width ?? 72, h: t.height ?? 72, round: t.shape === 'round', outdoors: isOutdoors(t) }
    }),
    bookings: ((rows.data ?? []) as Row[]).filter(r => r.table_id && r.booking_time && !holdEnded(r, now.getTime())).map(r => {
      const start = toMin(r.booking_time)!, mine = placed.get(r.id)
      return { id: r.id, name: r.customer_name ?? 'Guest', party: r.party_size ?? 1, start, duration: r.duration_minutes ?? 60, table_id: r.table_id!, area: mine?.area ?? null, chose: !mine, movable: !!mine && r.status === 'confirmed' && (date > today || (date === today && start > minute)) }
    }),
  }
}

export interface ShownMove extends Move { from_name: string; to_name: string }
export interface RoomAnswer { key: string; table: { id: string; name: string; seats: number }; moves: ShownMove[] }
export const shown = (f: Floor, p: RoomPlan): RoomAnswer => {
  const t = new Map(f.tables.map(x => [x.id, x])), name = (id: string) => t.get(id)?.name ?? 'Table', at = t.get(p.table_id)!
  return { key: planKey(p), table: { id: at.id, name: at.name, seats: at.seats }, moves: p.moves.map(m => ({ ...m, from_name: name(m.from), to_name: name(m.to) })) }
}
export type Looked = { state: 'free' | 'none' | 'no_tables' | 'past' } | { state: 'moves'; plan: RoomAnswer; floor: Floor }
/** Is there room as it stands, could there be, or neither? */
export async function look(bid: string, date: string, want: RoomWant, now = new Date(), view: (f: Floor, date: string) => Floor = f => f): Promise<Looked> {
  const raw = await loadFloor(bid, date, now); if (!raw) return { state: 'no_tables' }
  const f = view(raw, date)
  if (date < f.today || (date === f.today && want.start < f.minute - 5)) return { state: 'past' }
  const p = planRoom(want, f.tables, f.bookings, f.buffer)
  return !p ? { state: 'none' } : !p.moves.length ? { state: 'free' } : { state: 'moves', plan: shown(f, p), floor: f }
}

type Step = Pick<Move, 'booking_id' | 'from' | 'to'>
/** What confirm_booking_atomic is given, for the booking the room is made for. */
export type Booking = Record<string, string | number | null>
export type Moved = { state: 'done'; booking: Record<string, unknown> | null } | { state: 'changed' } | { state: 'no_function' }
/**
 * Moves, and the booking they are for, in one database step: all or none, with the tables locked. 'no_function' = the founder has not added it yet
 * (docs/aria/ddl-pack/36): a person's press then goes the older way below, and nothing moves by itself.
 */
export async function moveInOne(bid: string, moves: Step[], book: Booking | null = null): Promise<Moved> {
  const { data, error } = await supabaseAdmin.rpc('move_bookings_atomic' as never, { p_business_id: bid, p_moves: moves.map(({ booking_id, from, to }) => ({ booking_id, from, to })), p_book: book } as never)
  if (!error) return { state: 'done', booking: book ? data as unknown as Record<string, unknown> : null }
  if (error.code === 'PGRST202' || error.code === '42883') return { state: 'no_function' }
  if (error.code === 'P0001' || error.code === '40P01') return { state: 'changed' }
  throw new Error('bookings not moved: ' + error.message)
}
export const canMoveInOne = async (bid: string): Promise<boolean> => (await moveInOne(bid, [])).state === 'done'
const note = async (bid: string, date: string, today: string, steps: Step[], entry: Pick<MoveEntry, 'why' | 'label'>, now: Date): Promise<string> => {
  const e: MoveEntry = { id: randomUUID(), at: now.toISOString(), ...entry, date, moves: steps.map(({ booking_id, from, to }) => ({ booking_id, from, to })), undone_at: null }
  await changeMoves(bid, d => { const t = tidyMoves(d, today); return { doc: { ...t, log: [...t.log, e] } } }); return e.id
}
/** Makes the room and takes the booking together. Only where the database can do both at once. */
export async function moveAndBook(bid: string, date: string, today: string, moves: Step[], book: Booking, label: string, now = new Date()): Promise<Moved> {
  const r = await moveInOne(bid, moves, book)
  // The booking is real from here: a note that is not written only means the move cannot be put back with one press.
  if (r.state === 'done') await note(bid, date, today, moves, { why: 'room', label }, now).catch((e: Error) => console.error('[make-room] move not noted:', e.message))
  return r
}
async function shift(bid: string, s: Step): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from('bookings').update({ table_id: s.to, updated_at: new Date().toISOString() }).eq('id', s.booking_id).eq('business_id', bid).eq('table_id', s.from).neq('status', 'cancelled').select('id').maybeSingle()
  if (error) throw new Error('table not changed: ' + error.message)
  return !!data
}
async function putBack(bid: string, done: Step[]): Promise<void> {
  for (const s of [...done].reverse()) if (!(await shift(bid, { ...s, from: s.to, to: s.from }).catch((e: Error) => { console.error('[make-room]', e.message); return false }))) console.error('[make-room] could not be put back:', s.booking_id)
}
/** Two bookings at one table at one time, among these. */
const doubled = (f: Floor, ids: string[]) => f.bookings.some(a => ids.includes(a.id) && f.bookings.some(b => b.id !== a.id && b.table_id === a.table_id && clashes(a, b, f.buffer)))

/** All of them or none. */
export async function carryOut(bid: string, date: string, steps: Step[], entry: Pick<MoveEntry, 'why' | 'label'>, now = new Date()): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const CHANGED = 'The bookings changed just now, so nothing was moved. Look again.', done: Step[] = []
  try {
    const one = await moveInOne(bid, steps)
    if (one.state === 'changed') return { ok: false, error: CHANGED }
    if (one.state === 'done') return { ok: true, id: await note(bid, date, businessToday('Pacific/Honolulu', now), steps, entry, now) }
    for (const s of steps) { if (!(await shift(bid, s))) { await putBack(bid, done); return { ok: false, error: CHANGED } } done.push(s) }
    const after = await loadFloor(bid, date, now)
    if (!after || doubled(after, steps.map(s => s.booking_id))) { await putBack(bid, done); return { ok: false, error: CHANGED } }
    return { ok: true, id: await note(bid, date, after.today, steps, entry, now) }
  } catch (e) { console.error('[make-room] stopped:', (e as Error).message); await putBack(bid, done); return { ok: false, error: 'The tables could not be changed just now. Nothing was moved.' } }
}

/** Moves them, if the plan is still the one they saw. */
export async function makeRoom(bid: string, date: string, want: RoomWant, key: string, label: string, now = new Date(), view?: (f: Floor, date: string) => Floor): Promise<{ ok: true; id: string; plan: RoomAnswer } | { ok: false; error: string }> {
  const r = await look(bid, date, want, now, view)
  if (r.state !== 'moves' || r.plan.key !== key) return { ok: false, error: r.state === 'free' ? 'A table is free now, so nobody needs to move.' : 'The bookings changed just now, so nothing was moved. Look again.' }
  const d = await carryOut(bid, date, r.plan.moves, { why: 'room', label }, now)
  return d.ok ? { ...d, plan: r.plan } : d
}

/** Everybody back where they were. Refused when somebody else now has one of those tables. */
export async function undoMoves(bid: string, id: string, now = new Date()): Promise<{ ok: true } | { ok: false; error: string }> {
  const e = (await loadMoves(bid)).log.find(x => x.id === id); if (!e || e.undone_at) return { ok: false, error: 'This was already put back.' }
  const f = await loadFloor(bid, e.date, now); if (!f) return { ok: false, error: 'The tables could not be found.' }
  const ids = e.moves.map(m => m.booking_id), here = new Map(f.bookings.map(b => [b.id, b])), still = e.moves.filter(m => here.get(m.booking_id)?.table_id === m.to)
  if (!still.length) return { ok: false, error: 'Those bookings have been changed or cancelled since, so there is nothing to put back.' }
  const back = new Map(still.map(m => [m.booking_id, m.from])), then = f.bookings.map(b => ({ ...b, table_id: back.get(b.id) ?? b.table_id }))
  const taken = then.find(b => !ids.includes(b.id) && then.some(a => ids.includes(a.id) && a.table_id === b.table_id && clashes(a, b, f.buffer)))
  if (taken) return { ok: false, error: `${taken.name} now has one of those tables. Move or cancel that booking first.` }
  const done: Step[] = [], one = await moveInOne(bid, [...still].reverse().map(m => ({ booking_id: m.booking_id, from: m.to, to: m.from })))
  if (one.state === 'changed') return { ok: false, error: 'The bookings changed just now, so nothing was put back.' }
  if (one.state === 'no_function') for (const m of [...still].reverse()) { const s = { booking_id: m.booking_id, from: m.to, to: m.from }; if (!(await shift(bid, s))) { await putBack(bid, done); return { ok: false, error: 'The bookings changed just now, so nothing was put back.' } } done.push(s) }
  await changeMoves(bid, d => ({ doc: { ...d, log: d.log.map(x => (x.id === id ? { ...x, undone_at: now.toISOString() } : x)) } }))
  return { ok: true }
}

/** What was moved and can still be put back, newest first. */
export const recentMoves = async (bid: string): Promise<MoveEntry[]> => (await loadMoves(bid)).log.filter(e => !e.undone_at).reverse().slice(0, 5)

/** A booking staff take after making room: the same database step every booking uses. If the table went to somebody else meanwhile, everybody is put back. */
export async function bookAfter(bid: string, moveId: string, b: { date: string; time: string; party: number; name: string; phone: string | null }, now = new Date()): Promise<{ ok: true; booking_id: string } | { ok: false; error: string }> {
  const { data, error } = await supabaseAdmin.rpc('confirm_booking_atomic', { p_business_id: bid, p_service_id: null, p_customer_name: b.name, p_customer_email: null, p_customer_phone: b.phone, p_booking_date: b.date, p_booking_time: b.time, p_duration_minutes: STAFF_MINUTES, p_party_size: b.party, p_notes: null, p_source: 'manual', p_table_id: null, p_seating_area: null } as never)
  const made = data as { id?: string } | null
  if (!error && made?.id) return { ok: true, booking_id: made.id }
  if (error) console.error('[make-room] booking not taken:', error.message)
  const back = await undoMoves(bid, moveId, now)
  return { ok: false, error: back.ok ? 'The table was taken just now, so everybody is back where they were.' : 'The booking could not be taken. The moved guests are at their new tables; press Undo to put them back.' }
}
/** How long a booking without a service lasts, as on the booking page. */
export const STAFF_MINUTES = 60
