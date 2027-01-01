// FIX-ROUND-5 P1 — trading hours editor: the pure half.
//
// STORAGE (read live 20 Dec 2026, project nxfzippunqvqsvkmwtjv, read-only):
//   business_hours(id uuid pk, business_id uuid fk→businesses ON DELETE CASCADE, day_of_week int
//   CHECK 0..6 (0 = Sunday), open_time time, close_time time, is_closed bool default false,
//   created_at) · UNIQUE (business_id, day_of_week).
// This is the SAME table and the SAME row shape onboarding provision seeds
// (api/onboarding/provision: one row per weekday, 'HH:MM' strings, is_closed false). A closed day is
// written the way the live data already writes one (Sip's Sunday): is_closed true, both times null.
//
// WHAT EVERY READER PARSES (sibling sweep, 12 readers): `^(\d{1,2}):(\d{2})` or `split(':')` of
// open_time / close_time, and `is_closed` as a boolean. MS-MONEY (1 Jan 2027) — a close at or before the
// open is the next morning. Every reader takes that from daySpan / lastNight / spanAt below; never compare
// the two times yourself.
// A missing row means UNKNOWN to till-fraud-watch and export-watch (never "closed") — so the editor
// always writes all seven days.

export type HoursRow = {
  day_of_week: number
  open_time: string | null
  close_time: string | null
  is_closed: boolean | null
}

export type EditorDay = {
  day_of_week: number
  is_closed: boolean
  /** 'HH:MM', 24-hour, or '' when not set */
  open: string
  close: string
}

/** Display order: Australian week, Monday first. Values are the stored day_of_week (0 = Sunday). */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const

/** Australian venue time zones an owner can pick (IANA). The business's current zone is always kept. */
export const AU_TIMEZONES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'Australia/Perth', label: 'Perth (WA)' },
  { value: 'Australia/Darwin', label: 'Darwin (NT)' },
  { value: 'Australia/Adelaide', label: 'Adelaide (SA)' },
  { value: 'Australia/Brisbane', label: 'Brisbane (QLD)' },
  { value: 'Australia/Sydney', label: 'Sydney (NSW)' },
  { value: 'Australia/Melbourne', label: 'Melbourne (VIC)' },
  { value: 'Australia/Hobart', label: 'Hobart (TAS)' },
  { value: 'Australia/Lord_Howe', label: 'Lord Howe Island' },
]

const HHMM = /^(\d{1,2}):(\d{2})(?::\d{2})?$/

/** '09:00' | '09:00:00' | '9:00' → '09:00'; anything else → null. */
export function normaliseTime(t: string | null | undefined): string | null {
  if (typeof t !== 'string') return null
  const m = HHMM.exec(t.trim())
  if (!m) return null
  const h = Number(m[1]), min = Number(m[2])
  if (h > 23 || min > 59) return null
  return String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0')
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/**
 * MS-MONEY — THE one reading of a day's opening hours, in minutes from that day's midnight. A closing time at or before the opening one is the next
 * morning, so 17:00 to 02:00 is 1020 to 1560. null = closed, or not known. Ordinary hours come out exactly as they are stored.
 */
export type HoursSpan = { open: number; close: number }
type Times = Pick<HoursRow, 'open_time' | 'close_time' | 'is_closed'>
export function daySpan(row: Times | null | undefined): HoursSpan | null {
  if (!row || row.is_closed) return null
  const o = normaliseTime(row.open_time), c = normaliseTime(row.close_time)
  if (!o || !c) return null
  const open = minutesOf(o), close = minutesOf(c)
  return { open, close: close <= open ? close + 1440 : close }
}
export const isOvernight = (row: Times | null | undefined): boolean => (daySpan(row)?.close ?? 0) > 1440
/** Last night's hours, while they are still running (or up to `after` minutes past them). `minute` is counted from last night's midnight. */
export function lastNight(rows: HoursRow[], dow: number, minute: number, after = 0): { row: HoursRow; span: HoursSpan; minute: number } | null {
  const row = rows.find(r => Number(r.day_of_week) === (dow + 6) % 7), span = daySpan(row)
  return row && span && span.close > 1440 && minute + 1440 < span.close + after ? { row, span, minute: minute + 1440 } : null
}
/** The hours running at this moment of the shop's own week, last night's first. null = shut, or not known. */
export function spanAt(rows: HoursRow[], dow: number, minute: number): { dow: number; span: HoursSpan } | null {
  const late = lastNight(rows, dow, minute)
  if (late) return { dow: (dow + 6) % 7, span: late.span }
  const span = daySpan(rows.find(r => Number(r.day_of_week) === dow))
  return span && minute >= span.open && minute < span.close ? { dow, span } : null
}

/** '17:30' → '5:30 pm', '00:00' → '12:00 am', '12:00' → '12:00 pm'. */
export function formatAuTime(hhmm: string): string {
  const n = normaliseTime(hhmm)
  if (!n) return hhmm
  const [h, m] = n.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

/** Every 15 minutes across the day, as stored values with Australian labels. */
export function timeOptions(stepMinutes = 15): Array<{ value: string; label: string }> {
  const out: Array<{ value: string; label: string }> = []
  for (let t = 0; t < 24 * 60; t += stepMinutes) {
    const v = String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0')
    out.push({ value: v, label: formatAuTime(v) })
  }
  out.push({ value: '23:59', label: formatAuTime('23:59') })
  return out
}

/** Stored rows → seven editor days in week order. A day with no row stays unset (''), not invented. */
export function rowsToEditorDays(rows: HoursRow[]): EditorDay[] {
  return WEEK_ORDER.map(dow => {
    const r = rows.find(x => Number(x.day_of_week) === dow)
    if (!r) return { day_of_week: dow, is_closed: false, open: '', close: '' }
    return {
      day_of_week: dow,
      is_closed: !!r.is_closed,
      open: normaliseTime(r.open_time) ?? '',
      close: normaliseTime(r.close_time) ?? '',
    }
  })
}

/** The latest a night may end, and the longest it may run, in minutes. */
const LATEST_CLOSE = 6 * 60, LONGEST_NIGHT = 18 * 60
export type ValidatedHours = { ok: true; rows: HoursRow[] } | { ok: false; error: string }

/**
 * The editor's payload → exactly seven business_hours rows, or a plain-English error naming the day.
 * Rules: every weekday 0..6 exactly once; an open day needs both times and close after open;
 * a closed day stores null times.
 */
export function validateHoursPayload(days: unknown): ValidatedHours {
  if (!Array.isArray(days)) return { ok: false, error: 'Send all seven days.' }
  const seen = new Set<number>()
  const rows: HoursRow[] = []
  for (const raw of days) {
    const d = raw as Partial<EditorDay> | null
    const dow = Number(d?.day_of_week)
    if (!Number.isInteger(dow) || dow < 0 || dow > 6) return { ok: false, error: 'Unknown weekday in the hours sent.' }
    if (seen.has(dow)) return { ok: false, error: `${DAY_NAMES[dow]} was sent twice.` }
    seen.add(dow)
    if (d?.is_closed === true) {
      rows.push({ day_of_week: dow, open_time: null, close_time: null, is_closed: true })
      continue
    }
    const open = normaliseTime(d?.open), close = normaliseTime(d?.close)
    if (!open || !close) return { ok: false, error: `${DAY_NAMES[dow]}: set an opening and a closing time, or mark it closed.` }
    // After midnight is allowed for a real late night only: 9 am to 5 am is a slip for 5 pm.
    if (open === close || (minutesOf(close) < minutesOf(open) && (minutesOf(close) > LATEST_CLOSE || minutesOf(close) + 1440 - minutesOf(open) > LONGEST_NIGHT))) {
      return { ok: false, error: `${DAY_NAMES[dow]}: closing time must be after opening time, or up to 6:00 am the next morning. Check am and pm.` }
    }
    rows.push({ day_of_week: dow, open_time: open, close_time: close, is_closed: false })
  }
  if (seen.size !== 7) return { ok: false, error: 'Send all seven days.' }
  for (const r of rows) {
    const mine = daySpan(r), next = daySpan(rows.find(x => x.day_of_week === (r.day_of_week + 1) % 7))
    if (mine && next && mine.close - 1440 > next.open) return { ok: false, error: `${DAY_NAMES[r.day_of_week]} closes after ${DAY_NAMES[(r.day_of_week + 1) % 7]} opens. Check both days.` }
  }
  return { ok: true, rows: rows.sort((a, b) => a.day_of_week - b.day_of_week) }
}

/** A zone the owner may save: one of the Australian list, or the zone the business already has. */
export function isAllowedTimezone(tz: unknown, current?: string | null): tz is string {
  if (typeof tz !== 'string' || !tz) return false
  if (!AU_TIMEZONES.some(z => z.value === tz) && tz !== current) return false
  try { new Intl.DateTimeFormat('en-AU', { timeZone: tz }); return true } catch { return false }
}

// FIX-ROUND-7 P4 (phone audit 5, V6) — Website chat kept its own free-text "Opening hours" (Mon–Sun) in
// widget_configs.opening_hours, separate from these business_hours rows, so the same fact lived in two
// places. Readers of the widget's field (sibling sweep, 3): the public widget chat prompt, the embedded
// widget chat's intent context, and buildWebsiteAssistantContext. business_hours is now the source of
// truth for all three; the widget's old text is used ONLY when no business_hours row exists, so an
// owner who typed hours there before the editor existed loses nothing.

/** Row times → '9:00 am – 5:00 pm' | 'Closed'; null when the row says nothing usable. */
function dayText(r: HoursRow): string | null {
  if (r.is_closed) return 'Closed'
  const o = normaliseTime(r.open_time), c = normaliseTime(r.close_time)
  if (!o || !c) return null
  return `${formatAuTime(o)} – ${formatAuTime(c)}`
}

/** business_hours rows → { Monday: '9:00 am – 5:00 pm', …, Sunday: 'Closed' } in Australian week order. Days with no usable row are omitted, never invented. */
export function hoursRowsToDayText(rows: HoursRow[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const dow of WEEK_ORDER) {
    const r = rows.find(x => Number(x.day_of_week) === dow)
    const t = r ? dayText(r) : null
    if (t) out[DAY_NAMES[dow]] = t
  }
  return out
}

/** The widget's legacy free-text hours, cleaned: string values only, blanks dropped. */
export function legacyWidgetHours(legacy: unknown): Record<string, string> {
  if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(legacy as Record<string, unknown>)) {
    if (typeof v === 'string' && v.trim()) out[k] = v.trim()
  }
  return out
}

/** What Website chat says the hours are: the trading-hours editor's rows when there are any, else the widget's old text. */
export function widgetOpeningHours(rows: HoursRow[] | null | undefined, legacy: unknown): { hours: Record<string, string>; source: 'trading_hours' | 'widget_legacy' | 'none' } {
  const fromRows = hoursRowsToDayText(rows ?? [])
  if (Object.keys(fromRows).length > 0) return { hours: fromRows, source: 'trading_hours' }
  const old = legacyWidgetHours(legacy)
  if (Object.keys(old).length > 0) return { hours: old, source: 'widget_legacy' }
  return { hours: {}, source: 'none' }
}
