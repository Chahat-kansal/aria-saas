/**
 * MS-WATCH (M129, M130) — what has changed at the till over weeks: discounts given by hand, cancelled sales, refunds and the drawer opened with no sale, for every
 * 100 sales. The last 4 weeks beside the 8 before them, for one person and for the whole shop. Plain counts with the sales behind them: no score, no ranking, no
 * guess at why, and nothing is done about any of it. It sits beside till-fraud-watch.ts (one day) and drawer-detective.ts (one count). Pure.
 *
 * Said only when there is enough to say it: enough sales on both sides, at least MIN_TIMES, at least half as much again, and a difference that chance alone would
 * make less than once in a thousand (the exact binomial test on the two counts). Everything else is left out, and who has too few sales is said.
 */
export type Kind = 'discount' | 'big_discount' | 'void' | 'refund' | 'no_sale'
export const RECENT_DAYS = 28, PAST_DAYS = 56, BIG_PCT = 30
export const MIN_RECENT = 80, MIN_PAST = 160, MIN_TIMES = 6, MIN_RATIO = 1.5, CHANCE = 0.001
const DAY = 86_400_000

export interface WeekSale { id: string; number: string | null; at: string; /** pos_users id. null = the sale does not say who. */ person: string | null; total: number; /** Taken off by hand, in dollars. Promotions and rewards are not here. */ off: number; /** The biggest percent off any line. */ pct: number }
/** Something the till wrote down by itself when it was done. */
export interface WeekAct { kind: 'void' | 'refund' | 'no_sale'; at: string; person: string | null; sale_id: string | null; number: string | null; amount: number | null; note: string | null }
export interface Behind { sale_id: string | null; at: string; text: string }
export interface Side { times: number; sales: number; /** For every 100 sales. */ per100: number }
export interface Fact {
  /** One person, or null for the whole shop. */ person: string | null; name: string; kind: Kind; head: string; lines: string[]
  recent: Side; own_past: Side | null; shop_past: Side | null
  /** For every 100 sales, oldest week first. null = too few sales that week to say. */ weeks: Array<number | null>
  dollars: number | null; behind: Behind[]; more: number
}
export interface WeeksAnswer { facts: Fact[]; /** Said on the page: who or what could not be compared. */ not_enough: string[]; recent_sales: number; past_sales: number }

const money = (n: number) => '$' + (Math.round(n * 100) / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const stamp = (iso: string, tz: string) => new Date(iso).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz }).replace(', ', ' at ')
const r1 = (n: number) => Math.round(n * 10) / 10
const side = (times: number, sales: number): Side => ({ times, sales, per100: sales ? r1(times / sales * 100) : 0 })
/** How likely chance alone is to put `a` or more of the `a + b` on the side with `sa` of the `sa + sb` sales. */
export function chance(a: number, sa: number, b: number, sb: number): number {
  const n = a + b, p = sa / (sa + sb); if (!n || !(p > 0 && p < 1)) return 1
  let sum = 0, log = n * Math.log(1 - p) // the log of the chance of exactly k, from k = 0
  for (let k = 0; k <= n; k++) { if (k >= a) sum += Math.exp(log); log += Math.log((n - k) / (k + 1)) + Math.log(p / (1 - p)) }
  return Math.min(1, sum)
}
const higher = (now: Side, was: Side | null, needPast: number) => !!was && was.sales >= needPast && now.times / now.sales >= MIN_RATIO * (was.times / was.sales) && chance(now.times, now.sales, was.times, was.sales) < CHANCE
/** "Maya: sales cancelled 14 times in 320 sales". */
const SAYS: Record<Kind, string> = { discount: 'discounts given by hand', big_discount: `discounts of ${BIG_PCT}% or more`, void: 'sales cancelled', refund: 'refunds', no_sale: 'drawer opened without a sale' }

export interface WeeksInput { now: number; sales: WeekSale[]; acts: WeekAct[]; names: Record<string, string>; /** When the till first wrote this down. Nothing before it can be compared. null = never. */ since: Record<'void' | 'refund' | 'no_sale', number | null>; tz: string }
export function weeksFacts(x: WeeksInput): WeeksAnswer {
  const cut = x.now - RECENT_DAYS * DAY, start = cut - PAST_DAYS * DAY, t = (s: string) => Date.parse(s)
  const sales = x.sales.filter(s => t(s.at) >= start && t(s.at) <= x.now), byId = new Map(sales.map(s => [s.id, s]))
  type One = { at: number; person: string | null; dollars: number | null; behind: Behind }
  const when = (at: string) => stamp(at, x.tz), sale = (n: string | null) => (n ? `Sale ${n}` : 'A sale with no number')
  const all: Record<Kind, One[]> = { discount: [], big_discount: [], void: [], refund: [], no_sale: [] }
  for (const s of sales) if (s.off > 0) {
    const one: One = { at: t(s.at), person: s.person, dollars: s.off, behind: { sale_id: s.id, at: s.at, text: `${sale(s.number)}, ${when(s.at)}: ${money(s.off)} off, ${money(s.total)} paid` } }
    all.discount.push(one); if (s.pct >= BIG_PCT) all.big_discount.push(one)
  }
  for (const a of x.acts) {
    if (t(a.at) < start || t(a.at) > x.now) continue
    const what = a.kind === 'no_sale' ? 'Drawer opened' : sale(a.number ?? (a.sale_id ? byId.get(a.sale_id)?.number ?? null : null))
    all[a.kind].push({ at: t(a.at), person: a.person, dollars: a.kind === 'no_sale' ? null : a.amount, behind: { sale_id: a.sale_id, at: a.at, text: `${what}, ${when(a.at)}${a.amount !== null && a.kind !== 'no_sale' ? `: ${money(Math.abs(a.amount))}` : ''}${a.note ? `. Reason given: ${a.note.slice(0, 80)}` : ''}` } })
  }
  const count = (rows: Array<{ at: number; person: string | null }>, from: number, to: number, who: string | null | undefined) => { let n = 0; for (const r of rows) if (r.at >= from && r.at < to && (who === undefined || r.person === who)) n++; return n }
  const sold = sales.map(s => ({ at: t(s.at), person: s.person })), facts: Fact[] = [], few = new Map<string, number>(), short = new Set<string>()
  const people = [...new Set(sold.map(s => s.person).filter((p): p is string => !!p))]
  for (const kind of Object.keys(all) as Kind[]) {
    const logged = kind === 'discount' || kind === 'big_discount' ? start : x.since[kind], from = logged === null ? cut : Math.min(cut, Math.max(start, logged)), rows = all[kind]
    const shopPast = side(count(rows, from, cut, undefined), count(sold, from, cut, undefined))
    for (const who of [undefined, ...people]) {
      const recent = side(count(rows, cut, x.now + 1, who), count(sold, cut, x.now + 1, who))
      if (who !== undefined && recent.sales < MIN_RECENT) { if (recent.sales) few.set(who, recent.sales); continue }
      if (recent.times < MIN_TIMES) continue
      const own = who === undefined ? null : side(count(rows, from, cut, who), count(sold, from, cut, who))
      if (recent.sales < MIN_RECENT || shopPast.sales < MIN_PAST) { if (who === undefined && logged !== null) short.add(SAYS[kind]); continue }
      const upOwn = higher(recent, own, MIN_PAST), upShop = higher(recent, shopPast, MIN_PAST)
      if (!(upOwn || upShop)) continue
      // With only one person on the till, the shop's figure is theirs: said once.
      if (who === undefined && people.length === 1 && count(rows, cut, x.now + 1, people[0]) === recent.times) continue
      const mine = rows.filter(r => r.at >= cut && r.at <= x.now && (who === undefined || r.person === who)).sort((a, b) => b.at - a.at), name = who === undefined ? 'The whole shop' : x.names[who] ?? 'Someone with no name on file'
      const past = (s: Side) => `${s.per100} for every 100 sales (${s.times} in ${s.sales})`, since = from > start ? `Since ${when(new Date(from).toISOString()).split(' at ')[0]}, when the till began to write this down, and before the last 4 weeks` : 'In the 8 weeks before'
      const weeks: Array<number | null> = []; for (let a = start; a < x.now; a += 7 * DAY) { const n = count(sold, a, a + 7 * DAY, who); weeks.push(n < 20 || a + 7 * DAY <= from ? null : r1(count(rows, a, a + 7 * DAY, who) / n * 100)) }
      let dollars = 0, priced = false; for (const m of mine) if (m.dollars !== null) { dollars += Math.abs(m.dollars); priced = true }
      facts.push({
        person: who ?? null, name, kind, recent, own_past: own && own.sales >= MIN_PAST ? own : null, shop_past: shopPast, weeks, dollars: priced ? Math.round(dollars * 100) / 100 : null,
        head: `${name}: ${SAYS[kind]}, ${recent.times} times in ${recent.sales} sales`,
        lines: [`In the last 4 weeks: ${recent.per100} for every 100 sales${priced ? `, ${money(dollars)} in all` : ''}.`,
          ...(own ? [own.sales >= MIN_PAST ? `${since}: ${past(own)} for the same person.` : `There are too few earlier sales by the same person to compare with (${own.sales}).`] : []),
          `${since}: ${past(shopPast)} for the whole shop.`],
        behind: mine.slice(0, 20).map(m => m.behind), more: Math.max(0, mine.length - 20),
      })
    }
  }
  const over = (k: Kind) => facts.filter(f => f.kind === k)
  // The big discounts are some of the discounts: when both are up for one person, the big ones say it better.
  const kept = facts.filter(f => !(f.kind === 'discount' && over('big_discount').some(b => b.person === f.person)))
  const not_enough = [...(few.size ? [`Too few sales in the last 4 weeks to say anything: ${[...few].map(([p, n]) => `${x.names[p] ?? 'no name on file'} (${n})`).join(', ')}.`] : []), ...(short.size ? [`Not enough earlier sales to compare yet: ${[...short].join(', ')}.`] : [])]
  return { facts: kept.sort((a, b) => Number(!!a.person) - Number(!!b.person) || a.name.localeCompare(b.name)), not_enough, recent_sales: count(sold, cut, x.now + 1, undefined), past_sales: count(sold, start, cut, undefined) }
}
