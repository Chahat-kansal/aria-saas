/** BEAT-THEM-2 — moving guests and booking as one database step. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import type { Move } from './make-room-rules'

/** What confirm_booking_atomic is given, for the booking the room is made for. */
export type Booking = Record<string, string | number | null>
export type Moved = { state: 'done'; booking: Record<string, unknown> | null } | { state: 'changed' } | { state: 'no_function' }
/**
 * Moves, and the booking they are for, in one database step: all or none, with the tables locked. 'no_function' = this database does not have
 * it (a restored copy, say): a person's press then goes the older way in make-room.ts, and nothing moves by itself.
 */
export async function moveInOne(bid: string, moves: Array<Pick<Move, 'booking_id' | 'from' | 'to'>>, book: Booking | null = null): Promise<Moved> {
  const { data, error } = await supabaseAdmin.rpc('move_bookings_atomic', { p_business_id: bid, p_moves: moves.map(({ booking_id, from, to }) => ({ booking_id, from, to })), p_book: book })
  if (!error) return { state: 'done', booking: book ? data as Record<string, unknown> : null }
  if (error.code === 'PGRST202' || error.code === '42883') return { state: 'no_function' }
  if (error.code === 'P0001' || error.code === '40P01') return { state: 'changed' }
  throw new Error('bookings not moved: ' + error.message)
}
