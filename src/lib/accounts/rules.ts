/**
 * MS-BOOK (M103) — a shop's own trade accounts, as sums. The ledger is pos_customer_transactions: one row for each thing that happened, never changed. What is owed is
 * always the rows added up. Plus = the customer owes more; minus = less. No interest and no fees, ever. Pure: the till uses it too.
 */
export interface Entry { id: string; customer_id: string; type: 'charge' | 'payment' | 'credit' | 'adjustment'; cents: number; what: string; sale_id: string | null; at: string }
export interface Account { on: boolean; limit_cents: number; /** Days to pay. null = the shop's usual. */ days: number | null }
export interface AccountsDoc { /** The owner lets managers change accounts, credits and corrections. */ managers: boolean; days: number; accounts: Record<string, Account> }
export const NO_ACCOUNTS: AccountsDoc = { managers: false, days: 30, accounts: {} }
const whole = (v: unknown, lo: number, hi: number, otherwise: number) => { const n = Math.round(Number(v)); return v !== null && v !== '' && Number.isFinite(n) && n >= lo && n <= hi ? n : otherwise }
export const MAX_LIMIT = 10_000_000
export function normaliseAccounts(raw: unknown): AccountsDoc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<AccountsDoc>, accounts: Record<string, Account> = {}
  for (const [id, a] of Object.entries(r.accounts && typeof r.accounts === 'object' ? r.accounts : {})) if (a && typeof a === 'object') accounts[id] = { on: a.on === true, limit_cents: whole(a.limit_cents, 0, MAX_LIMIT, 0), days: a.days == null ? null : whole(a.days, 0, 120, 30) }
  return { managers: r.managers === true, days: whole(r.days, 0, 120, 30), accounts }
}

export const money = (cents: number) => `${cents < 0 ? '-' : ''}A$${(Math.abs(cents) / 100).toFixed(2)}`
export function balanceOf(rows: Array<Pick<Entry, 'cents'>>): number { let n = 0; for (const r of rows) n += r.cents; return n }

export interface Open { id: string; what: string; at: string; due: string; left: number; late: number }
export interface Standing { owes: number; overdue: number; /** Days the oldest unpaid charge is past its date. */ late: number; open: Open[] }
const DAY = 86_400_000
/** What is still unpaid, oldest first. A refund comes off its own sale; every other payment or credit comes off the oldest. */
export function standing(rows: Entry[], days: number, now: number): Standing {
  const sorted = [...rows].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)), ups = sorted.filter(r => r.cents > 0).map(r => ({ r, left: r.cents }))
  let pool = 0
  for (const d of sorted) {
    if (d.cents >= 0) continue
    let n = -d.cents
    const own = d.sale_id ? ups.find(u => u.r.sale_id === d.sale_id) : undefined
    if (own) { const t = Math.min(own.left, n); own.left -= t; n -= t }
    pool += n
  }
  for (const u of ups) { const t = Math.min(u.left, pool); u.left -= t; pool -= t }
  const open = ups.filter(u => u.left > 0).map(({ r, left }) => { const due = Date.parse(r.at) + days * DAY; return { id: r.id, what: r.what, at: r.at, due: new Date(due).toISOString(), left, late: Math.max(0, Math.floor((now - due) / DAY)) } })
  let overdue = 0; for (const o of open) if (Date.parse(o.due) + DAY <= now) overdue += o.left
  return { owes: balanceOf(rows), overdue, late: open[0]?.late ?? 0, open }
}

/** What the till knows about one customer's account, and since when. */
export interface TillAccount { id: string; name: string; phone: string | null; limit_cents: number; owes_cents: number }
export interface TillAsk { /** What they would owe after this sale. */ after: number; left: number; over: number; asks: boolean; words: string; old: string | null }
export function ageWords(at: number, now: number): string {
  const m = Math.max(0, Math.round((now - at) / 60_000)); if (m < 1) return 'less than a minute ago'
  if (m < 60) return `${m} ${m === 1 ? 'minute' : 'minutes'} ago`
  const h = Math.floor(m / 60); if (h < 48) return `${h} ${h === 1 ? 'hour' : 'hours'} ago`
  return `${Math.floor(h / 24)} days ago`
}
/** `waiting` is what this till has put on the account and the server does not have yet. */
export function tillAsk(a: TillAccount, total_cents: number, waiting: number, at: number, live: boolean, now: number): TillAsk {
  const owes = a.owes_cents + waiting, after = owes + total_cents, over = Math.max(0, after - a.limit_cents)
  return {
    after, left: a.limit_cents - owes, over, asks: over > 0,
    words: over > 0 ? `This takes ${a.name} to ${money(after)}, which is ${money(over)} over their limit of ${money(a.limit_cents)}.` : `${a.name} owes ${money(owes)} now and ${money(after)} after this sale. Limit ${money(a.limit_cents)}.`,
    old: live ? null : `No connection. What they owe was last checked ${ageWords(at, now)}${waiting > 0 ? `, and includes ${money(waiting)} from this till since then` : ''}.`,
  }
}
