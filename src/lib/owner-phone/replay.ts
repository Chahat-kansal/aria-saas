/** ARIA-PHONE-7 — the Time machine: a day of the shop as a film. Pure: who is where at a minute, and what is worth stopping at. The same minute always gives the same picture, so a thumb can pull it both ways. Minutes count from midnight by the shop's own clock. */
import { dayName, hourName } from './space'

export interface FilmSale { id: string; /** Paid. */ at: number; /** Sat down, when the sale was opened on a table. */ from: number | null; total: number; what: string; table: string | null; /** A forecast, not a sale. */ maybe?: boolean }
export interface FilmShift { name: string; in: number; out: number | null }
export interface Against { label: string; /** Takings by hour. */ by_hour: Record<string, number>; total: number }
export interface Film {
  date: string; kind: 'past' | 'today' | 'next'
  /** Only on a day still running: nothing after this minute has happened. */
  now: number | null
  from: number; to: number; sales: FilmSale[]; total: number; refunds: number; shifts: FilmShift[]; out: { at: number; name: string }[]
  usual: (Against & { days: number }) | null; best: (Against & { date: string }) | null
  /** Tomorrow only: how many earlier days it is drawn from, and what is already certain. */
  basis?: number; booked?: { count: number; guests: number } | null
  tables_known: number
}
const round = (n: number) => Math.round(n * 100) / 100
export const clockOf = (m: number) => { const h = Math.floor(m / 60), x = Math.floor(m % 60); return ((h % 24) % 12 || 12) + ':' + String(x).padStart(2, '0') + ((h % 24) < 12 ? ' am' : ' pm') }
/** "2 × Flat white, Banana bread" and how many more. Words, never a picture of something that was not sold. */
export function whatOf(lines: { name: string; qty: number }[]): string {
  const sum = new Map<string, number>(); for (const x of lines) sum.set(x.name, (sum.get(x.name) ?? 0) + x.qty)
  const l = [...sum].map(([name, qty]) => ({ name, qty })).filter(x => x.qty > 0), say = (x: { name: string; qty: number }) => (x.qty === 1 ? '' : (Number.isInteger(x.qty) ? x.qty : x.qty.toFixed(2)) + ' × ') + x.name
  return l.length <= 2 ? l.map(say).join(', ') : say(l[0]) + ' and ' + (l.length - 1) + ' more'
}
/** The film opens half an hour before the first thing that happened and ends half an hour after the last. */
export function frame(marks: number[], now: number | null): { from: number; to: number } {
  const l = marks.filter(Number.isFinite)
  if (!l.length) return { from: 9 * 60, to: 17 * 60 }
  const from = Math.max(0, Math.floor((Math.min(...l) - 30) / 30) * 30), to = Math.ceil((Math.max(...l, now ?? 0) + 30) / 30) * 30
  return { from, to: Math.max(to, from + 120) }
}
export const takenBy = (f: Pick<Film, 'sales'>, m: number) => { let sum = 0, n = 0; for (const s of f.sales) if (s.at <= m) { sum += s.total; n++ } return { sum: round(sum), n } }
/** What another day had taken by this minute. Inside an hour it is shared out evenly, because that is all an hour says. */
export function hourlyBy(by: Record<string, number>, m: number): number { let t = 0; for (const [h, v] of Object.entries(by)) t += v * Math.max(0, Math.min(1, (m - +h * 60) / 60)); return round(t) }
/** "$38 ahead of a usual Saturday". */
export function raceLine(f: Film, other: Against | null, m: number): { text: string; ahead: number } | null {
  if (!other) return null
  const a = round(takenBy(f, m).sum - hourlyBy(other.by_hour, m)), d = Math.round(Math.abs(a))
  return { ahead: a, text: d < 1 ? 'Level with ' + other.label : '$' + d.toLocaleString('en-AU') + (a > 0 ? ' ahead of ' : ' behind ') + other.label }
}

/* ── things worth stopping at ── */
export interface Moment { at: number; label: string; say: string }
export function moments(f: Film): Moment[] {
  const s = [...f.sales].sort((a, b) => a.at - b.at), out: Moment[] = []
  if (!s.length || f.kind === 'next') return out
  out.push({ at: s[0].at, label: 'First sale', say: clockOf(s[0].at) })
  if (s.length >= 4) {
    let best = { at: 0, n: 0 }
    for (const a of s) { const n = s.filter(b => b.at >= a.at && b.at < a.at + 30).length; if (n > best.n) best = { at: a.at, n } }
    if (best.n >= 3) out.push({ at: best.at, label: 'Busiest half hour', say: best.n + ' sales from ' + clockOf(best.at) })
    const big = s.reduce((a, b) => (b.total > a.total ? b : a)); out.push({ at: big.at, label: 'Biggest sale', say: '$' + big.total.toFixed(2) })
    let gap = { at: 0, n: 0 }; for (let i = 1; i < s.length; i++) if (s[i].at - s[i - 1].at > gap.n) gap = { at: s[i - 1].at, n: Math.round(s[i].at - s[i - 1].at) }
    if (gap.n >= 45) out.push({ at: gap.at + 1, label: 'Quietest spell', say: gap.n < 60 ? gap.n + ' min' : Math.floor(gap.n / 60) + ' h' + (gap.n % 60 ? ' ' + (gap.n % 60) + ' min' : '') })
  }
  for (const o of f.out.slice(0, 3)) out.push({ at: o.at, label: 'Ran out', say: o.name })
  return out.sort((a, b) => a.at - b.at)
}

/* ── who is where ── */
export const FILM_SECONDS = 52
/** Shop minutes per second of film. */
export const paceOf = (f: Pick<Film, 'from' | 'to'>) => (f.to - f.from) / FILM_SECONDS
/** Nothing happens for a while: the film goes through it three times as fast. */
export function speedAt(f: Film, m: number): number {
  const near = 2.4 * paceOf(f)
  return f.sales.some(s => s.at > m - near && s.at < m + near * 1.6) || f.shifts.some(s => Math.abs(s.in - m) < near) ? 1 : 3
}
export type Spot2 = { x: number; z: number }
export interface Places { door: Spot2; counter: Spot2; line: Spot2; staff: Spot2; along: Spot2; table: (id: string) => Spot2 | null }
export interface Figure { id: string; x: number; z: number; face: number; show: number; sits: boolean; walks: number; maybe: boolean }
const mix = (a: Spot2, b: Spot2, k: number): Spot2 => ({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k })
/** One figure for each sale: in at the door, up to the counter at the minute it was paid, and out. Somebody on a table whose sale was kept with it sits there from when it was opened. */
export function figuresAt(f: Film, m: number, p: Places): Figure[] {
  const k = paceOf(f), IN = 1.5 * k, STAY = 0.7 * k, OUT = 1.5 * k, out: Figure[] = []
  let q = 0
  for (const s of f.sales) {
    const seat = s.table ? p.table(s.table) : null, start = (seat && s.from !== null ? Math.min(s.from, s.at - STAY) : s.at) - IN
    if (m < start || m > s.at + STAY + OUT) continue
    const busy = Math.abs(m - s.at) < IN + STAY, n = busy ? q++ : 0, mid = (s.total * 100) % 7 / 7 - 0.5
    const goal = seat ?? { x: p.counter.x + p.line.x * (n % 5) * 0.55, z: p.counter.z + p.line.z * (n % 5) * 0.55 }
    const arrive = start + IN, a = m < arrive ? p.door : goal, b = m < arrive ? goal : m > s.at + STAY ? p.door : goal, t = m < arrive ? (m - start) / IN : m > s.at + STAY ? (m - s.at - STAY) / OUT : 0
    const e = t * t * (3 - 2 * t), at = mix(a, b, e), side = Math.sin(Math.PI * e) * (0.35 + mid * 0.5), dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1, moving = t > 0 && t < 1
    const look = moving ? Math.atan2(dx, dz) : Math.atan2(p.staff.x - goal.x, p.staff.z - goal.z)
    out.push({ id: s.id, x: at.x - (dz / L) * (moving ? side : 0), z: at.z + (dx / L) * (moving ? side : 0), face: look, show: Math.min(1, (m - start) / (IN * 0.16), (s.at + STAY + OUT - m) / (OUT * 0.16)), sits: !!seat && !moving, walks: moving ? t * L * 2.6 : 0, maybe: !!s.maybe })
  }
  return out
}
/** Everyone on the clock at that minute, side by side behind the counter. */
export function crewAt(f: Film, m: number, p: Places): (Spot2 & { name: string })[] {
  const on = f.shifts.filter(s => m >= s.in && m < (s.out ?? Infinity)), n = on.length
  return on.slice(0, 6).map((s, i) => { const k = (i - (Math.min(n, 6) - 1) / 2) * 0.62; return { name: s.name, x: p.staff.x + p.along.x * k, z: p.staff.z + p.along.z * k } })
}
/** The sale whose words are up: paid within the last moment of film. */
export const justSold = (f: Film, m: number): FilmSale | null => { const k = paceOf(f); let best: FilmSale | null = null; for (const s of f.sales) if (s.at <= m && m - s.at < k * 1.5 && (!best || s.at >= best.at)) best = s; return best }
/** Daylight, 0 at night to 1 at midday, and how warm it is. Only light: it says nothing about the weather that day. */
export function lightAt(m: number): { day: number; warm: number } { const h = (m / 60) % 24, day = Math.max(0, Math.sin(((h - 6) / 14) * Math.PI)); return { day: h < 6 || h > 20 ? 0 : Math.pow(day, 0.6), warm: Math.max(0, 1 - Math.abs(h - 18.5) / 2.5, 1 - Math.abs(h - 7) / 1.5) } }

/* ── the strip under the picture ── */
/** Takings in even slices of the film, for the little hills under the thumb. */
export function hills(f: Film, n = 48): number[] { const w = (f.to - f.from) / n, out = Array<number>(n).fill(0); for (const s of f.sales) { const i = Math.min(n - 1, Math.max(0, Math.floor((s.at - f.from) / w))); out[i] += s.total } const top = Math.max(...out, 0.01); return out.map(v => v / top) }

/* ── tomorrow ── */
export const ENOUGH = 3
/** A day that has not happened, from the same weekday before: how many came in each hour and what they spent, in the middle of what was seen. Null when there are too few days to say. */
export function forecast(days: { at: number; total: number }[][]): FilmSale[] | null {
  const real = days.filter(d => d.length); if (real.length < ENOUGH) return null
  const mid = (l: number[]) => { const s = [...l].sort((a, b) => a - b), i = Math.floor(s.length / 2); return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2 }, out: FilmSale[] = []
  for (let h = 0; h < 30; h++) {
    const per = real.map(d => d.filter(s => Math.floor(s.at / 60) === h)), n = Math.round(mid(per.map(x => x.length))), all = per.flat()
    if (!n || !all.length) continue
    const each = round(mid(all.map(s => s.total)))
    for (let i = 0; i < n; i++) out.push({ id: 'maybe-' + h + '-' + i, at: h * 60 + ((i + 0.5) / n) * 60, from: null, total: each, what: '', table: null, maybe: true })
  }
  return out.length ? out : null
}
/** What the day was, in one sentence, for the list and for a screen reader. */
export function dayLine(f: Film): string {
  if (f.kind === 'next') return f.sales.length ? 'A guess: about ' + f.sales.length + (f.sales.length === 1 ? ' sale' : ' sales') : 'Too few ' + dayName(f.date) + 's yet to guess'
  if (!f.sales.length) return 'No sales ' + (f.kind === 'today' ? 'yet today' : 'that day')
  return '$' + Math.round(f.total).toLocaleString('en-AU') + ' from ' + f.sales.length + (f.sales.length === 1 ? ' sale' : ' sales')
}
/** The day as a list: each hour with what it took. */
export const hoursOf = (f: Film) => { const by = new Map<number, { n: number; sum: number }>(); for (const s of f.sales) { const h = Math.floor(s.at / 60), b = by.get(h) ?? { n: 0, sum: 0 }; b.n++; b.sum += s.total; by.set(h, b) } return [...by].sort((a, b) => a[0] - b[0]).map(([h, b]) => ({ hour: h, name: hourName(h), n: b.n, sum: round(b.sum) })) }
