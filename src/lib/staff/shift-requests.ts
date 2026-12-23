/**
 * TEAM-1 — swaps, offers and claims on open shifts.
 *
 * Stored in `shift_swaps`, which was in the database with no code reading or writing it. It has who, whom, the day and a
 * status (pending, approved, declined); which shift, which kind and the colleague's own yes go in `notes` as JSON.
 * The old route wrote swaps into staff_leave as leave_type 'swap', which that table's CHECK refuses, so none was ever saved.
 *
 * NOTHING MOVES ON THE ROSTER UNTIL THE OWNER APPROVES. A colleague's yes only makes it ready to approve.
 * Pure and client-safe.
 */
export type RequestKind = 'claim' | 'offer' | 'swap'
export interface ShiftRef { break_minutes?: number; shift_id: string; week_start: string; start: string; end: string; role: string | null }
export interface RequestDetail {
  v: 1
  kind: RequestKind
  /** claim: the open shift. offer and swap: the shift being given away. */
  shift: ShiftRef
  /** swap: the colleague's shift wanted in return. */
  theirs?: ShiftRef
  /** The colleague's answer. A claim needs none. */
  peer: 'waiting' | 'yes' | 'no' | 'none'
  message: string | null
  closed?: 'withdrawn' | 'approved' | 'declined' | 'peer_no' | 'filled'
  closed_at?: string
}
export interface RequestRow { id: string; requester_id: string | null; target_id: string | null; shift_date: string; status: string; notes: string | null; created_at: string }
export interface ShiftRequest extends Omit<RequestRow, 'notes'> { detail: RequestDetail }

export function parseRequest(row: RequestRow): ShiftRequest | null {
  try {
    const d = JSON.parse(row.notes ?? '') as RequestDetail
    if (d?.v !== 1 || !['claim', 'offer', 'swap'].includes(d.kind) || !d.shift?.shift_id || !d.shift.start) return null
    const { notes: _notes, ...rest } = row
    return { ...rest, detail: d }
  } catch { return null }
}

/** Waiting on the owner, waiting on a colleague, or finished. */
export function stageOf(r: ShiftRequest): 'owner' | 'colleague' | 'done' {
  if (r.status !== 'pending') return 'done'
  return r.detail.peer === 'waiting' ? 'colleague' : 'owner'
}

const clock = (s: ShiftRef) => `${new Date(s.start.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })} ${s.start.slice(11, 16)}–${s.end.slice(11, 16)}`
export const shiftWords = clock

export function requestWords(r: ShiftRequest, name: (id: string | null) => string): string {
  const { kind, shift, theirs } = r.detail
  if (kind === 'claim') return `${name(r.requester_id)} wants the open shift ${clock(shift)}`
  if (kind === 'swap') return `${name(r.requester_id)} (${clock(shift)}) and ${name(r.target_id)} (${clock(theirs!)}) want to swap`
  return r.target_id ? `${name(r.target_id)} will take ${name(r.requester_id)}'s shift ${clock(shift)}` : `${name(r.requester_id)} is offering ${clock(shift)}`
}
