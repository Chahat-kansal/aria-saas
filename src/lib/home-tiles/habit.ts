/**
 * M56 — numbers pinned to Home, and noticing that the same one keeps being asked for. Words and counting only: no model reads the questions.
 *
 * A question counts only when EVERY word in it is one this file knows. "How did the lattes go today" has a word that is not about the shop's
 * takings, so it is not counted as one: a wrong offer is worse than none.
 */
export const MOST_TILES = 6, ASKED_TIMES = 3, ASKED_DAYS = 2, LOOK_BACK_DAYS = 30
export interface TileDoc { keys: string[]; /** Offers turned down. Not made again. */ no: string[] }
const KEY = /^[a-z][a-z0-9_]{0,63}$/, clean = (v: unknown, most: number) => [...new Set((Array.isArray(v) ? v : []).filter((k): k is string => typeof k === 'string' && KEY.test(k)))].slice(0, most)
export const normaliseTiles = (raw: unknown): TileDoc => { const r = (raw ?? {}) as { keys?: unknown; no?: unknown }; return { keys: clean(r.keys, MOST_TILES), no: clean(r.no, 60) } }

const FILL = new Set('hey hi aria please can could you tell me show give get what whats is are was were the a an our my we i us did do does have has had been how much many of in for so far up to now right currently current at all total number figure figures look looking like going go it there with on shop store business made make making take taken took taking doing done'.split(' '))
const TOPICS: Array<{ words: string[]; key: (p: Period) => string | null }> = [
  { words: ['takings', 'sales', 'sale', 'revenue', 'turnover', 'sold', 'sell', 'money', 'earned', 'earn'], key: p => ({ today: 'takings_today', week: 'takings_week_to_date', d7: 'takings_last_7d', month: 'takings_month_to_date', d30: 'revenue_30d', none: null })[p] },
  { words: ['wages', 'wage', 'labour', 'labor', 'staffing'], key: p => (p === 'd7' ? 'labour_cost_7d' : null) },
  { words: ['low', 'stock', 'reorder', 'running'], key: p => (p === 'none' || p === 'today' ? 'low_stock_lines' : null) },
  { words: ['loyalty', 'members', 'member'], key: p => (p === 'none' || p === 'today' ? 'loyalty_members' : null) },
]
type Period = 'today' | 'week' | 'd7' | 'month' | 'd30' | 'none'
const PERIODS: Array<[RegExp, Period]> = [[/\b(last|past) (7|seven) days\b/g, 'd7'], [/\b(last|past) (30|thirty) days\b/g, 'd30'], [/\bthis week\b|\bweek to date\b/g, 'week'], [/\bthis month\b|\bmonth to date\b/g, 'month'], [/\btoday'?s?\b/g, 'today']]

/** The number a question asks for, or null when it is anything more than that. */
export function figureAsked(question: string): string | null {
  let q = question.toLowerCase().replace(/[’‘]/g, "'").replace(/\b(what|how|that|it)'s\b/g, '$1 is'), period: Period = 'none', periods = 0
  if (q.length > 120) return null
  for (const [re, p] of PERIODS) { const n = q.replace(re, ' '); if (n !== q) { period = p; periods++; q = n } }
  if (periods > 1) return null
  const words = q.replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !FILL.has(w))
  const took = /\b(made|make|making|take|taken|took|taking)\b/.test(q) && /\b(we|i|shop|store|business)\b/.test(q)
  if (!words.length) return took && period !== 'none' ? TOPICS[0].key(period) : null
  const t = TOPICS.find(x => words.every(w => x.words.includes(w)))
  // "Money" on its own could be the bank; "stock" on its own could be anything about stock.
  if (!t || (t === TOPICS[2] && !/\b(low|reorder|running)\b/.test(q)) || (words.every(w => w === 'money') && !took)) return null
  // How many sales is a count, not the takings.
  if (t === TOPICS[0] && /\bhow many\b|\bnumber of\b/.test(q)) return { today: 'sales_count_today', week: 'sales_count_week_to_date', d7: 'sales_count_last_7d', month: 'sales_count_month_to_date', d30: null, none: null }[period]
  return t.key(period)
}

export interface Asked { text: string; /** The day it was asked, in the shop's time. */ day: string }
/** The number asked for most, if it has been asked often enough, on more than one day, and is not already here or turned down. */
export function offerFrom(asked: Asked[], doc: TileDoc): { key: string; times: number } | null {
  if (doc.keys.length >= MOST_TILES) return null
  const by = new Map<string, { times: number; days: Set<string> }>()
  for (const a of asked) { const key = figureAsked(a.text); if (!key || doc.keys.includes(key) || doc.no.includes(key)) continue; const b = by.get(key) ?? { times: 0, days: new Set<string>() }; b.times++; b.days.add(a.day); by.set(key, b) }
  const best = [...by].filter(([, b]) => b.times >= ASKED_TIMES && b.days.size >= ASKED_DAYS).sort((a, b) => b[1].times - a[1].times || a[0].localeCompare(b[0]))[0]
  return best ? { key: best[0], times: best[1].times } : null
}
