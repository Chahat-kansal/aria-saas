/**
 * STEAL-1 P2 — which reward the venue ALREADY has, in which of its OWN quiet windows, what each one
 * costs, and what result would pay for it. PURE. No model call and no predicted uplift: Aria does not
 * know what a reward will bring in, so it says what it would have to bring in.
 */
import { addDaysYmd, businessToday, formatAuDate, toAESTHourStart, toAESTWallClock } from '@/lib/date-au'

export const WINDOW_DAYS = 56
export const BLOCK_HOURS = 2
export const MIN_SALES = 100
export const MIN_DATES = 4
export const MAX_SILENT_DAYS = 7
/** A window is quiet at 60% of the venue's usual pace or less... */
const QUIET_SHARE = 0.6
/** ...and only if it was below the usual pace on at least this share of its dates. */
const CONSISTENT_SHARE = 0.75
const MAX_PROPOSALS = 3
const MIN_MARGIN_SALES = 30
const MIN_MARGIN_COVERAGE = 0.8

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export interface SaleAt { created_at: string }
export interface QuietWindow { dow: number; start: number; end: number; usual_sales: number; venue_usual: number; dates: number }

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)] }
export const hourLabel = (h: number) => (h % 12 === 0 ? 12 : h % 12) + (h % 24 < 12 ? 'am' : 'pm')
export const windowLabel = (w: { dow: number; start: number; end: number }) => DAYS[w.dow] + ' ' + hourLabel(w.start) + ' to ' + hourLabel(w.end)

export function findQuietWindows(
  sales: SaleAt[], tz: string | null | undefined, now: Date,
): { ok: true; windows: QuietWindow[] } | { ok: false; reason: string } {
  if (sales.length === 0) return { ok: false, reason: 'There are no completed sales in the last ' + WINDOW_DAYS + ' days, so there is no pattern to read. Nothing is proposed.' }
  const today = businessToday(tz, now)
  let lastSale = sales[0].created_at
  // date -> hour -> sales
  const byDate = new Map<string, Map<number, number>>()
  for (const s of sales) {
    if (s.created_at > lastSale) lastSale = s.created_at
    const wall = toAESTWallClock(s.created_at, tz)
    const ymd = wall.toISOString().slice(0, 10)
    if (ymd === today) continue // a part day would look quiet
    const hours = byDate.get(ymd) ?? new Map<number, number>()
    hours.set(wall.getUTCHours(), (hours.get(wall.getUTCHours()) ?? 0) + 1)
    byDate.set(ymd, hours)
  }
  if (now.getTime() - new Date(lastSale).getTime() > MAX_SILENT_DAYS * 86_400_000) {
    return { ok: false, reason: 'The last completed sale was on ' + formatAuDate(businessToday(tz, new Date(lastSale))) + ', so there is no recent trading to read. Nothing is proposed.' }
  }
  if (sales.length < MIN_SALES) {
    return { ok: false, reason: 'Only ' + sales.length + ' completed sales in the last ' + WINDOW_DAYS + ' days. Aria needs at least ' + MIN_SALES + ' to tell a quiet time from chance. Nothing is proposed.' }
  }

  const blocks: Array<{ dow: number; start: number; counts: number[] }> = []
  for (let dow = 0; dow < 7; dow++) {
    const dates = Array.from(byDate).filter(([d]) => new Date(d + 'T00:00:00Z').getUTCDay() === dow).map(([, hours]) => hours)
    if (dates.length < MIN_DATES) continue
    // The venue's real trading hours for this weekday: the middle first and last sale, not the extremes.
    const open = median(dates.map(h => Math.min(...Array.from(h.keys()))))
    const close = median(dates.map(h => Math.max(...Array.from(h.keys())))) + 1
    for (let start = open; start + BLOCK_HOURS <= close; start += BLOCK_HOURS) {
      blocks.push({ dow, start, counts: dates.map(h => { let n = 0; for (let i = 0; i < BLOCK_HOURS; i++) n += h.get(start + i) ?? 0; return n }) })
    }
  }
  const all = blocks.flatMap(b => b.counts)
  if (all.length === 0) return { ok: false, reason: 'No weekday has traded on ' + MIN_DATES + ' or more dates in the last ' + WINDOW_DAYS + ' days, so quiet times cannot be compared. Nothing is proposed.' }
  const mean = (xs: number[]) => { let t = 0; for (const x of xs) t += x; return t / xs.length }
  const usual = mean(all)
  const windows = blocks
    .map(b => ({ dow: b.dow, start: b.start, end: b.start + BLOCK_HOURS, usual_sales: mean(b.counts), venue_usual: usual, dates: b.counts.length, below: b.counts.filter(c => c < usual).length / b.counts.length }))
    .filter(b => b.usual_sales <= usual * QUIET_SHARE && b.below >= CONSISTENT_SHARE)
    .sort((a, b) => a.usual_sales - b.usual_sales || a.dow - b.dow || a.start - b.start)
    .map(({ below: _below, ...w }) => w)
  return { ok: true, windows }
}

/** What a typical completed sale leaves after GST and the cost of its items. Null = cannot be worked out. */
export function typicalMargin(sales: Array<{ total: number; tax: number | null; items: Array<{ qty: number; cost: number | null }> }>): { perSale: number; sales: number } | null {
  let sum = 0, usable = 0
  for (const s of sales) {
    if (s.tax === null || s.items.length === 0 || s.items.some(i => i.cost === null)) continue
    let cost = 0
    for (const i of s.items) cost += i.qty * (i.cost as number)
    sum += s.total - s.tax - cost
    usable++
  }
  if (usable < MIN_MARGIN_SALES || usable / sales.length < MIN_MARGIN_COVERAGE) return null
  return { perSale: sum / usable, sales: usable }
}

export interface RewardCandidate {
  source: 'reward' | 'offer'
  id: string
  name: string
  description: string | null
  image_url: string | null
  points: number | null
  /** Unit cost of the linked item; null when there is no linked item or its cost is not recorded. */
  cost: number | null
  cost_from: string
}

export interface RewardProposal {
  key: string
  window: QuietWindow
  when: string
  date: string
  starts_at: string
  ends_at: string
  reward: RewardCandidate
  why: string
  cost_text: string
  worth_it_text: string
  /** Extra sales needed for every 10 rewards given out; null = unknown. */
  extra_sales_per_10: number | null
}

const money = (n: number) => 'A$' + n.toFixed(2)
const round1 = (n: number) => String(Math.round(n * 10) / 10)

export function proposeRewards(input: {
  windows: QuietWindow[]; rewards: RewardCandidate[]; margin: { perSale: number; sales: number } | null
  tz: string | null | undefined; now: Date
}): RewardProposal[] {
  const { windows, margin, tz, now } = input
  // A reward whose cost is known comes first, cheapest first: the owner can judge it.
  const rewards = [...input.rewards].sort((a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity) || a.name.localeCompare(b.name))
  if (rewards.length === 0) return []
  const picked: QuietWindow[] = []
  for (const w of windows) if (picked.length < MAX_PROPOSALS && !picked.some(p => p.dow === w.dow)) picked.push(w)
  const today = businessToday(tz, now)
  const todayDow = new Date(today + 'T00:00:00Z').getUTCDay()
  return picked.map((w, i) => {
    const reward = rewards[i % rewards.length]
    const date = addDaysYmd(today, ((w.dow - todayDow + 7) % 7) || 7)
    const extra = reward.cost !== null && margin && margin.perSale > 0 ? Math.ceil((10 * reward.cost) / margin.perSale) : null
    return {
      key: [reward.source, reward.id, date, w.start].join(':'),
      window: w, when: windowLabel(w), date,
      starts_at: toAESTHourStart(date, w.start, tz), ends_at: toAESTHourStart(date, w.end, tz),
      reward,
      why: windowLabel(w) + ' usually has ' + round1(w.usual_sales) + ' sales. Your average two hours has ' + round1(w.venue_usual) + '. Based on ' + w.dates + ' ' + DAYS[w.dow] + 's.',
      cost_text: reward.cost !== null
        ? 'Each one costs you about ' + money(reward.cost) + ' (' + reward.cost_from + ').'
        : 'The cost of this one is unknown: ' + reward.cost_from + '.',
      worth_it_text: extra !== null && margin
        ? 'Worth repeating if every 10 given out come with at least ' + extra + ' extra ' + (extra === 1 ? 'sale' : 'sales') + '. A typical sale leaves about ' + money(margin.perSale) + ' after GST and item costs.'
        : reward.cost === null
          ? 'Aria cannot say what would pay for it until the cost is known.'
          : margin
            ? 'A typical sale does not cover its own item costs right now, so extra sales would not pay for it.'
            : 'Aria cannot say what would pay for it: too many of your sales include items with no recorded cost.',
      extra_sales_per_10: extra,
    }
  })
}
