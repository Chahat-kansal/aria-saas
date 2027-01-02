/** BEAT-THEM-2 — moving guests and booking as one database step. Server only. */
import type { Move } from './make-room-rules'

/** What confirm_booking_atomic is given, for the booking the room is made for. */
export type Booking = Record<string, string | number | null>
export type Moved = { state: 'done'; booking: Record<string, unknown> | null } | { state: 'changed' } | { state: 'no_function' }
/**
 * Moves, and the booking they are for, in one database step: all or none, with the tables locked. The database function is a draft that waits for the
 * founder (docs/aria/ddl-pack/36), and code never calls one that is not there. So today this always says so: a person's press goes the older way in
 * make-room.ts, and nothing moves by itself. The version that calls it is kept beside the draft.
 */
export async function moveInOne(_bid: string, _moves: Array<Pick<Move, 'booking_id' | 'from' | 'to'>>, _book: Booking | null = null): Promise<Moved> {
  return { state: 'no_function' }
}
