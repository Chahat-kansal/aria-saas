/**
 * TEAM-5 — the owner's auto-roster settings, and what Aria noticed they change. Pure and client-safe; auto-roster-store.ts reads and writes it.
 * One document per business (agent_settings, agent_type 'auto_roster'; no new table). Every switch is off until the owner turns it on.
 */
export interface WorkTask { id: string; name: string; /** 0 = Sunday. */ days: number[]; /** 'HH:MM' venue time. */ from: string; to: string; people: number; role: string | null }
export interface SlimShift { staff: string; name: string; from: string; to: string }
export interface BuildGap { date: string; from: string; to: string; short_by: number; why: string }
export interface Build {
  week: string; outlet: string | null; at: string
  /** 'auto' = by itself on the owner's day. 'asked' = somebody pressed Draft with Aria. */
  how: 'auto' | 'asked'
  shifts: SlimShift[]; gaps: BuildGap[]; warnings: string[]; reasoning: string
  /** pos_rosters.updated_at straight after Aria saved it: the same later means nobody has touched it. */
  saved_at: string | null
  /** Set when it did not publish by itself, in words. */
  held?: string | null
  published_by_aria?: boolean
}
export interface AutoRoster {
  on: boolean; /** 0 = Sunday. */ build_dow: number; /** 1 = next week, 2 = the week after. */ ahead: 1 | 2
  publish: boolean; /** Days after building, 1 to 5, so the owner has time to look. */ publish_after: number
  works: WorkTask[]
  /** Hours a week in their contract, by person. Only what the owner typed. */
  contract: Record<string, number>
  /** Start from last week's days where they still fit. */
  same_days: boolean
  /** Use what Aria noticed. */
  learn: boolean
  /** Things noticed that the owner said no to. */
  learn_off: string[]
  builds: Build[]
  /** The last time it ran for a week, and what happened, in words. */
  last: { week: string; day: string; said: string } | null
}
export const EMPTY_AUTO: AutoRoster = { on: false, build_dow: 2, ahead: 1, publish: false, publish_after: 1, works: [], contract: {}, same_days: false, learn: false, learn_off: [], builds: [], last: null }
const HM = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, YMD = /^\d{4}-\d{2}-\d{2}$/
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>
const arr = (v: unknown) => (Array.isArray(v) ? v : [])
const whole = (v: unknown, lo: number, hi: number, or: number) => { const n = Math.round(Number(v)); return v != null && v !== '' && Number.isFinite(n) && n >= lo && n <= hi ? n : or }
export const MAX_WORKS = 20, KEEP_BUILDS = 12

export function readWork(raw: unknown): WorkTask | null {
  const r = obj(raw), name = String(r.name ?? '').trim().slice(0, 60), days = [...new Set(arr(r.days).map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort(), from = String(r.from ?? ''), to = String(r.to ?? '')
  return name && days.length && HM.test(from) && HM.test(to) && from < to ? { id: String(r.id ?? name + from), name, days, from, to, people: whole(r.people, 1, 20, 1), role: String(r.role ?? '').trim().slice(0, 60) || null } : null
}
export function normaliseAuto(raw: unknown): AutoRoster {
  const r = obj(raw), l = obj(r.last)
  return {
    on: r.on === true, ahead: r.ahead === 2 ? 2 : 1, build_dow: whole(r.build_dow, 0, 6, EMPTY_AUTO.build_dow), publish: r.publish === true, publish_after: whole(r.publish_after, 1, 5, 1),
    works: arr(r.works).flatMap(w => readWork(w) ?? []).slice(0, MAX_WORKS),
    contract: Object.fromEntries(Object.entries(obj(r.contract)).flatMap(([k, v]) => (Number(v) > 0 && Number(v) <= 38 ? [[k, Math.round(Number(v) * 2) / 2]] : []))),
    same_days: r.same_days === true, learn: r.learn === true, learn_off: [...new Set(arr(r.learn_off).map(String))].slice(-100),
    builds: arr(r.builds).flatMap(b => {
      const x = obj(b)
      return YMD.test(String(x.week)) && Array.isArray(x.shifts) ? [{ week: String(x.week), outlet: x.outlet ? String(x.outlet) : null, at: String(x.at ?? ''), how: x.how === 'auto' ? 'auto' as const : 'asked' as const, shifts: x.shifts as SlimShift[], gaps: arr(x.gaps) as BuildGap[], warnings: arr(x.warnings).map(String), reasoning: String(x.reasoning ?? ''), saved_at: x.saved_at ? String(x.saved_at) : null, held: x.held ? String(x.held) : null, published_by_aria: x.published_by_aria === true }] : []
    }).slice(-KEEP_BUILDS),
    last: YMD.test(String(l.week)) ? { week: String(l.week), day: String(l.day ?? ''), said: String(l.said ?? '') } : null,
  }
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const dowOf = (naive: string) => new Date(naive.slice(0, 10) + 'T12:00:00Z').getUTCDay()
/** Something the owner has done to Aria's roster in at least this many weeks, and never undone in the others, is a habit. Once is not. */
export const SEEN = 3
export interface Noticed { key: string; kind: 'avoid' | 'prefer' | 'more' | 'fewer'; staff: string | null; dow: number; times: number; of: number; words: string }

/** Aria's own drafts beside the weeks as they were published. Only weeks that were published are looked at, newest eight. */
export function noticed(pairs: Array<{ drafted: SlimShift[]; final: SlimShift[] }>): Noticed[] {
  const seen = new Map<string, { n: number; of: number; name: string }>()
  const bump = (k: string, hit: boolean, name = '') => { const c = seen.get(k) ?? { n: 0, of: 0, name }; c.of++; if (hit) c.n++; seen.set(k, c) }
  for (const { drafted, final } of pairs.slice(-8)) for (let d = 0; d < 7; d++) {
    const was = drafted.filter(s => dowOf(s.from) === d), now = final.filter(s => dowOf(s.from) === d)
    if (!was.length) continue   // Aria left the day empty: nothing to learn from what was put on it
    const before = new Set(was.map(s => s.staff)), after = new Set(now.map(s => s.staff)), names = new Map([...was, ...now].map(s => [s.staff, s.name]))
    for (const p of before) bump(`avoid|${p}|${d}`, !after.has(p), names.get(p))
    for (const p of names.keys()) if (!before.has(p)) bump(`prefer|${p}|${d}`, true, names.get(p))
    bump(`more||${d}`, now.length > was.length); bump(`fewer||${d}`, now.length < was.length && now.length > 0)
  }
  return [...seen].flatMap(([key, c]) => {
    if (c.n < SEEN || c.n * 4 < c.of * 3) return []   // three times or more, and at least three weeks in four
    const [kind, staff, d] = key.split('|') as [Noticed['kind'], string, string], day = DAYS[Number(d)] + 's', first = c.name.split(' ')[0]
    const words = { avoid: `You usually take ${first} off ${day}.`, prefer: `You usually put ${first} on for ${day}.`, more: `You usually add someone on ${day}.`, fewer: `You usually take someone off ${day}.` }[kind]
    return [{ key, kind, staff: staff || null, dow: Number(d), times: c.n, of: c.of, words }]
  }).sort((a, b) => b.times - a.times || a.key.localeCompare(b.key))
}
export const slim = (shifts: Array<{ staff_member_id: string; staff_name: string; start_time: string; end_time: string }>): SlimShift[] => shifts.map(s => ({ staff: s.staff_member_id, name: s.staff_name, from: s.start_time.slice(0, 16), to: s.end_time.slice(0, 16) }))

/** Why Aria put a shift where it is, while it is still that shift. Someone else on it, or other times, and the reason no longer holds. */
export const whyKey = (s: { staff_member_id: string; start_time: string; end_time: string }) => `${s.staff_member_id}|${s.start_time.slice(0, 16)}|${s.end_time.slice(0, 16)}`
export const whyOf = (s: { staff_member_id: string; start_time: string; end_time: string; why?: string | null; why_for?: string | null }): string | null => (s.why && s.why_for === whyKey(s) ? s.why : null)
export const dayName = (d: number) => DAYS[d]
