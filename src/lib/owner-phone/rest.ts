/** ARIA-PHONE-7 — Clock off: may the owner put the phone down, and what wakes them. Pure rules. What could not be checked is said, and never counted as fine. */
export type CheckState = 'ok' | 'later' | 'look' | 'unknown'
export interface Check { id: string; title: string; state: CheckState; line: string; href?: string; go?: string }
export interface Verdict { kind: 'clear' | 'look' | 'unsure'; title: string; line: string }
const list = (l: string[]) => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' or ' + l[l.length - 1])
export function verdict(checks: Check[], open: boolean | null): Verdict {
  const bad = checks.filter(c => c.state === 'unknown'), look = checks.filter(c => c.state === 'look')
  if (look.length) return { kind: 'look', title: look.length === 1 ? 'One thing first' : look.length + ' things first', line: bad.length ? 'And I could not check ' + list(bad.map(b => b.title.toLowerCase())) + '.' : 'Sort ' + (look.length === 1 ? 'it' : 'them') + ', or leave ' + (look.length === 1 ? 'it' : 'them') + ' and go.' }
  if (bad.length || !checks.length) return { kind: 'unsure', title: 'I can’t say yet', line: bad.length ? 'I could not check ' + list(bad.map(b => b.title.toLowerCase())) + '. The rest is fine.' : 'Nothing could be checked.' }
  return { kind: 'clear', title: 'You’re fine.', line: open ? 'The shop is running. Put the phone down.' : 'Everything is done. Go home.' }
}

/* ── what may wake the owner ── */
export const WAKES = ['order', 'late', 'quiet', 'open', 'refund'] as const
export type WakeKind = (typeof WAKES)[number]
export const WAKE_WORDS: Record<WakeKind, [string, string]> = {
  order: ['An online order nobody takes', 'Waiting 10 minutes or more'],
  late: ['Somebody doesn’t turn up', '20 minutes after their shift starts'],
  quiet: ['The till goes silent', 'No sale for an hour while you are open'],
  open: ['Something is left open', 'A till or a table, an hour after closing'],
  refund: ['A big refund', '$100 or more'],
}
export type WakeSet = Record<WakeKind, boolean>
export const ALL_ON: WakeSet = { order: true, late: true, quiet: true, open: true, refund: true }
export type Until = 'hours' | 'morning' | 'day'
export const UNTILS: [Until, string][] = [['hours', '3 hours'], ['morning', 'Until morning'], ['day', 'All tomorrow']]
export interface Woke { key: string; title: string; body: string; at: string }
export interface RestDoc { on: boolean; since: string | null; until: string | null; user_id: string | null; wake: WakeSet; /** Told already, or known when the owner clocked off. */ told: string[]; woke: Woke[]; /** Runs in a row in which the shop could not be read. */ blind: number }
const iso = (v: unknown) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null)
export function normaliseRest(raw: unknown): RestDoc {
  const r = (raw ?? {}) as Partial<RestDoc>, w = (r.wake ?? {}) as Partial<WakeSet>, since = iso(r.since), until = iso(r.until)
  return { on: r.on === true && !!since && !!until && typeof r.user_id === 'string', since, until, user_id: typeof r.user_id === 'string' ? r.user_id : null, wake: Object.fromEntries(WAKES.map(k => [k, w[k] !== false])) as WakeSet, told: Array.isArray(r.told) ? r.told.filter((x): x is string => typeof x === 'string').slice(-200) : [], woke: Array.isArray(r.woke) ? r.woke.filter(x => !!x && typeof x.key === 'string' && typeof x.title === 'string' && !!iso(x.at)).map(x => ({ key: x.key, title: x.title, body: String(x.body ?? ''), at: x.at })).slice(-30) : [], blind: Number.isInteger(r.blind) && r.blind! > 0 ? r.blind! : 0 }
}
/** Resting at this moment. A rest ends by itself, so nobody goes quiet for weeks because they forgot. */
export const resting = (d: RestDoc, now: number) => d.on && Date.parse(d.until ?? '') > now

/** What the shop looked like when it was read. */
export interface Facts {
  now: number
  /** Minutes since the shop opened, when it is open. null = shut, or the hours are not known. */
  open_for: number | null
  /** Minutes since today's closing time, when it has passed. */
  shut_for: number | null
  last_sale: number | null
  late: { id: string; name: string; minutes: number }[]; orders: { id: string; number: string | null; minutes: number }[]
  tills: string[]; bills: string[]; refunds: { id: string; amount: number }[]; day: string
}
const mins = (n: number) => (n < 60 ? n + ' minutes' : Math.floor(n / 60) === 1 && n % 60 < 5 ? 'an hour' : Math.floor(n / 60) + ' h' + (n % 60 ? ' ' + (n % 60) + ' min' : ''))
/** Everything that would wake the owner now. Each has its own key, so one thing wakes them once. */
export function wakesIn(f: Facts, set: WakeSet, since: number): Omit<Woke, 'at'>[] {
  const out: Omit<Woke, 'at'>[] = []
  if (set.order) for (const o of f.orders) if (o.minutes >= 10) out.push({ key: 'order:' + o.id, title: 'An online order is waiting', body: (o.number ? 'Order ' + o.number : 'It') + ' has waited ' + mins(o.minutes) + ' and nobody has taken it.' })
  if (set.late) for (const l of f.late) if (l.minutes >= 20) out.push({ key: 'late:' + l.id + ':' + f.day, title: l.name + ' has not turned up', body: 'The shift started ' + mins(l.minutes) + ' ago and nobody has clocked in for it.' })
  // counted from the latest of: the last sale, opening, and when the owner clocked off
  if (set.quiet && f.open_for !== null) { const n = Math.floor(Math.min(f.open_for, (f.now - Math.max(f.last_sale ?? 0, since)) / 60_000)); if (n >= 60) out.push({ key: 'quiet:' + (f.last_sale ?? f.day), title: 'The till has gone silent', body: 'No sale for ' + mins(n) + ', and you are open.' }) }
  if (set.open && f.shut_for !== null && f.shut_for >= 60) for (const [l, one, many] of [[f.tills, 'A till is', 'tills are'], [f.bills, 'A table’s bill is', 'table bills are']] as const) if (l.length) out.push({ key: one + l.slice().sort().join(), title: (l.length === 1 ? one : l.length + ' ' + many) + ' still open', body: 'You closed ' + mins(f.shut_for) + ' ago.' })
  if (set.refund) for (const r of f.refunds) if (r.amount >= 100) out.push({ key: 'refund:' + r.id, title: 'A refund of $' + r.amount.toFixed(2), body: 'It was given back just now at the till.' })
  return out
}
export const BLIND_AFTER = 3
export const BLIND = (since: string): Omit<Woke, 'at'> => ({ key: 'blind:' + since, title: 'I can’t see the shop', body: 'I have not been able to check it for about 15 minutes, so I can’t tell you it is fine.' })
/** "3 h 12 min". */
export const howLong = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 1 ? 'less than a minute' : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '') }
