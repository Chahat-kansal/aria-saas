/**
 * TEAM-3 — "never one alone": how many people the owner wants on, by day and hour, and who has to be among them. The grouping
 * into readable rules and the check against a roster. Pure and client-safe; cover-rules.ts holds the reads and writes.
 */
export interface HourRule { day_of_week: number; hour_of_day: number; min_staff: number; required_role: string | null }
/** 0 = Sunday, the way the till and the scheduler count. `to` is the hour it ends, 1 to 24. */
export interface CoverRule { days: number[]; from: number; to: number; min: number; role: string | null }

export function toRules(rows: HourRule[]): CoverRule[] {
  const cell = new Map<string, { min: number; role: string | null }>()
  for (const r of rows) {
    const k = `${r.day_of_week}|${r.hour_of_day}`, was = cell.get(k), min = Math.max(was?.min ?? 0, Number(r.min_staff) || 0), role = was?.role ?? (r.required_role || null)
    if (min > 0 || role) cell.set(k, { min, role })
  }
  const runs = new Map<string, CoverRule>()
  for (const d of [1, 2, 3, 4, 5, 6, 0]) for (let h = 0; h < 24; h++) {
    const c = cell.get(`${d}|${h}`)
    if (!c) continue
    const from = h
    while (h + 1 < 24) { const n = cell.get(`${d}|${h + 1}`); if (!n || n.min !== c.min || n.role !== c.role) break; h++ }
    const k = [from, h + 1, c.min, c.role ?? ''].join('|'), same = runs.get(k)
    if (same) same.days.push(d); else runs.set(k, { days: [d], from, to: h + 1, min: c.min, role: c.role })
  }
  return [...runs.values()]
}
/** Two rules over the same hour: the bigger number wins. */
export function toHours(rules: CoverRule[]): HourRule[] {
  const out = new Map<string, HourRule>()
  for (const r of rules) for (const d of new Set(r.days)) for (let h = r.from; h < r.to; h++) {
    const k = `${d}|${h}`, was = out.get(k)
    out.set(k, { day_of_week: d, hour_of_day: h, min_staff: Math.max(was?.min_staff ?? 0, r.min), required_role: was?.required_role ?? r.role })
  }
  return [...out.values()]
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const label = (ymd: string) => { const d = new Date(ymd + 'T12:00:00Z'); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` }
export const hourWord = (h: number) => (h === 0 || h === 24 ? 'midnight' : h === 12 ? 'noon' : `${h % 12} ${h < 12 ? 'am' : 'pm'}`)
const ms = (naive: string) => Date.parse(naive.slice(0, 16) + ':00Z'), people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`

/** Where the roster falls short of the owner's own cover rules. A break does not count as leaving the floor. */
export function coverShortfalls(dates: string[], shifts: Array<{ staff_member_id: string; start_time: string; end_time: string }>, rules: HourRule[], can: (staffId: string, role: string) => boolean): Array<{ date: string; text: string }> {
  const out: Array<{ date: string; text: string }> = []
  for (const date of dates) {
    const dow = new Date(date + 'T12:00:00Z').getUTCDay(), hours = toHours(rules.filter(r => r.day_of_week === dow && (r.min_staff > 0 || r.required_role)).map(r => ({ days: [dow], from: r.hour_of_day, to: r.hour_of_day + 1, min: r.min_staff, role: r.required_role || null }))).sort((a, b) => a.hour_of_day - b.hour_of_day)
    if (!hours.length) continue
    if (!shifts.some(s => s.start_time.slice(0, 10) === date)) { out.push({ date, text: `Nobody is rostered on ${label(date)}, and your cover rules want people on that day.` }); continue }
    let run: { from: number; to: number; why: string } | null = null
    const close = () => { if (run) out.push({ date, text: `${label(date)}, ${hourWord(run.from)} to ${hourWord(run.to)}: ${run.why}` }); run = null }
    for (const h of hours) {
      const at = Date.parse(date + 'T00:00:00Z') + h.hour_of_day * 3600_000
      let least = Infinity, skilled = true
      for (let q = 0; q < 4; q++) {
        const t = at + q * 900_000, on = new Set(shifts.filter(s => ms(s.start_time) <= t && ms(s.end_time) > t).map(s => s.staff_member_id))
        least = Math.min(least, on.size)
        if (h.required_role && ![...on].some(id => can(id, h.required_role!))) skilled = false
      }
      const why = least < h.min_staff ? `${least ? people(least) : 'nobody'} on at times, and you asked for ${h.min_staff}.` : !skilled ? `at times nobody on is down for ${h.required_role}, which you asked for.` : null
      if (!why) { close(); continue }
      if (run && (run as { to: number; why: string }).to === h.hour_of_day && (run as { why: string }).why === why) (run as { to: number }).to = h.hour_of_day + 1
      else { close(); run = { from: h.hour_of_day, to: h.hour_of_day + 1, why } }
    }
    close()
  }
  return out
}

/** What the auto-built week can put first (team-rules.ts keeps the choice). */
export type SchedulePriority = 'balanced' | 'lowest_cost' | 'equal_hours' | 'past_pattern'
export const PRIORITIES: Record<SchedulePriority, string> = { balanced: 'A fair spread', lowest_cost: 'Lowest wage cost', equal_hours: 'Equal hours', past_pattern: 'Who usually works that day' }
