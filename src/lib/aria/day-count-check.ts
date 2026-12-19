/**
 * ASK-MOBILE-3 (C) — post-check: a "N days" claim about a named trade date must match the venue
 * clock's computed count, or it is rewritten to the computed count.
 *
 * Live (19 Dec 2026, Melbourne): one council answer said "before Christmas trading kicks in
 * (5 days away)" and "Christmas (6 days)". The prompt now carries every count (venueClockLine);
 * this catches the model computing one anyway. Deterministic: it only ever replaces a number with
 * the fact's number, and does nothing when the fact is absent (unknown stays unknown).
 */
import type { UpcomingDate } from './venue-clock'

/** Spoken name → venue-clock occasion name. Longest first so "Christmas Eve" never reads as "Christmas". */
const ALIASES: Array<[RegExp, string]> = [
  [/christmas eve|xmas eve/y, 'Christmas Eve'],
  [/christmas day|xmas day/y, 'Christmas Day'],
  [/boxing day/y, 'Boxing Day'],
  [/new year['’]?s eve|nye\b/y, "New Year's Eve"],
  [/new year['’]?s day|new year['’]?s|new year\b/y, "New Year's Day"],
  [/christmas|xmas/y, 'Christmas Day'],
]
const NAME_START = /\b(?=christmas|xmas|boxing day|new year|nye\b)/gi

const WORD_NUM: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
}
const COUNT_RE = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen)\s+(days?)\b/gi

/** How far (chars, same sentence) a count may sit from the name it is about. */
const WINDOW = 45

export interface DayCountCorrection { name: string; said: number; fact: number }

/** Pull venue_clock.upcoming_dates back out of a JSON context string (the council's groundTruth). */
export function upcomingDatesFromContext(ctx: string | null | undefined): UpcomingDate[] {
  if (!ctx) return []
  const out: UpcomingDate[] = []
  const seen = new Set<string>()
  const re = /\{"name":"([^"]+)","date":"(\d{4}-\d{2}-\d{2})","days_until":(\d+)\}/g
  for (const m of ctx.matchAll(re)) {
    if (seen.has(m[1])) continue
    seen.add(m[1])
    out.push({ name: m[1], date: m[2], days_until: Number(m[3]) })
  }
  return out
}

function namesIn(text: string): Array<{ at: number; end: number; name: string }> {
  const out: Array<{ at: number; end: number; name: string }> = []
  const lower = text.toLowerCase()
  for (const m of lower.matchAll(NAME_START)) {
    const at = m.index ?? 0
    for (const [re, name] of ALIASES) {
      re.lastIndex = at
      const hit = re.exec(lower)
      if (hit) { out.push({ at, end: at + hit[0].length, name }); break }
    }
  }
  return out
}

/** Rewrite mismatched day counts to the fact. Unknown names, or no facts, leave the text alone. */
export function reconcileDayCounts(text: string, upcoming: UpcomingDate[]): { text: string; corrections: DayCountCorrection[] } {
  const corrections: DayCountCorrection[] = []
  if (!text || upcoming.length === 0) return { text, corrections }
  const fact = new Map<string, number>()
  for (const u of upcoming) if (!fact.has(u.name) || (fact.get(u.name) as number) > u.days_until) fact.set(u.name, u.days_until)
  const names = namesIn(text)
  if (names.length === 0) return { text, corrections }

  const out = text.replace(COUNT_RE, (whole, num: string, _unit: string, offset: number) => {
    const said = /^\d+$/.test(num) ? Number(num) : WORD_NUM[num.toLowerCase()]
    // nearest name in the same sentence, either side, within WINDOW
    let best: { name: string; dist: number } | null = null
    for (const n of names) {
      const between = n.at >= offset + whole.length
        ? text.slice(offset + whole.length, n.at)
        : n.end <= offset ? text.slice(n.end, offset) : null
      if (between == null || between.length > WINDOW || /[.!?\n]/.test(between)) continue
      if (!best || between.length < best.dist) best = { name: n.name, dist: between.length }
    }
    if (!best) return whole
    const f = fact.get(best.name)
    if (f == null || f === said || f < 1) return whole
    corrections.push({ name: best.name, said, fact: f })
    return `${f} ${f === 1 ? 'day' : 'days'}`
  })
  return { text: out, corrections }
}
