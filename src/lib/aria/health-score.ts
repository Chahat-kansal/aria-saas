/**
 * M77 — THE business health score. One calculation, no model, no reading: everything that shows or says a health score
 * (the menu, Home, the morning briefing, Ask Aria) gets it from here through health-read.ts.
 *
 * It starts at 100 and takes points off for things that can be counted. Two rules keep it honest:
 *   · a part with nothing to measure says so. It is not counted as fine.
 *   · fewer than MIN_PARTS measured parts, or a part that could not be read, gives NO score, and says which.
 * Guard: health-score.test.ts goes red on a second calculation.
 */
export const MIN_PARTS = 2

export interface HealthInputs {
  /** Counted products, and how many of them have none left. null = could not be read (here and below). */
  stock: { counted: number; out: number } | null
  /** Customers with a visit on record, and how many of those were last in more than 60 days ago. */
  customers: { visited: number; lapsed: number } | null
  reviews: { all: number; unanswered: number } | null
  /** Active staff with a visa end date saved, and how many end within 30 days or have ended. */
  visas: { dated: number; ending: number } | null
  /** Completed sales: the last 7 days beside the 7 before. */
  takings: { now: number; before: number } | null
}

export type HealthKey = keyof HealthInputs
export interface HealthPart { key: HealthKey; label: string; state: 'ok' | 'off' | 'none' | 'unread'; text: string; points_off: number }
export type HealthGrade = 'A' | 'B' | 'C' | 'D'
export interface Health {
  score: number | null
  grade: HealthGrade | null
  /** What took points off, in words. */
  issues: string[]
  parts: HealthPart[]
  insufficient_data: boolean
  /** One sentence: the score, or why there is none. */
  line: string
}

const s = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

export function healthScore(i: HealthInputs): Health {
  const parts: HealthPart[] = []
  const add = (key: HealthKey, label: string, read: unknown, measured: boolean, none: string, off: number, bad: string, good: string) => parts.push(
    !read ? { key, label, state: 'unread', text: 'Could not be read just now', points_off: 0 }
      : !measured ? { key, label, state: 'none', text: none, points_off: 0 }
        : off > 0 ? { key, label, state: 'off', text: bad, points_off: off }
          : { key, label, state: 'ok', text: good, points_off: 0 })

  const t = i.takings, drop = t && t.before > 0 ? (t.before - t.now) / t.before : 0
  add('takings', 'Takings', t, !!t && t.before > 0, 'No sales from the week before to compare with', drop > 0.2 ? 15 : 0,
    `Revenue down ${Math.round(drop * 100)}% this week vs last week`, 'Not down by more than a fifth on the week before')

  const st = i.stock
  add('stock', 'Stock', st, !!st && st.counted > 0, 'No products with a stock count', st ? Math.min(st.out * 10, 30) : 0,
    st ? `${s(st.out, 'product')} out of stock` : '', 'Nothing counted is out of stock')

  const c = i.customers
  add('customers', 'Customers', c, !!c && c.visited > 0, 'No customer visits on record', c && c.lapsed > c.visited * 0.1 ? 15 : 0,
    c && c.visited ? `${s(c.lapsed, "customer hasn't", "customers haven't")} visited in 60+ days (${Math.round(c.lapsed / c.visited * 100)}% of those who have been in)` : '', 'Nine in ten have been in within 60 days')

  const r = i.reviews
  add('reviews', 'Reviews', r, !!r && r.all > 0, 'No reviews in Aria', r ? Math.min(r.unanswered * 5, 20) : 0,
    r ? s(r.unanswered, 'unanswered review') : '', 'Every review has an answer')

  const v = i.visas
  add('visas', 'Staff visas', v, !!v && v.dated > 0, 'No visa end dates saved', v && v.ending > 0 ? 20 : 0,
    v ? `${s(v.ending, 'staff member has', 'staff members have')} a visa ending within 30 days, or ended` : '', 'None ends within 30 days')

  const issues = parts.filter(p => p.state === 'off').map(p => p.text)
  const unread = parts.filter(p => p.state === 'unread'), measured = parts.filter(p => p.state === 'ok' || p.state === 'off')
  const names = (list: HealthPart[]) => list.map(p => p.label.toLowerCase()).join(', ')
  if (unread.length) return { score: null, grade: null, issues, parts, insufficient_data: false, line: `No health score right now: Aria could not read ${names(unread)}.` }
  if (measured.length < MIN_PARTS) {
    return { score: null, grade: null, issues, parts, insufficient_data: true, line: `Not enough data yet for a health score. Nothing to measure for ${names(parts.filter(p => p.state === 'none'))}.` }
  }
  const score = Math.max(0, 100 - parts.reduce((a, p) => a + p.points_off, 0))
  const grade: HealthGrade = score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 55 ? 'C' : 'D'
  const off = parts.filter(p => p.points_off > 0)
  return { score, grade, issues, parts, insufficient_data: false,
    line: `Business health is ${score} out of 100 (${grade}). ${off.length ? 'Taken off: ' + off.map(p => `${p.points_off} for ${p.label.toLowerCase()} (${p.text})`).join('; ') : 'Nothing taken off'}. Measured: ${names(measured)}.` }
}
