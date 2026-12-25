// PHONE-PASS, the big shop — a pretend store shaped like a real 35-person one, for the same pretend database as fixtures.mjs.
//   SHOP=big bash scripts/phone-pass/start.sh        (nothing set = the small cafe in fixtures.mjs, exactly as before)
//   node scripts/phone-pass/big-shop.mjs --check      builds it, checks every row against the table shapes, prints the counts
// Every person, name and number here is made up. Nothing is read from or written to a real database.
// The same day gives the same data: a fixed seed, and every date is worked out from the Monday of the venue's current week.
// GET /__shop on the pretend database returns the answer key (who the 12 seeded clock problems are, the week, the counts).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BIZ, USER, OUTLET, OVERRIDES as SMALL } from './fixtures.mjs'

export const TZ = 'Australia/Melbourne', STATE = 'VIC', SEED = 20261225, WEEKS_BACK = 8
const here = p => fileURLToPath(new URL(p, import.meta.url))
const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
export const uid = (t, i) => `${hash(t).toString(16).padStart(8, '0')}-0000-4000-8000-${String(i + 1).padStart(12, '0')}`
/** A stream of numbers from 0 to 1 that is the same every run for the same name. */
const stream = name => { let a = (hash(name) ^ SEED) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const once = name => stream(name)()

// ── dates: venue days as 'YYYY-MM-DD', venue times as 'HH:MM', and the true instant of either ──
const DAY = 86400000
export const venueDay = now => new Date(now).toLocaleDateString('en-CA', { timeZone: TZ })
export const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10)
export const mondayOf = d => addDays(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7))
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const wallOf = ms => { const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) }
/** The instant of a venue wall-clock minute, daylight saving included. `plus` = minutes (and part minutes) after it. */
export const instant = (day, hm, plus = 0) => { const want = Date.parse(`${day}T${hm}:00Z`); let at = want; for (let i = 0; i < 3; i++) at = want - (wallOf(at) - at); return new Date(at + Math.round(plus * 60000)) }
const iso = d => d.toISOString()
const mins = hm => +hm.slice(0, 2) * 60 + +hm.slice(3, 5)
const hm = m => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(((m % 1440) + 1440) % 60).padStart(2, '0')}`

// ── the shop ──
export const AREAS = ['Checkouts & Service Desk', 'Fresh Produce', 'Dairy & Freezer', 'Bakery & Deli', 'Night Fill'].map((name, i) => ({ id: uid('staff_areas', i), name, color: ['#2D5240', '#7FB897', '#1D4ED8', '#B45309', '#6D28D9'][i] }))
const SKILLS = ['Forklift', 'Responsible Service of Alcohol', 'First aid', 'Food safety supervisor', 'Close the store'].map((name, i) => ({ id: uid('staff_skills', i), name }))
/** start, finish (at or before the start = the next day), unpaid break minutes. */
const SHIFT = {
  E: ['06:00', '14:06', 30], M: ['08:00', '16:06', 30], L: ['13:54', '22:00', 30], N: ['21:00', '05:06', 30], // 7.6 paid hours: five make 38
  a: ['06:00', '12:00', 30], d: ['10:00', '16:00', 30], p: ['16:00', '22:00', 30], n: ['22:00', '04:00', 30], // 5.5 paid hours
  s: ['07:00', '11:00', 0], w: ['11:00', '15:00', 0], t: ['15:00', '19:00', 0], u: ['17:00', '21:00', 0], c: ['21:00', '01:00', 0], // 4 hours, no meal break due
}
// first, last, kind (F full-time, P part-time, C casual), home area, job, agreed weekly hours, cents an hour, age if under 18,
// the usual week ("code:days" with Monday = 0; "@2" = worked in area 2 instead of the home area), extra
const P = (first, last, kind, area, job, agreed, rate, week, more = {}) => ({ first, last, kind, area, job, agreed, rate, week, ...more })
const TEAM = [
  P('Tamsin', 'Okafor-Lindqvist', 'F', 0, 'Store Manager', 38, 3650, 'M:01234', { level: '6', skills: [1, 2, 4] }),
  P('Bartholomew', 'Achterberg', 'F', 4, 'Night Fill Manager', 38, 3450, 'N:60123', { level: '4', skills: [0, 2] }),
  P('Mei', 'Tanaka', 'F', 2, 'Dairy Manager', 38, 3300, 'E:01234', { level: '4', skills: [2, 3], pattern: 1 }),
  P('Sione', 'Faleolo', 'F', 1, 'Produce Manager', 38, 3300, 'E:12345', { level: '4', skills: [0] }),
  P('Priyanka', 'Venkataraghavan', 'F', 3, 'Bakery Manager', 38, 3300, 'E:23456', { level: '4', skills: [3] }),
  P('Al', 'Reyes', 'F', 0, 'Service Supervisor', 38, 3150, 'L:01234', { level: '3', skills: [1, 2, 4] }),
  P('Oluwaseun', 'Adebayo-Whitlock', 'F', 4, 'Night Fill Team Member', 38, 2950, 'N:12345', { skills: [0] }),
  P('Kit', 'Hollis', 'F', 0, 'Duty Manager', 38, 3400, 'L:23456', { level: '5', skills: [0, 1, 4] }),
  P('Zara', 'Haddad', 'P', 0, 'Checkout Operator', 22, 2900, 'a:0123'),
  P('Dimitra', 'Papanikolopoulou', 'P', 3, 'Deli Assistant', 27.5, 2900, 'd:01234', { skills: [3] }),
  P('Ravi', 'Bose', 'P', 1, 'Produce Assistant', 22, 2900, 'a:2345'),
  P('Hoang Minh', 'Chau', 'P', 2, 'Dairy Assistant', 22, 2900, 'd:1356'),
  P('Fenella', 'Brightwater', 'P', 0, 'Checkout Operator', 20, 2900, 's:03 t:03 w:5'), // a split shift on Monday and Thursday
  P('Tom', 'Yu', 'P', 4, 'Night Fill Team Member', 22, 2950, 'n:0123', { skills: [0], pattern: 2, weekB: 'n:0124' }),
  P('Anneliese', 'Vandersteen-Okoro', 'P', 3, 'Baker', 24, 3000, 'a:3456'), // agreed 24, rostered 22
  P('Kofi', 'Mensah', 'P', 1, 'Produce and Dairy Assistant', 22, 2900, 'p:01 p@2:34', { two: 2 }),
  P('Lucia', 'Ferrante', 'P', 0, 'Checkout Operator', 16, 2900, 'u:0123', { skills: [1], evenings: '17:00' }),
  P('Wiremu', 'Parata', 'P', 4, 'Night Fill Team Member', 22, 2950, 'n:3456'),
  P('Saoirse', 'Dunleavy', 'P', 3, 'Deli and Checkout Assistant', 19, 2900, 'd:02 t@0:45', { two: 0 }),
  P('Jasper', 'Quill', 'P', 0, 'Checkout Operator', 16, 1700, 'u:1345', { age: 17, evenings: '15:30' }),
  P('Nadia', 'Rahimi', 'P', 2, 'Dairy Assistant', 22, 2900, 'p:2345'),
  P('Bo', 'Li', 'P', 1, 'Produce Assistant', 16.5, 2900, 'd:0246'), // agreed 16.5, rostered 22
  P('Maximilian', 'Featherstonehaugh-Ng', 'P', 0, 'Checkout Operator', 27.5, 2900, 'p:23456', { skills: [4] }),
  P('Ayesha', 'Siddiqui', 'C', 0, 'Checkout Operator', null, 3500, 's:56 w:23'),
  P('Callum', 'Brodie', 'C', 1, 'Produce Assistant', null, 1750, 't:15 s:6', { age: 16, evenings: '15:30' }),
  P('Thandiwe', 'Mokoena', 'C', 3, 'Bakery Assistant', null, 3500, 's:0356'),
  P('Elke', 'Sorensen', 'C', 4, 'Night Fill Team Member', null, 3500, 'c:3456'),
  P('Rafael', 'Montoya', 'C', 4, 'Night Fill Team Member', null, 3500, 'c:2456'),
  P('Imogen', 'Ashdown', 'C', 0, 'Checkout Operator', null, 1600, 't:3 w:56', { age: 15, evenings: '15:30' }),
  P('Yusuf', 'Kaya', 'C', 2, 'Dairy and Night Fill Assistant', null, 3500, 'w:124 c@4:5', { two: 4 }),
  P('Pita', 'Tuilagi', 'C', 1, 'Produce Assistant', null, 3500, 's:1356'),
  P('Greta', 'Lindholm', 'C', 0, 'Checkout Operator', null, 3500, 'u:2456', { evenings: '17:00' }),
  P('Sunny', 'Dhillon', 'C', 3, 'Bakery Assistant', null, 2100, 's:56 t:24', { age: 17, evenings: '15:30' }),
  P('Evangeline', 'Trethewey', 'C', 0, 'Checkout Operator', null, 3500, 'w:01356'),
  P('Ines', 'Carvalho-Bright', 'C', 2, 'Dairy Assistant', null, 3500, 's:246 w:0'),
].map((p, i) => ({ ...p, i, id: uid('staff_members', i), name: `${p.first} ${p.last}`, color: ['#2D5240', '#7FB897', '#B45309', '#1D4ED8', '#6D28D9', '#BE185D', '#0F766E'][i % 7] }))
export const PEOPLE = TEAM.length

const usual = text => text.split(' ').flatMap(part => { const [code, days] = part.split(':'), [c, at] = code.split('@'); return [...days].map(d => ({ code: c, day: +d, area: at === undefined ? null : +at })) })
/** The week a person is usually given. `k` = weeks from this one (0 = this week, -1 = last week). */
function weekOf(p, k) {
  // Tom's pattern goes over two weeks; the rest are the same each week. A casual's days move a little from week to week, never this week or last.
  let plan = usual(p.pattern === 2 && ((k % 2) + 2) % 2 === 1 ? p.weekB : p.week)
  if (p.kind === 'C' && k < -1) { const r = stream(`casual|${p.i}|${k}`); if (r() < .35 && plan.length > 2) plan = plan.filter((_, n) => n !== Math.floor(r() * plan.length)) }
  return plan
}
const shiftOf = (p, k, monday, x) => {
  const [from, to, brk] = SHIFT[x.code], day = addDays(monday, x.day), end = to <= from ? addDays(day, 1) : day, area = AREAS[x.area ?? p.area]
  const total = (to <= from ? 1440 : 0) + mins(to) - mins(from), hours = +((total - brk) / 60).toFixed(2), start_time = `${day}T${from}:00`, end_time = `${end}T${to}:00`
  return {
    id: `bs-${monday}-${p.i}-${x.day}${x.code}`, staff_member_id: p.id, staff_name: p.name, staff_color: p.color, outlet_id: OUTLET, area_id: area.id, area_name: area.name, role: p.job,
    start_time, end_time, break_minutes: brk, ...(brk ? { break_at: hm(mins(from) + Math.floor(total / 2 / 15) * 15 - 15) } : {}), hours, cost_cents: Math.round(hours * p.rate), notes: null, ai_generated: false,
    confirmed_by_staff: k < 0 || once(`ok|${p.i}|${x.day}${x.code}`) < .7, status: 'published', told: `${start_time}|${end_time}`,
    ...(p.pattern ? { pattern: `${p.id}|${start_time.slice(0, 16)}|${end_time.slice(0, 16)}` } : {}),
  }
}

// The app's own public-holiday table, read (never written) so the answer key can say which days of the week it will treat as one.
function holidays() {
  try {
    const src = readFileSync(here('../../src/lib/au-public-holidays.ts'), 'utf8'), out = []
    for (const m of src.matchAll(/\{ date: '(\d{4}-\d\d-\d\d)', name: (?:'([^']*)'|"([^"]*)"), states: ([^}]*?)\s*(,\s*(?:part_day|regional)[^}]*)?\}/g)) {
      const states = m[4].trim(), on = states === 'ALL' || (states.startsWith('ex(') ? !states.includes(`'${STATE}'`) : states.includes(`'${STATE}'`))
      if (on && !m[5]) out.push({ date: m[1], name: m[2] ?? m[3] })
    }
    return out
  } catch { return null }
}

const cache = new Map()
/** Everything, for the venue day `now` falls on. */
export function bigShop(now = Date.now()) {
  const today = venueDay(now)
  if (cache.has(today)) return cache.get(today)
  const week = mondayOf(today), last = addDays(week, -7), next = addDays(week, 7), stamp = iso(instant(addDays(week, -70), '09:00'))
  const person = n => TEAM[n]

  // ── time off: 3 approved, 2 waiting. Dimitra's three days this week were given away as the 3 open shifts. ──
  const leave = [
    { who: 9, type: 'annual', status: 'approved', from: addDays(week, 2), to: addDays(week, 4), days: 3 },
    { who: 3, type: 'annual', status: 'approved', from: addDays(week, 5), to: addDays(next, 1), days: 2 },
    { who: 20, type: 'personal', status: 'approved', from: next, to: addDays(next, 3), days: 4 },
    { who: 14, type: 'annual', status: 'pending', from: addDays(next, 7), to: addDays(next, 11), days: 4 },
    { who: 25, type: 'unpaid', status: 'pending', from: addDays(next, 5), to: addDays(next, 5), days: 1 },
  ]
  const away = (p, day) => leave.some(l => l.status === 'approved' && l.who === p.i && day >= l.from && day <= l.to)

  // ── the roster: 8 published weeks behind, and this week published ──
  const rosters = [], open = []
  for (let k = -WEEKS_BACK; k <= 0; k++) {
    const monday = addDays(week, k * 7), shifts = []
    for (const p of TEAM) for (const x of weekOf(p, k)) {
      const s = shiftOf(p, k, monday, x)
      if (k === 0 && away(p, s.start_time.slice(0, 10))) { if (p.i === 9) open.push(s); continue }
      shifts.push(s)
    }
    if (k === 0) {
      // One shift with a change of area part-way: Kofi starts in Produce and finishes in Dairy on Monday.
      const s = shifts.find(x => x.id === `bs-${monday}-15-0p`)
      if (s) Object.assign(s, { break_at: '18:30', parts: [{ kind: 'work', min: 150, area_id: AREAS[1].id, area_name: AREAS[1].name }, { kind: 'break', min: 30 }, { kind: 'work', min: 180, area_id: AREAS[2].id, area_name: AREAS[2].name }] })
    }
    shifts.sort((a, b) => a.start_time.localeCompare(b.start_time) || a.staff_name.localeCompare(b.staff_name))
    const told = iso(instant(addDays(monday, -11), '10:00'))
    rosters.push({ id: uid('pos_rosters', k + WEEKS_BACK), business_id: BIZ, outlet_id: OUTLET, week_start: monday, status: 'published', published: true, published_at: told, created_at: told, updated_at: told, generated_by_agent: false, approved_by: null, aria_reasoning: null, shifts, total_hours: +shifts.reduce((t, s) => t + s.hours, 0).toFixed(2), total_cost_cents: shifts.reduce((t, s) => t + s.cost_cents, 0) })
  }
  const thisWeek = rosters[rosters.length - 1].shifts, lastWeek = rosters[rosters.length - 2].shifts
  const openShifts = open.map((s, i) => ({ id: uid('staff_shifts', i), business_id: BIZ, outlet_id: OUTLET, staff_member_id: null, staff_id: null, staff_name: null, area_id: s.area_id, role: s.role, status: 'open', shift_date: s.start_time.slice(0, 10), start_time: iso(instant(s.start_time.slice(0, 10), s.start_time.slice(11, 16))), end_time: iso(instant(s.end_time.slice(0, 10), s.end_time.slice(11, 16))), break_minutes: s.break_minutes, cost_cents: null, notes: 'Cover for leave', ai_generated: false, confirmed_by_staff: false, is_recurring: false, recurrence_rule: null, created_at: stamp, updated_at: stamp }))

  // ── the clock: every shift that started before today, as it was really worked ──
  // The 12 seeded problems, all in last week. `day` is Monday = 0. Each is on its own person and is the only thing wrong with that record.
  const PROBLEMS = [
    { kind: 'missed_clock_out', who: 8, day: 0, words: 'never clocked out' },
    { kind: 'missed_clock_out', who: 30, day: 1, words: 'never clocked out' },
    { kind: 'late_in', who: 2, day: 1, minutes: 18, words: 'started 18 minutes late' },
    { kind: 'late_in', who: 22, day: 2, minutes: 42, words: 'started 42 minutes late' },
    { kind: 'early_out', who: 10, day: 3, minutes: 35, words: 'left 35 minutes early' },
    { kind: 'early_out', who: 5, day: 4, minutes: 75, words: 'left 1 hour 15 minutes early' },
    { kind: 'long_break', who: 4, day: 2, minutes: 60, words: 'took a 60-minute break on a 30-minute one' },
    { kind: 'long_break', who: 20, day: 3, minutes: 75, words: 'took a 75-minute break on a 30-minute one' },
    { kind: 'extra_time', who: 3, day: 1, minutes: 40, words: 'stayed 40 minutes past the finish, not approved' },
    { kind: 'extra_time', who: 11, day: 3, minutes: 95, words: 'stayed 1 hour 35 minutes past the finish, not approved' },
    { kind: 'never_clocked_in', who: 33, day: 0, words: 'rostered and never clocked in' },
    { kind: 'no_roster', who: 25, day: 1, words: 'clocked in with no shift on the roster' },
  ].map(x => ({ ...x, staff_member_id: person(x.who).id, name: person(x.who).name, date: addDays(last, x.day) }))
  const wrong = (s, monday) => (monday === last ? PROBLEMS.find(x => x.staff_member_id === s.staff_member_id && x.date === s.start_time.slice(0, 10)) : undefined)
  const sheets = []
  const sheet = (p, monday, start, end, brk, o = {}) => {
    const n = sheets.length, done = !!end && end.getTime() <= now, hours = done ? +(((end - start) / 60000 - brk) / 60).toFixed(2) : null, old = monday < last
    const row = {
      id: uid('pos_timesheets', n), business_id: BIZ, outlet_id: OUTLET, staff_member_id: p.id, staff_id: null, shift_id: null, staff_name: p.name, clock_in: iso(start), clock_out: done ? iso(end) : null,
      break_minutes: brk, break_type: 'unpaid', hours_worked: hours, pay_rate_cents: p.rate, total_pay_cents: done ? Math.round(hours * p.rate) : null, overtime_cents: 0, is_overtime: false,
      status: !done ? 'active' : old ? 'approved' : 'completed', approved: done && old, approved_by: done && old ? USER : null, approved_at: done && old ? iso(instant(addDays(monday, 8), '09:30')) : null,
      allowances: null, notes: null, created_at: iso(start), updated_at: iso(done ? end : start), ...o,
    }
    sheets.push(row); return row
  }
  for (const r of rosters) for (const s of r.shifts) {
    const day = s.start_time.slice(0, 10)
    if (day >= today) continue
    const p = TEAM.find(x => x.id === s.staff_member_id), r2 = stream('clock|' + s.id), bad = wrong(s, r.week_start)
    if (bad?.kind === 'never_clocked_in') continue
    // People arrive a few minutes either side, never on the exact minute, and leave within ten minutes of the finish.
    let early = (1 + Math.floor(r2() * 4)) * (r2() < .7 ? -1 : 1) + r2(), over = Math.floor(r2() * 18) - 8 + r2(), brk = s.break_minutes
    if (bad?.kind === 'late_in') early = bad.minutes + r2()
    if (bad?.kind === 'early_out') over = -bad.minutes + r2() * .9 // still inside the minute, so the clock reads exactly that many minutes early
    if (bad?.kind === 'extra_time') over = bad.minutes + r2()
    if (bad?.kind === 'long_break') brk = bad.minutes
    const start = instant(day, s.start_time.slice(11, 16), early), end = bad?.kind === 'missed_clock_out' ? null : instant(s.end_time.slice(0, 10), s.end_time.slice(11, 16), over)
    const row = sheet(p, r.week_start, start, end, brk)
    if (bad) bad.sheet_id = row.id
  }
  { const b = PROBLEMS.find(x => x.kind === 'no_roster'), p = person(b.who); b.sheet_id = sheet(p, last, instant(b.date, '07:02', .4), instant(b.date, '11:01', .2), 0).id }
  sheets.sort((a, b) => a.clock_in.localeCompare(b.clock_in))

  // ── sales: every hour the shop was open, from the first rostered Monday to yesterday ──
  const CURVE = { 6: 3, 7: 5, 8: 7, 9: 8, 10: 9, 11: 10, 12: 10, 13: 8, 14: 7, 15: 8, 16: 11, 17: 13, 18: 12, 19: 9, 20: 6, 21: 4 }, BUSY = [1.2, .9, .85, .9, 1, 1.15, 1.3] // Sunday first
  const sales = [], r3 = stream('sales')
  for (let d = addDays(week, -WEEKS_BACK * 7); d < today; d = addDays(d, 1)) {
    const dow = new Date(d + 'T12:00:00Z').getUTCDay(), swing = .9 + r3() * .2
    for (const [h, base] of Object.entries(CURVE)) {
      const n = Math.max(1, Math.round(base * BUSY[dow] * swing * (.85 + r3() * .3)))
      for (let j = 0; j < n; j++) {
        const total = +(18 + r3() * r3() * 420 + r3() * 40).toFixed(2), at = iso(instant(d, `${String(h).padStart(2, '0')}:00`, r3() * 59.9)), i = sales.length
        sales.push({ id: uid('pos_sales', i), business_id: BIZ, outlet_id: OUTLET, status: 'completed', total_amount: total, subtotal: +(total / 1.1).toFixed(2), tax_amount: +(total - total / 1.1).toFixed(2), tax_total: +(total - total / 1.1).toFixed(2), discount_amount: 0, discount_total: 0, payment_method: ['card', 'card', 'eftpos', 'cash'][i % 4], created_at: at, sale_completed_at: at, sale_number: 'S-' + (100000 + i), receipt_token: 'r' + i.toString(36), original_sale_id: null, is_training: false, order_type: null, customer_id: null })
      }
    }
  }

  // ── people ──
  const yearsAgo = (y, extraDays) => addDays(today, -Math.round(y * 365.25) - extraDays)
  const pattern = p => !p.pattern ? null : { weeks: p.pattern, start: addDays(week, -WEEKS_BACK * 7), end: null, outlet_id: null, filled_to: week, shifts: [p.week, ...(p.pattern === 2 ? [p.weekB] : [])].flatMap((text, w) => usual(text).map(x => ({ week: (w + (p.pattern === 2 ? WEEKS_BACK % 2 : 0)) % p.pattern, day: x.day, start: SHIFT[x.code][0], end: SHIFT[x.code][1], break_minutes: SHIFT[x.code][2], area_id: AREAS[x.area ?? p.area].id, area_name: AREAS[x.area ?? p.area].name, role: p.job }))) }
  const members = TEAM.map(p => ({
    id: p.id, business_id: BIZ, user_id: p.i ? null : USER, pos_staff_id: null, first_name: p.first, last_name: p.last, preferred_name: null, name: null, position: p.job, department: AREAS[p.area].name,
    employment_type: { F: 'full_time', P: 'part_time', C: 'casual' }[p.kind], status: 'active', pay_type: 'hourly', pay_frequency: 'weekly', pay_rate_cents: p.rate, base_rate_cents: p.rate, hourly_rate: p.rate / 100, pay_per_annum_cents: null,
    award_classification: p.level ?? '1', date_of_birth: p.age ? yearsAgo(p.age, 150) : yearsAgo(21 + Math.floor(once('age|' + p.i) * 34), 40 + p.i * 7), start_date: yearsAgo(.3 + once('start|' + p.i) * (p.age ? .9 : 6.5), 0), end_date: null,
    mobile: '0400 000 ' + (200 + p.i), personal_email: `${p.first.toLowerCase().replace(/[^a-z]/g, '')}.${p.last.toLowerCase().replace(/[^a-z]/g, '')}@example.com`, work_email: null, color: p.color, portal_enabled: p.i === 0, profile_photo_url: null,
    superannuation_rate: 12, tax_free_threshold: true, right_to_work_verified: true, leave_balance_days: null, personal_leave_balance_days: null, notes: null,
    custom_fields: { hr: { ...(p.agreed ? { week_hours: p.agreed, day_hours: p.kind === 'F' ? 7.6 : 5.5 } : {}) }, ...(pattern(p) ? { pattern: pattern(p) } : {}) }, created_at: stamp, updated_at: stamp,
  }))

  // ── when people can't work. day_of_week is Sunday = 0, as the table has it. ──
  const cant = []
  const no = (p, dow, from = null, until = null, o = {}) => cant.push({ id: uid('staff_availability', cant.length), business_id: BIZ, staff_member_id: p.id, day_of_week: dow, specific_date: null, unavailable_from: from, unavailable_until: until, is_recurring: true, reason: null, created_at: stamp, ...o })
  for (const p of TEAM) {
    if (p.evenings) { for (const dow of [1, 2, 3, 4, 5]) no(p, dow, '00:00:00', p.evenings + ':00', { reason: p.age ? 'School' : 'Evenings only' }); continue }
    if (p.kind === 'F' || p.i % 5 === 4) continue // full-timers and a few others have said nothing
    const on = new Set([...usual(p.week), ...(p.weekB ? usual(p.weekB) : [])].flatMap(x => [x.day, ...(SHIFT[x.code][1] <= SHIFT[x.code][0] ? [(x.day + 1) % 7] : [])])), free = [0, 1, 2, 3, 4, 5, 6].filter(d => !on.has(d))
    for (const d of free.slice(0, 2)) no(p, (d + 1) % 7)
  }
  no(person(21), null, null, null, { specific_date: addDays(next, 1), is_recurring: false, reason: 'Appointment' })

  const out = {
    today, week, last, next,
    tables: {
      staff_members: members,
      staff_areas: AREAS.map((a, i) => ({ ...a, business_id: BIZ, outlet_id: null, description: null, sort_order: i, is_active: true, created_at: stamp })),
      staff_skills: SKILLS.map((s, i) => ({ ...s, business_id: BIZ, color: null, description: null, sort_order: i, created_at: stamp })),
      staff_member_skills: TEAM.flatMap(p => (p.skills ?? []).map(k => ({ staff_member_id: p.id, skill_id: SKILLS[k].id, certified_at: stamp }))),
      // Certificates with an end date. Al's first aid ran out a month ago; Mei's runs out in three weeks.
      staff_documents: [[0, 'first_aid', 'First aid certificate', 200], [2, 'first_aid', 'First aid certificate', 20], [5, 'first_aid', 'First aid certificate', -30], [16, 'rsa', 'RSA certificate', 400], [4, 'food_safety', 'Food safety supervisor certificate', 300], [9, 'food_safety', 'Food safety supervisor certificate', 120]]
        .map(([who, type, name, days], i) => ({ id: uid('staff_documents', i), business_id: BIZ, staff_id: person(who).id, document_type: type, document_name: name, file_url: null, file_size: null, expiry_date: addDays(today, days), is_verified: true, verified_at: stamp, verified_by: USER, uploaded_at: stamp, notes: null })),
      staff_availability: cant,
      staff_leave: leave.map((l, i) => ({ id: uid('staff_leave', i), business_id: BIZ, staff_id: person(l.who).id, staff_name: person(l.who).name, leave_type: l.type, status: l.status, start_date: l.from, end_date: l.to, return_date: null, days_taken: l.days, notes: null, approved_by: l.status === 'approved' ? 'Sam Owner' : null, approved_at: l.status === 'approved' ? stamp : null, swap_type: null, swap_shift_date: null, swap_with_staff_id: null, created_at: stamp })),
      staff_leave_balances: TEAM.filter(p => p.kind !== 'C').map((p, i) => ({ id: uid('staff_leave_balances', i), business_id: BIZ, staff_member_id: p.id, leave_type: 'annual', year: +today.slice(0, 4), opening_balance_days: +(2 + once('bal|' + p.i) * 16).toFixed(1), accrued_days: 0, adjusted_days: 0, taken_days: 0, created_at: iso(instant(today.slice(0, 8) + '01', '09:00')), updated_at: stamp })),
      pos_rosters: rosters,
      staff_shifts: openShifts,
      pos_timesheets: sheets,
      pos_sales: sales,
    },
  }
  const hol = holidays()
  out.key = {
    shop: 'big', seed: SEED, today, week_start: week, last_week_start: last, timezone: TZ,
    people: members.length, areas: AREAS.map(a => a.name), full_time: TEAM.filter(p => p.kind === 'F').length, part_time: TEAM.filter(p => p.kind === 'P').length, casual: TEAM.filter(p => p.kind === 'C').length,
    under_18: TEAM.filter(p => p.age).map(p => p.name), two_areas: TEAM.filter(p => p.two !== undefined).map(p => p.name), patterns: TEAM.filter(p => p.pattern).map(p => p.name), longest_name: [...TEAM].sort((a, b) => b.name.length - a.name.length)[0].name,
    shifts_this_week: thisWeek.length, open_shifts: openShifts.length, shifts_last_week: lastWeek.length, past_midnight_this_week: thisWeek.filter(s => s.end_time.slice(0, 10) > s.start_time.slice(0, 10)).length,
    split_days_this_week: Object.values(thisWeek.reduce((m, s) => { const k = s.staff_member_id + s.start_time.slice(0, 10); m[k] = (m[k] ?? 0) + 1; return m }, {})).filter(n => n > 1).length,
    with_break_this_week: thisWeek.filter(s => s.break_minutes > 0).length, rostered_hours_this_week: rosters[rosters.length - 1].total_hours,
    leave_approved: leave.filter(l => l.status === 'approved').length, leave_waiting: leave.filter(l => l.status === 'pending').length, availability_people: new Set(cant.map(c => c.staff_member_id)).size,
    // null = the app's holiday table could not be read from here; [] = it has no public holiday in this week.
    public_holidays_this_week: hol ? hol.filter(h => h.date >= week && h.date <= addDays(week, 6)) : null,
    public_holidays_ahead: hol ? hol.filter(h => h.date > addDays(week, 6) && h.date <= addDays(week, 27)) : null,
    // Days in the clock weeks that the app pays as a public holiday, so a check can look for that pay.
    public_holidays_in_clock_weeks: hol ? hol.filter(h => h.date >= addDays(week, -WEEKS_BACK * 7) && h.date < today) : null,
    timesheets: sheets.length, timesheets_last_week: sheets.filter(s => s.clock_in >= iso(instant(last, '00:00')) && s.clock_in < iso(instant(week, '00:00'))).length, clock_weeks: WEEKS_BACK,
    sales_rows: sales.length, sales_from: addDays(week, -WEEKS_BACK * 7), sales_to: addDays(today, -1),
    problems: PROBLEMS.map(({ who: _w, ...x }) => x),
  }
  cache.clear(); cache.set(today, out)
  return out
}

/** Handed to the pretend database: `rows(now)` = the whole table as it is, `row` = laid over made-up rows as in fixtures.mjs. */
export const overrides = {
  ...Object.fromEntries(['staff_members', 'staff_areas', 'staff_skills', 'staff_member_skills', 'staff_documents', 'staff_availability', 'staff_leave', 'staff_leave_balances', 'pos_rosters', 'staff_shifts', 'pos_timesheets', 'pos_sales'].map(t => [t, { rows: now => bigShop(now).tables[t] }])),
  businesses: { count: 1, row: { ...SMALL.businesses.row, name: 'Harbour Lane Fresh Market', industry: 'grocery', business_subtype: null, closing_hour_local: 22 } },
  pos_outlets: { count: 1, row: { id: OUTLET, name: 'Main', is_default: true, is_active: true, active: true, timezone: TZ } },
  business_hours: { count: 7, row: i => ({ day_of_week: i, open_time: '06:00:00', close_time: '22:00:00', is_closed: false }) },
  pos_staff: { count: 6, row: i => ({ name: TEAM[i].name, is_active: true }) },
  sales_plans: { count: 0 }, // nobody has typed a sales figure: a made-up one would hide what the till says
  payroll_runs: { count: 0 }, payroll_line_items: { count: 0 }, // nobody has been paid yet: a made-up pay run would already hold made-up hours
  training_certificates: { count: 0 }, shift_swaps: { count: 0 }, staff_pay_rates: { count: 0 }, pos_staffing_rules: { count: 0 }, pos_roster_templates: { count: 0 }, agent_settings: { count: 0 },
}

// ── the shape check: every seeded row against the snapshot of the live tables the pretend database already uses ──
export function checkShape(now = Date.now()) {
  const TYPES = JSON.parse(readFileSync(here('./column-types.json'), 'utf8')), SHAPE = JSON.parse(readFileSync(here('../db-shape/schema.json'), 'utf8')), bad = [], say = (t, i, m) => { if (bad.length < 40) bad.push(`${t}[${i}] ${m}`) }
  const is = { uuid: v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v), date: v => /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v)), time: v => /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(v), timestamptz: v => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(v), bool: v => typeof v === 'boolean', int4: v => Number.isInteger(v), int8: v => Number.isInteger(v), numeric: v => typeof v === 'number' && isFinite(v), float8: v => typeof v === 'number', text: v => typeof v === 'string', varchar: v => typeof v === 'string', jsonb: v => typeof v === 'object', _text: v => Array.isArray(v), _int4: v => Array.isArray(v) }
  const { tables } = bigShop(now)
  for (const [t, rows] of Object.entries(tables)) {
    const ty = {}, must = new Set(SHAPE[t]?.req ?? [])
    if (!TYPES[t]) { say(t, '-', 'no such table'); continue }
    for (const [k, cs] of Object.entries(TYPES[t])) for (const c of cs) ty[c] = k.replace('!', '')
    const ids = new Set()
    rows.forEach((r, i) => {
      for (const [c, v] of Object.entries(r)) {
        if (!(c in ty)) { say(t, i, `column ${c} is not in the table`); continue }
        if (v == null) continue
        if (is[ty[c]] && !is[ty[c]](v)) say(t, i, `${c} = ${JSON.stringify(v)} is not a ${ty[c]}`)
        const ck = SHAPE[t]?.ck?.[c]; if (ck && !ck.includes(v)) say(t, i, `${c} = ${v} is refused by the table's check (${ck.join(', ')})`)
      }
      for (const c of must) if (c !== 'id' && r[c] == null) say(t, i, `${c} is required`)
      if ('id' in r) { if (ids.has(r.id)) say(t, i, 'id used twice'); ids.add(r.id) }
    })
  }
  return bad
}

if (process.argv[1] === here('./big-shop.mjs')) {
  const a = bigShop(), b = (cache.clear(), bigShop()), same = JSON.stringify(a.tables) === JSON.stringify(b.tables), bad = checkShape()
  console.log(JSON.stringify({ ...a.key, problems: a.key.problems.length, rows: Object.fromEntries(Object.entries(a.tables).map(([t, r]) => [t, r.length])) }, null, 1))
  console.log(same ? 'same data on a second build: yes' : 'same data on a second build: NO')
  console.log(bad.length ? 'SHAPE PROBLEMS\n' + bad.join('\n') : 'every row fits its table')
  process.exit(bad.length || !same ? 1 : 0)
}
