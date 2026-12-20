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
// open_time / close_time, and `is_closed` as a boolean. The menu pages' open-now pill tests
// `open <= now < close` and does NOT understand overnight trading, so this editor refuses a close
// time at or before the open time rather than write a row two readers would misread.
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
    if (minutesOf(close) <= minutesOf(open)) {
      return { ok: false, error: `${DAY_NAMES[dow]}: closing time must be after opening time (trading past midnight isn't supported yet — use 11:59 pm).` }
    }
    rows.push({ day_of_week: dow, open_time: open, close_time: close, is_closed: false })
  }
  if (seen.size !== 7) return { ok: false, error: 'Send all seven days.' }
  return { ok: true, rows: rows.sort((a, b) => a.day_of_week - b.day_of_week) }
}

/** A zone the owner may save: one of the Australian list, or the zone the business already has. */
export function isAllowedTimezone(tz: unknown, current?: string | null): tz is string {
  if (typeof tz !== 'string' || !tz) return false
  if (!AU_TIMEZONES.some(z => z.value === tz) && tz !== current) return false
  try { new Intl.DateTimeFormat('en-AU', { timeZone: tz }); return true } catch { return false }
}
