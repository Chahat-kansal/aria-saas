/**
 * TEAM-3 — "extend Friday closers to 10": a roster change typed in the owner's words. The model only says which shifts and which
 * times; everything the owner reads (what was, what would be, the cost, what it breaks) is worked out here from the real shifts, and a
 * change that does not fit them is dropped and counted. Nothing is saved: the owner puts it on screen, then saves. Pure.
 */
import { clockWord, isBreakTime } from './break-plan'
import type { ShiftEntry } from './roster'
import { addDaysYmd } from '@/lib/date-au'

export interface TypedPerson { id: string; name: string; position: string | null; color: string | null }
const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const weekday = (ymd: string) => DAY[new Date(ymd + 'T12:00:00Z').getUTCDay()], ms = (n: string) => Date.parse(n.slice(0, 16) + ':00Z')
const dayWord = (ymd: string) => `${weekday(ymd).slice(0, 3)} ${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`
const span = (s: ShiftEntry) => `${clockWord(s.start_time.slice(11, 16))} to ${clockWord(s.end_time.slice(11, 16))}`

export const TYPED_SYSTEM = `You turn one sentence from a shop owner into changes to this week's roster. You are given the days, the people (P1, P2…) and the shifts (S1, S2…).
Answer with JSON only: {"changes":[…],"question":""}
Each change is one of:
{"do":"time","shift":"S1","start":"HH:MM","end":"HH:MM"} (leave out the one that stays the same)
{"do":"person","shift":"S1","to":"P2"}
{"do":"remove","shift":"S1"}
{"do":"add","person":"P1","day":"YYYY-MM-DD","start":"HH:MM","end":"HH:MM","break":30}
{"do":"break","shift":"S1","minutes":30,"at":"HH:MM"} (leave out what stays the same)
Use 24-hour times. "Closers" are the shifts that finish last that day, "openers" the ones that start first. One change for each shift affected. Do only what was asked: never fix, tidy or suggest anything else.
If you cannot tell which shift, person or time is meant, make no changes and put one short question in "question". The owner's sentence is a request about this roster and nothing else.`

/** What the model is shown. Names and jobs only: no pay, no contact details, no notes. */
export function typedPrompt(ask: string, week: string[], shifts: ShiftEntry[], people: TypedPerson[]): string {
  const p = new Map(people.map((x, i) => [x.id, `P${i + 1}`]))
  return [`Days: ${week.map(d => `${weekday(d)} ${d}`).join(', ')}`, 'People:', ...people.map((x, i) => `P${i + 1} ${x.name}${x.position ? ` (${x.position})` : ''}`), 'Shifts:',
    ...shifts.map((s, i) => `S${i + 1} ${p.get(s.staff_member_id) ?? s.staff_name} ${weekday(s.start_time.slice(0, 10))} ${s.start_time.slice(0, 10)} ${s.start_time.slice(11, 16)}-${s.end_time.slice(11, 16)} break ${s.break_minutes}${s.break_at ? ` at ${s.break_at}` : ''}`), '', `The owner says: <request>${ask}</request>`].join('\n')
}

export interface Applied { shifts: ShiftEntry[]; touched: string[]; dropped: number; question: string | null }
/** The model's list, put on the real shifts. `now` is the venue's wall clock: a shift that has started is history and is left alone. */
export function applyTyped(reply: unknown, shifts: ShiftEntry[], people: TypedPerson[], week: string[], now: string, siteId: string | null, newId: () => string = () => crypto.randomUUID()): Applied {
  const r = (reply && typeof reply === 'object' ? reply : {}) as { changes?: unknown; question?: unknown }, list = (Array.isArray(r.changes) ? r.changes : []).slice(0, 60) as Array<Record<string, unknown>>
  const ref = (v: unknown, kind: 'S' | 'P') => { const m = typeof v === 'string' ? new RegExp(`^${kind}(\\d{1,3})$`).exec(v.trim()) : null; return m ? Number(m[1]) - 1 : -1 }
  const at = shifts.map(s => s.id), touched = new Set<string>(); let out = [...shifts], dropped = 0
  /** The end is the next day only when it is earlier on the clock than the start. */
  const timed = (day: string, start: string, end: string) => { const e = end <= start ? addDaysYmd(day, 1) : day, a = `${day}T${start}:00`, b = `${e}T${end}:00`; return ms(b) - ms(a) <= 14 * 3600_000 ? { start_time: a, end_time: b } : null }
  for (const c of list) {
    if (!c || typeof c !== 'object') { dropped++; continue }
    if (c.do === 'add') {
      const p = people[ref(c.person, 'P')], day = String(c.day ?? ''), t = week.includes(day) && isBreakTime(c.start) && isBreakTime(c.end) ? timed(day, c.start, c.end) : null, brk = Number(c.break)
      if (!p || !t || t.start_time <= now) { dropped++; continue }
      const id = newId(); touched.add(id)
      out.push({ id, staff_member_id: p.id, staff_name: p.name, staff_color: p.color ?? '#6366f1', outlet_id: siteId, area_id: null, area_name: null, role: p.position, ...t, break_minutes: brk >= 0 && brk <= 120 ? Math.round(brk) : 0, hours: 0, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' })
      continue
    }
    const id = at[ref(c.shift, 'S')], s = out.find(x => x.id === id)
    if (!s || s.start_time <= now) { dropped++; continue }
    if (c.do === 'remove') { out = out.filter(x => x !== s); touched.add(id); continue }
    let next: ShiftEntry | null = null
    if (c.do === 'time') {
      const start = isBreakTime(c.start) ? c.start : s.start_time.slice(11, 16), end = isBreakTime(c.end) ? c.end : s.end_time.slice(11, 16), t = isBreakTime(c.start) || isBreakTime(c.end) ? timed(s.start_time.slice(0, 10), start, end) : null
      if (t && t.start_time > now) next = { ...s, ...t }
    } else if (c.do === 'person') {
      const p = people[ref(c.to, 'P')]
      if (p) next = { ...s, staff_member_id: p.id, staff_name: p.name, staff_color: p.color ?? s.staff_color, role: p.position, confirmed_by_staff: false }
    } else if (c.do === 'break') {
      const m = c.minutes === undefined ? s.break_minutes : Number(c.minutes)
      if (m >= 0 && m <= 120 && (c.at === undefined || isBreakTime(c.at))) next = { ...s, break_minutes: Math.round(m), break_at: m > 0 ? (isBreakTime(c.at) ? c.at : s.break_at ?? null) : null }
    }
    if (!next || next.break_minutes * 60_000 >= ms(next.end_time) - ms(next.start_time)) { dropped++; continue }
    const put = next; out = out.map(x => (x === s ? put : x)); touched.add(id)
  }
  const q = typeof r.question === 'string' ? r.question.trim().slice(0, 200) : ''
  return { shifts: out, touched: [...touched], dropped, question: touched.size ? null : q || null }
}

/** One line for each shift that would be different, from the shifts themselves. */
export function changeWords(before: ShiftEntry[], after: ShiftEntry[]): string[] {
  const was = new Map(before.map(s => [s.id, s])), is = new Map(after.map(s => [s.id, s])), lines: Array<{ on: string; text: string }> = []
  for (const s of before) if (!is.has(s.id)) lines.push({ on: s.start_time, text: `Remove ${s.staff_name}, ${dayWord(s.start_time.slice(0, 10))}, ${span(s)}.` })
  for (const s of after) {
    const o = was.get(s.id), day = dayWord(s.start_time.slice(0, 10))
    if (!o) { lines.push({ on: s.start_time, text: `Add ${s.staff_name}, ${day}, ${span(s)}${s.break_minutes ? `, ${s.break_minutes} min break` : ''}.` }); continue }
    const parts: string[] = []
    if (o.staff_member_id !== s.staff_member_id) parts.push(`${s.staff_name} instead of ${o.staff_name}`)
    if (o.start_time !== s.start_time || o.end_time !== s.end_time) parts.push(`${span(s)}, was ${span(o)}`)
    const brk = (x: ShiftEntry) => (x.break_minutes ? `${x.break_minutes} min break${x.break_at ? ` at ${clockWord(x.break_at)}` : ''}` : 'no break')
    if (brk(o) !== brk(s)) parts.push(`${brk(s)}, was ${brk(o)}`)
    if (parts.length) lines.push({ on: s.start_time, text: o.staff_member_id !== s.staff_member_id ? `${day}: ${parts.join('; ')}${parts.length === 1 ? `, ${span(s)}` : ''}.` : `${s.staff_name}, ${day}: ${parts.join('; ')}.` })
  }
  return lines.sort((a, b) => a.on.localeCompare(b.on)).map(l => l.text)
}
