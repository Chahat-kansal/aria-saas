/**
 * S3-2 — HOUSE RULES DRAFTED FROM WHAT THE TILL ALREADY SHOWS. Counted, never guessed by a model, and only when the count leaves little doubt. A draft is
 * a question: nothing is a rule until the owner says yes, in these words or their own. Pure. rule-drafts-load.ts reads and keeps.
 */
export interface RuleDraft { key: string; content: string; topic: string; /** What was counted. */ saw: string }
export const WEEKS = 8
export interface Shown { days: Array<{ date: string; revenue: number; transaction_count: number; by_hour: Record<number, number> }>; prices: number[]; lines: Array<{ category: string | null; odd: boolean }> }

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], dow = (d: string) => new Date(d + 'T12:00:00Z').getUTCDay()
const clock = (h: number) => `${h % 12 || 12} ${h % 24 < 12 ? 'am' : 'pm'}`
const money = (n: number) => '$' + n.toFixed(2)

export function draftRules(s: Shown, settled: ReadonlySet<string>): RuleDraft[] {
  const out: RuleDraft[] = [], by = new Map<number, Shown['days']>()
  for (const d of s.days) if (d.transaction_count > 0) by.set(dow(d.date), [...(by.get(dow(d.date)) ?? []), d])
  let open = 0; for (const l of by.values()) open += l.length

  if (open >= 21) {
    const avg = [...by].filter(([, l]) => l.length >= 4).map(([n, l]) => { let t = 0; for (const d of l) t += d.revenue; return { n, a: t / l.length, l } }).sort((a, b) => b.a - a.a)
    if (avg.length >= 3 && avg[0].a >= avg[1].a * 1.1) {
      const hours = new Map<number, number>(); for (const d of avg[0].l) for (const [h, v] of Object.entries(d.by_hour)) hours.set(Number(h), (hours.get(Number(h)) ?? 0) + v)
      const from = Array.from({ length: 22 }, (_, h) => ({ h, v: (hours.get(h) ?? 0) + (hours.get(h + 1) ?? 0) + (hours.get(h + 2) ?? 0) })).sort((a, b) => b.v - a.v || a.h - b.h)[0]
      if (from.v > 0) out.push({ key: 'peak', topic: 'hours', content: `${DAYS[avg[0].n]} ${clock(from.h)} to ${clock(from.h + 3)} is our busiest time.`, saw: `${DAYS[avg[0].n]}s took ${money(avg[0].a)} on average over ${avg[0].l.length} of them. Your next best day took ${money(avg[1].a)}.` })
    }
    const shut = DAYS.map((_, n) => n).filter(n => !by.has(n)), weeks = Math.max(...[...by.values()].map(l => l.length))
    if (weeks >= 6 && shut.length > 0 && shut.length <= 3) out.push({ key: 'shut:' + shut.join(''), topic: 'hours', content: `We are closed on ${shut.map(n => DAYS[n] + 's').join(' and ')}.`, saw: `Not one sale on ${shut.length === 1 ? 'that day' : 'those days'} in ${weeks} weeks.` })
  }

  const cents = s.prices.map(p => Math.round(p * 100)).filter(p => p > 0)
  if (cents.length >= 15) {
    const step = [100, 50, 10, 5].find(k => cents.filter(c => c % k === 0).length >= cents.length * 0.9), nines = cents.filter(c => c % 100 === 99 || c % 100 === 95).length
    if (nines >= cents.length * 0.9) out.push({ key: 'price:nines', topic: 'pricing', content: 'Our prices end in 95 or 99 cents.', saw: `${nines} of your ${cents.length} prices do.` })
    else if (step && step >= 10) { const n = cents.filter(c => c % step === 0).length; out.push({ key: 'price:' + step, topic: 'pricing', content: `We round prices to ${money(step / 100)}.`, saw: `${n} of your ${cents.length} prices are.` }) }
  }

  const cats = new Map<string, { n: number; odd: number }>(); let odd = 0
  for (const l of s.lines) { if (l.odd) odd++; const c = l.category?.trim(); if (!c) continue; const x = cats.get(c) ?? { n: 0, odd: 0 }; x.n++; if (l.odd) x.odd++; cats.set(c, x) }
  // Only worth saying in a shop that does discount.
  if (odd >= 20) { const c = [...cats].filter(([, x]) => x.n >= 100 && x.odd === 0).sort((a, b) => b[1].n - a[1].n)[0]; if (c) out.push({ key: 'never:' + c[0].toLowerCase(), topic: 'pricing', content: `We never discount ${c[0].toLowerCase()}.`, saw: `${c[1].n} sold in ${WEEKS} weeks and none discounted, while ${odd} other sales were.` }) }
  return out.filter(d => !settled.has(d.key))
}
