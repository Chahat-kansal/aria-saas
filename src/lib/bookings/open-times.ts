/**
 * BEAT-THEM-2 — the times a guest is offered, counting tables Aria could free by moving others. Only when the owner chose "Make room by itself", and only where Aria seats
 * guests herself: a shop whose guests pick their own table or area never has its bookings moved for them. Server only.
 */
import { dayAvailability, toMin, type DayAvailability } from '@/lib/booking/availability'
import { loadFloor, makeRoom, look, type Floor } from './make-room'
import { planRoom } from './make-room-rules'
import { loadMoves } from './table-moves'

/** Nobody is moved by itself this close to their time: their table may already be laid. */
export const LAID_MIN = 60
export const asAuto = (f: Floor, date: string): Floor => (date === f.today ? { ...f, bookings: f.bookings.map(b => ({ ...b, movable: b.movable && b.start > f.minute + LAID_MIN })) } : f)
export const makesRoomByItself = async (bid: string): Promise<boolean> => (await loadMoves(bid)).auto
type Ask = Parameters<typeof dayAvailability>[0]
export async function openTimes(o: Ask): Promise<DayAvailability> {
  const day = await dayAvailability(o)
  if (!day.ok || !day.open || !day.hasTables || day.mode !== 'auto' || o.ignoreBookingId || day.times.every(t => t.available)) return day
  try {
    if (!(await makesRoomByItself(o.businessId))) return day
    const raw = await loadFloor(o.businessId, o.date, o.at); if (!raw) return day
    const f = asAuto(raw, o.date)
    return { ...day, times: day.times.map(t => (t.available || !planRoom({ party: o.partySize, start: toMin(t.time)!, duration: day.duration }, f.tables, f.bookings, f.buffer) ? t : { ...t, available: true })) }
  } catch (e) { console.error('[open-times] only the free tables are offered:', (e as Error).message); return day }
}
/** Just before a booking is taken: frees a table if that is what it needs. The id undoes it if the booking then fails. */
export async function roomFor(bid: string, date: string, time: string, party: number, duration: number, now = new Date()): Promise<{ ok: true; move_id: string | null } | { ok: false }> {
  const want = { party, start: toMin(time)!, duration }, r = await look(bid, date, want, now, asAuto)
  if (r.state === 'free') return { ok: true, move_id: null }
  if (r.state !== 'moves') return { ok: false }
  const m = await makeRoom(bid, date, want, r.plan.key, partyWords(party), now, asAuto)
  return m.ok ? { ok: true, move_id: m.id } : { ok: false }
}
export const partyWords = (n: number) => (n === 1 ? 'one guest' : `a party of ${n}`)
