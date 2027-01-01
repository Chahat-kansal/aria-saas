/**
 * M34 — closing the day: which steps there are, what is left on each, and the words on the page the owner reads. Pure.
 * Each step does its thing through the same code as the page it belongs to (close-day-server.ts). The till keeps what was done
 * (register-outbox.ts), so the whole walk works with no signal.
 */
export type StepKey = 'drawer' | 'tables' | 'orders' | 'clock' | 'waste' | 'temps' | 'prep'
/** What the shop looks like now. A part that is null could not be read: that is never shown as "nothing left". */
export interface DayNow {
  at: string; today: string; tomorrow: string
  tables: Array<{ id: string; label: string; left: number }> | null
  parked: Array<{ id: string; label: string; total: number }> | null
  orders: Array<{ id: string; label: string; status: string }> | null
  on: Array<{ id: string; name: string; since: string }> | null
  waste: { count: number } | null
  /** `kept` = this shop writes temperatures down. */
  temps: { kept: boolean; places: Array<{ name: string; limit: number | null; today: boolean }> } | null
  prep: { kept: boolean; items: Array<{ product_id: string; name: string; qty: number }> } | null
}
/** What was done on this walk, on this till. */
export interface Walk {
  counted: number | null; done: StepKey[]; skipped: Partial<Record<StepKey, string>>
  /** Ids handled here, so a list read earlier does not show them again. */
  handled: string[]
  clocked: string[]; collected: string[]
  waste: Array<{ name: string; qty: number; why: string }>
  temps: Array<{ place: string; reading: number; limit: number | null }>
  prep: Array<{ product_id: string; name: string; qty: number }>
}
export const newWalk = (): Walk => ({ counted: null, done: [], skipped: {}, handled: [], clocked: [], collected: [], waste: [], temps: [], prep: [] })
export const TITLES: Record<StepKey, string> = { drawer: 'Count the drawer', tables: 'Open tables and parked bills', orders: 'Orders not collected', clock: 'People still clocked in', waste: 'Waste to record', temps: 'Fridge temperatures', prep: 'Prep for tomorrow' }
export const WASTE_WHY: Record<string, string> = { spoilage: 'Went off', expired: 'Out of date', prep_error: 'Made wrong', breakage: 'Dropped or broken', over_portion: 'Made too much', damaged: 'Damaged', other: 'Something else' }
export const money = (n: number) => `A$${(Math.round((Number(n) || 0) * 100) / 100).toFixed(2)}`
/** A list from an earlier day says nothing about tonight. */
export const fresh = (day: DayNow | null, today: string): DayNow | null => (day && day.today === today ? day : null)

export type State = 'todo' | 'done' | 'skipped' | 'clear'
export interface Step { key: StepKey; title: string; state: State; /** null = could not be checked. */ left: number | null }
const notYet = <T extends { id: string }>(list: T[] | null | undefined, w: Walk) => (list ? list.filter(x => !w.handled.includes(x.id)) : null)
export const leftOf = {
  tables: (d: DayNow | null, w: Walk) => notYet(d?.tables, w), parked: (d: DayNow | null, w: Walk) => notYet(d?.parked, w),
  orders: (d: DayNow | null, w: Walk) => notYet(d?.orders, w), on: (d: DayNow | null, w: Walk) => notYet(d?.on, w),
  temps: (d: DayNow | null, w: Walk) => (d?.temps ? d.temps.places.filter(p => !p.today && !w.temps.some(t => t.place === p.name)) : null),
}
export function stepsFor(d: DayNow | null, w: Walk): Step[] {
  const sum = (a: unknown[] | null, b: unknown[] | null) => (a && b ? a.length + b.length : null)
  const left: Record<StepKey, number | null> = {
    drawer: w.counted === null ? 1 : 0, tables: sum(leftOf.tables(d, w), leftOf.parked(d, w)), orders: leftOf.orders(d, w)?.length ?? null, clock: leftOf.on(d, w)?.length ?? null,
    waste: 1, temps: leftOf.temps(d, w)?.length ?? null, prep: 1,
  }
  // Temperatures and prep are asked of a shop that keeps them. Not known (never read on this till) = asked too, and it can be skipped.
  const keys = (Object.keys(TITLES) as StepKey[]).filter(k => (k === 'temps' ? d?.temps?.kept !== false : k === 'prep' ? d?.prep?.kept !== false : true))
  const byHand: StepKey[] = ['drawer', 'waste', 'prep'] // nobody can tell from a list that these are finished
  return keys.map(key => ({ key, title: TITLES[key], left: left[key], state: w.skipped[key] !== undefined ? 'skipped' : w.done.includes(key) && left[key] !== null && (byHand.includes(key) ? key !== 'drawer' || left.drawer === 0 : left[key] === 0) ? 'done' : w.done.includes(key) && left[key] === null ? 'done' : !byHand.includes(key) && left[key] === 0 ? 'clear' : 'todo' }))
}
export const allAnswered = (steps: Step[]) => steps.every(s => s.state !== 'todo')

export interface ReportLine { title: string; text: string; /** Somebody should look at this. */ look: boolean }
export interface DayReport { at: string; by: string | null; session_id: string; register_closed: boolean; counted: number | null; float: number; with_signal: boolean; lines: ReportLine[] }
const names = (l: string[]) => (l.length > 6 ? `${l.slice(0, 6).join(', ')} and ${l.length - 6} more` : l.join(', '))
/** The page at the end. It says only what was done, what was left and why. */
export function reportLines(d: DayNow | null, w: Walk, float: number): ReportLine[] {
  const open = [...(leftOf.tables(d, w) ?? []).map(t => `${t.label} ${money(t.left)}`), ...(leftOf.parked(d, w) ?? []).map(t => `${t.label} ${money(t.total)}`)], on = leftOf.on(d, w) ?? [], orders = leftOf.orders(d, w) ?? [], temps = leftOf.temps(d, w) ?? []
  return stepsFor(d, w).map(s => {
    const hot = w.temps.filter(t => t.limit !== null && t.reading > t.limit)
    const did: Record<StepKey, string> = {
      drawer: w.counted === null ? '' : `${money(w.counted)} counted, with the ${money(float)} float.`,
      tables: s.left === null ? 'This till could not read the list. Staff said they looked.' : 'Nothing left open.',
      orders: [w.collected.length ? `Given out at closing: ${names(w.collected)}.` : '', s.left === null ? 'This till could not read the list. Staff said they looked.' : 'None left.'].filter(Boolean).join(' '),
      clock: [w.clocked.length ? `Clocked out at closing: ${names(w.clocked)}.` : '', s.left === null ? 'This till could not read the list. Staff said they looked.' : 'Nobody is still clocked in.'].filter(Boolean).join(' '),
      waste: [w.waste.length ? `Recorded: ${names(w.waste.map(x => `${x.qty} ${x.name}, ${(WASTE_WHY[x.why] ?? x.why).toLowerCase()}`))}.` : 'Nothing more to record.', d?.waste && d.waste.count > 0 ? `${d.waste.count} recorded earlier in the day.` : ''].filter(Boolean).join(' '),
      temps: w.temps.length ? `${w.temps.map(t => `${t.place} ${t.reading}°C${t.limit !== null && t.reading > t.limit ? `, above its ${t.limit}°C limit` : ''}`).join('; ')}.` : 'Written down earlier today.',
      prep: w.prep.length || d?.prep?.items.length ? `${names([...new Map([...(d?.prep?.items ?? []), ...w.prep].map(p => [p.product_id, p])).values()].map(p => `${p.qty} ${p.name}`))}.` : 'Nothing planned.',
    }
    const still: Partial<Record<StepKey, string>> = { tables: open.length ? `Still open: ${names(open)}.` : '', orders: orders.length ? `Still here: ${names(orders.map(o => o.label))}.` : '', clock: on.length ? `Still clocked in: ${names(on.map(o => o.name))}.` : '', temps: temps.length ? `Not written down: ${names(temps.map(t => t.name))}.` : '' }
    if (s.state === 'skipped') {
      const some = s.key === 'clock' && w.clocked.length ? `Clocked out: ${names(w.clocked)}. ` : s.key === 'orders' && w.collected.length ? `Given out: ${names(w.collected)}. ` : s.key === 'temps' && w.temps.length ? did.temps + ' ' : s.key === 'waste' && w.waste.length ? did.waste + ' ' : s.key === 'prep' && w.prep.length ? did.prep + ' ' : ''
      return { title: s.title, text: `${some}Skipped: ${w.skipped[s.key]}.${still[s.key] ? ' ' + still[s.key] : ''}`.replace(/\.\.(\s|$)/, '.$1'), look: true }
    }
    return { title: s.title, text: did[s.key], look: s.left === null || (s.key === 'temps' && hot.length > 0) }
  })
}
export const ACTS = ['closing_clock_out', 'closing_collected', 'closing_waste', 'closing_temp', 'closing_prep'] as const
export type Act = (typeof ACTS)[number]
