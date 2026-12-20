import { venueToday, calendarYmd, localDateOfYmd } from '@/lib/staff/schedule-week';

function endOfDay(d: Date) { const n = new Date(d); n.setHours(23,59,59,999); return n; }

// FIX-ROUND-6 P2 — "today" is the VENUE's calendar date (businesses.timezone; Melbourne fallback),
// held as a device-local midnight Date so the grid maths below is unchanged. Consumers must read a
// range's days with rangeYmd() (local fields), never `.toISOString().split('T')[0]` — that is the
// UTC date of local midnight, i.e. the previous day on an AU device ("Today" sent yesterday→today).
export function today(tz?: string | null) { return localDateOfYmd(venueToday(tz)); }

/** A picked day as YYYY-MM-DD — the calendar date the range means. */
export function rangeYmd(d: Date): string { return calendarYmd(d); }

// Monday-first weeks: (getDay()+6)%7 days back. The old `getDate()-getDay()+1` jumped to NEXT
// Monday on a Sunday, and 'Last Week' on a Sunday returned this week.
export function presetRange(p: string, tz?: string | null): { from: Date; to: Date } {
  const t = today(tz);
  const back = (t.getDay() + 6) % 7;
  switch (p) {
    case 'Today': return { from: t, to: endOfDay(t) };
    case 'Yesterday': { const y = new Date(t); y.setDate(y.getDate()-1); return { from: y, to: endOfDay(y) }; }
    case 'This Week': { const s = new Date(t); s.setDate(s.getDate()-back); return { from: s, to: endOfDay(t) }; }
    case 'Last Week': { const s = new Date(t); s.setDate(s.getDate()-back-7); const e = new Date(s); e.setDate(s.getDate()+6); return { from: s, to: endOfDay(e) }; }
    case 'This Month': { const s = new Date(t.getFullYear(), t.getMonth(), 1); return { from: s, to: endOfDay(t) }; }
    case 'Last Month': { const s = new Date(t.getFullYear(), t.getMonth()-1, 1); const e = new Date(t.getFullYear(), t.getMonth(), 0); return { from: s, to: endOfDay(e) }; }
    case 'This Year': { const s = new Date(t.getFullYear(), 0, 1); return { from: s, to: endOfDay(t) }; }
    default: return { from: t, to: endOfDay(t) };
  }
}
