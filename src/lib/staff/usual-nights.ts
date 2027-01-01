/**
 * TEAM-7 — who works nights, read from their own recent weeks. A shop's opening hours say when customers are there, not when the shelves are
 * filled: built from opening hours alone, a night-fill team was given day shifts. Pure.
 */
import { daySpan, type HoursRow } from '@/lib/trading-hours'
import type { NightShift } from './scheduler'

interface Past { staff_member_id: string; start_time: string; end_time: string; break_minutes?: number | null }
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
/** Fewer shifts than this and it is not yet a habit. */
export const NIGHTS_SEEN = 3

/** Two shifts in three mostly while the shop is shut = works nights. One usual shift for each weekday done in at least half of their weeks. */
export function usualNights(recent: Past[], hours: HoursRow[]): Record<string, NightShift[]> {
  const by = new Map<string, Array<NightShift & { week: number; shut: boolean }>>()
  for (const s of recent) {
    const at = Date.parse(s.start_time.slice(0, 10) + 'T12:00:00Z'), dow = new Date(at).getUTCDay(), start = mins(s.start_time.slice(11, 16)), end = start + (Date.parse(s.end_time.slice(0, 16) + 'Z') - Date.parse(s.start_time.slice(0, 16) + 'Z')) / 60_000
    const h = hours.find(x => Number(x.day_of_week) === dow), span = daySpan(h), eve = daySpan(hours.find(x => Number(x.day_of_week) === (dow + 6) % 7))
    if (!(end > start) || (!h?.is_closed && !span)) continue   // opening hours not known: nothing can be said about that day
    // Open to customers during the shift: today's hours, and last night's while they run past midnight.
    const inside = (span ? Math.max(0, Math.min(end, span.close) - Math.max(start, span.open)) : 0) + (eve ? Math.max(0, Math.min(end, eve.close - 1440) - start) : 0)
    by.set(s.staff_member_id, [...(by.get(s.staff_member_id) ?? []), { dow, start, end, break_minutes: Number(s.break_minutes) || 0, week: Math.floor((at / 86_400_000 - 4) / 7), shut: inside * 2 <= end - start }])
  }
  const out: Record<string, NightShift[]> = {}
  for (const [id, all] of by) {
    const shut = all.filter(x => x.shut), weeks = new Set(all.map(x => x.week)).size
    if (shut.length < NIGHTS_SEEN || shut.length * 3 < all.length * 2) continue
    const most = (l: typeof shut) => { const n = new Map<string, typeof shut>(); for (const x of l) { const k = [x.start, x.end, x.break_minutes].join(); n.set(k, [...(n.get(k) ?? []), x]) } return [...n.values()].sort((a, b) => b.length - a.length || a[0].start - b[0].start)[0][0] }
    const usual = [1, 2, 3, 4, 5, 6, 0].flatMap(dow => { const l = shut.filter(x => x.dow === dow); return l.length && new Set(l.map(x => x.week)).size * 2 >= weeks ? [{ ...most(l), dow }] : [] })
    const { start, end, break_minutes } = most(shut)
    out[id] = usual.length ? usual.map(({ dow, start, end, break_minutes }) => ({ dow, start, end, break_minutes })) : [{ dow: -1, start, end, break_minutes }]
  }
  return out
}
