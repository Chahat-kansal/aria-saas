/**
 * BEAT-THEM-1 — making room. A party is refused although small bookings are sitting at big tables. This finds the smallest set of table
 * changes that fits them: same day, same time, enough seats, and never a guest who chose their table or has already arrived. Pure, no AI.
 */
export interface RoomTable { id: string; name: string; seats: number; area: string | null; /** False: nobody new may be put here (occupied now, or not a table this party may have). */ target: boolean; /** False: no booking may be moved here. */ open: boolean }
export interface RoomBooking { id: string; name: string; party: number; start: number; duration: number; table_id: string; movable: boolean; /** They asked for this area, so they stay in it. */ area: string | null }
export interface RoomWant { party: number; start: number; duration: number; area?: string | null }
export interface Move { booking_id: string; name: string; party: number; start: number; from: string; to: string }
export interface RoomPlan { table_id: string; moves: Move[] }

/** More than this many guests moved for one party is a worse evening, not a better one. */
export const MOST_MOVES = 3
/** The same clash the database step uses: each booking keeps its table for its time and the buffer after it. */
export const clashes = (a: { start: number; duration: number }, b: { start: number; duration: number }, buffer: number) => a.start < b.start + b.duration + buffer && b.start < a.start + a.duration + buffer

/** The fewest moves that fit the party; among those, the least empty seats. null when no allowed set of moves does it. */
export function planRoom(want: RoomWant, tables: RoomTable[], bookings: RoomBooking[], buffer: number): RoomPlan | null {
  const bySize = [...tables].sort((a, b) => a.seats - b.seats || a.name.localeCompare(b.name, 'en', { numeric: true }) || a.id.localeCompare(b.id))
  const targets = bySize.filter(t => t.target && t.seats >= want.party && (!want.area || t.area === want.area))
  let looked = 0
  /** Empties `table` for the time, moving at most `left` bookings. Gives back the moves in the order they must be made. */
  const clear = (table: string, time: { start: number; duration: number }, at: Map<string, string>, held: Array<{ table: string; start: number; duration: number }>, moved: Set<string>, left: number): Move[] | null => {
    if (++looked > 20_000) return null
    const inWay = bookings.filter(b => at.get(b.id) === table && clashes(b, time, buffer))
    if (!inWay.length) return []
    if (inWay.length > left || inWay.some(b => !b.movable || moved.has(b.id))) return null
    const [b, ...rest] = [...inWay].sort((x, y) => y.party - x.party || x.id.localeCompare(y.id))
    for (const t of bySize) {
      if (t.id === table || !t.open || t.seats < b.party || (b.area && t.area !== b.area)) continue
      if (held.some(h => h.table === t.id && clashes(h, b, buffer))) continue
      const nowMoved = new Set(moved).add(b.id), room = clear(t.id, b, at, [...held, { table, ...time }], nowMoved, left - 1 - rest.length)
      if (!room) continue
      const after = new Map(at); for (const m of room) after.set(m.booking_id, m.to); after.set(b.id, t.id)
      const others = clear(table, time, after, [...held, { table: t.id, start: b.start, duration: b.duration }], new Set([...nowMoved, ...room.map(m => m.booking_id)]), left - 1 - room.length)
      if (others) return [...room, { booking_id: b.id, name: b.name, party: b.party, start: b.start, from: table, to: t.id }, ...others]
    }
    return null
  }
  const start = new Map(bookings.map(b => [b.id, b.table_id]))
  for (let most = 0; most <= MOST_MOVES; most++) for (const t of targets) {
    const moves = clear(t.id, want, start, [], new Set(), most)
    if (moves && moves.length <= most) return { table_id: t.id, moves }
  }
  return null
}

/** What was on the screen when they pressed. A plan that has changed since is shown again, not carried out. */
export const planKey = (p: RoomPlan) => [p.table_id, ...p.moves.map(m => `${m.booking_id}:${m.from}>${m.to}`)].join('|')

// ── what is kept ─────────────────────────────────────────────────────────────────────────────────
export interface Placed { id: string; date: string; area: string | null }
export interface MoveEntry { id: string; at: string; why: 'room' | 'rain'; label: string; date: string; moves: Array<Pick<Move, 'booking_id' | 'from' | 'to'>>; undone_at: string | null }
/** What the owner approved on a rainy day besides tables, so it can be put back. */
export interface RainChange { id: string; date: string; kind: 'order' | 'shift'; /** The order line, or the shift. */ ref: string; was: string; now: string; undone_at: string | null }
export interface MovesDoc { placed: Placed[]; log: MoveEntry[]; /** Make room by itself when a guest books. */ auto: boolean; rain: RainChange[] }
export function normaliseMoves(raw: unknown): MovesDoc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<MovesDoc>
  return { placed: Array.isArray(r.placed) ? r.placed.filter(p => p && typeof p.id === 'string' && typeof p.date === 'string') : [], log: Array.isArray(r.log) ? r.log.filter(e => e && typeof e.id === 'string' && Array.isArray(e.moves)) : [], auto: r.auto === true, rain: Array.isArray(r.rain) ? r.rain.filter(c => c && typeof c.id === 'string') : [] }
}
/** Days that are over need neither. */
export const tidyMoves = (d: MovesDoc, today: string): MovesDoc => ({ ...d, rain: d.rain.filter(c => c.date >= today).slice(-40), placed: d.placed.filter(p => p.date >= today), log: d.log.filter(e => e.date >= today).slice(-40) })
