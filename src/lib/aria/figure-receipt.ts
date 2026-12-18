/**
 * TRUST-1 — FACT-STAMPED NUMBERS. THE RECEIPT BEHIND A FIGURE.
 *
 * MS16 phase 4 made a figure clickable and S6 phase 2 made sure every clickable figure had a label.
 * A label says WHAT a number is ("Completed sales, this week to date."). It does not say where it
 * was read from, over which window, or when — and those three are what make a number checkable by
 * the owner rather than taken on trust. This module is that receipt: the table and filter, the
 * window in the venue's own clock, and the instant it was computed.
 *
 * ⚠️ A RECEIPT IS ONLY EVER BUILT BY THE CODE THAT RAN THE QUERY. The window strings below are
 * formatted from the exact instants the query used (`window_start` / `window_end` returned by
 * `getRevenueSnapshot` / `getRevenueForRange`, or the council's own `gte`/`lt` bounds). Nothing here
 * infers a window from a label — a receipt that described a window the query did not use would be
 * a more convincing lie than no receipt at all.
 *
 * Pure and dependency-free: the same functions run in the route, in the renderer and in a test.
 */

/** What kind of quantity a figure is. Matching uses it: a dollar figure never matches a head-count. */
export type FigureKind = 'money' | 'count' | 'percent'

export interface FigureReceipt {
  /** Table and filter, owner-readable: "pos_sales · status completed". */
  readonly source: string
  /** The window the query covered, in the venue's clock: "1–18 Dec 2026 AEDT". Absent = "as at". */
  readonly window?: string
  /** ISO instant the value was computed. Rendered on the client in the venue's clock. */
  readonly computedAt: string
  readonly kind: FigureKind
}

export const VENUE_TZ = 'Australia/Melbourne'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

interface WallDate { y: number; m: number; d: number; tz: string }

function wall(iso: string, tz: string): WallDate | null {
  const at = new Date(iso)
  if (!Number.isFinite(at.getTime())) return null
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', timeZoneName: 'short',
  }).formatToParts(at)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const y = Number(get('year')); const m = Number(get('month')); const d = Number(get('day'))
  if (!y || !m || !d) return null
  return { y, m, d, tz: get('timeZoneName') }
}

/**
 * The window a query covered, as the owner would say it.
 *
 * `endIso` is INCLUSIVE — pass the last instant the query admitted. A caller whose query used an
 * exclusive `lt(next)` bound passes `next - 1s`; that is the caller's job because only the caller
 * knows which bound its query used.
 *
 * `toNow` marks an open-ended window (`gte(start)` with no upper bound): "so far" is appended,
 * because "19 Dec 2026" alone would claim the whole day when only part of it has happened.
 *
 * Returns null — never a guess — when either instant does not parse.
 */
export function formatWindow(
  startIso: string,
  endIso: string,
  opts: { toNow?: boolean; tz?: string } = {},
): string | null {
  const tz = opts.tz ?? VENUE_TZ
  const a = wall(startIso, tz)
  const b = wall(endIso, tz)
  if (!a || !b) return null

  let span: string
  if (a.y === b.y && a.m === b.m && a.d === b.d) {
    span = `${a.d} ${MONTHS[a.m - 1]} ${a.y}`
  } else if (a.y === b.y && a.m === b.m) {
    span = `${a.d}–${b.d} ${MONTHS[a.m - 1]} ${a.y}`
  } else if (a.y === b.y) {
    span = `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${a.y}`
  } else {
    span = `${a.d} ${MONTHS[a.m - 1]} ${a.y} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`
  }
  // A window that crosses a daylight-saving change names both clocks rather than picking one.
  const zone = a.tz === b.tz ? a.tz : `${a.tz}→${b.tz}`
  return `${span}${opts.toNow ? ' so far' : ''} ${zone}`.trim()
}

/** One second before an exclusive upper bound — the last instant a `lt(bound)` query admitted. */
export function inclusiveEnd(exclusiveIso: string): string {
  const t = new Date(exclusiveIso).getTime()
  return Number.isFinite(t) ? new Date(t - 1000).toISOString() : exclusiveIso
}

/**
 * When a figure was computed, in the venue's clock: "9:41 am today" or "9:41 am, 18 Dec".
 * Unparseable input renders "time not recorded" — a missing timestamp is said, not invented.
 */
export function formatComputedAt(iso: string | undefined, now: Date = new Date(), tz: string = VENUE_TZ): string {
  if (!iso) return 'time not recorded'
  const at = new Date(iso)
  if (!Number.isFinite(at.getTime())) return 'time not recorded'
  const time = new Intl.DateTimeFormat('en-AU', {
    timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(at).replace(/\s?([ap])\.?m\.?$/i, (_m, p: string) => ` ${p.toLowerCase()}m`)
  const day = (d: Date) => new Intl.DateTimeFormat('en-AU', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric' }).format(d)
  if (day(at) === day(now)) return `${time} today`
  const w = wall(iso, tz)
  return w ? `${time}, ${w.d} ${MONTHS[w.m - 1]}` : time
}

/** Narrowing for receipts that arrive over the wire or out of stored JSONB. */
export function isReceipt(x: unknown): x is FigureReceipt {
  if (!x || typeof x !== 'object') return false
  const r = x as Record<string, unknown>
  return typeof r.source === 'string' && r.source.trim().length > 0
    && typeof r.computedAt === 'string'
    && (r.kind === 'money' || r.kind === 'count' || r.kind === 'percent')
    && (r.window === undefined || typeof r.window === 'string')
}
