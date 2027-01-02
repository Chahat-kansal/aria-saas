/**
 * BEAT-THEM-2 — the times a guest is offered, counting tables Aria could free by moving others. Only when the owner chose "Make room by itself", and only where Aria seats
 * guests herself: a shop whose guests pick their own table or area never has its bookings moved for them. Server only.
 */
import { dayAvailability, toMin, type DayAvailability } from '@/lib/booking/availability'
import { loadFloor, look, type Floor } from './make-room'
import { planRoom, type Move } from './make-room-rules'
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
/** Just before a booking is taken: the moves it needs, if it needs any. Null = a table is free as it is, or none can be made free. */
export async function roomNeeded(bid: string, date: string, time: string, party: number, duration: number, now = new Date()): Promise<{ moves: Move[]; today: string } | null> {
  const r = await look(bid, date, { party, start: toMin(time)!, duration }, now, asAuto)
  return r.state === 'moves' ? { moves: r.plan.moves, today: r.floor.today } : null
}
export const partyWords = (n: number) => (n === 1 ? 'one guest' : `a party of ${n}`)
