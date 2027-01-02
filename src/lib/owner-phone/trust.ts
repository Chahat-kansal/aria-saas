/**
 * ARIA-PHONE-9 — TRUST THAT GROWS, AND SHRINKS. Pure.
 *
 * She asks before a button that finishes something (pilot.ts). After he has said yes to the SAME button on the same page three times she offers to
 * stop asking; one no puts it back to nothing. This only ever shortens a job he himself asked for: nothing here lets her start one
 * (founder rule, 17 Dec 2026: Aria does nothing by herself).
 *
 * What can never be trusted this way, however often he says yes: money, orders and pay, deleting, passwords, anything that reaches customers
 * or a number of people at once, other websites, and answering what is waiting in Decisions.
 */
export const LEVELS_OF_ROPE = ['look', 'careful', 'usual'] as const
export type Rope = (typeof LEVELS_OF_ROPE)[number]
export const ROPE_WORDS: Record<Rope, { title: string; sub: string }> = {
  look: { title: 'Look only', sub: 'She opens pages and reads them. She changes nothing' },
  careful: { title: 'Ask at every button', sub: 'She asks before each one she presses' },
  usual: { title: 'Ask when it matters', sub: 'She gets on with it, and asks before anything that sends, books or finishes' },
}
export const isRope = (v: unknown): v is Rope => (LEVELS_OF_ROPE as readonly unknown[]).includes(v)
/** How many times yes before she offers. */
export const ENOUGH = 3

const NEVER = /\b(pay|payout|payroll|payslip|refund|charge|top\s?up|withdraw|deposit|buy|purchase|order|orders|invoice|bill|bills|quote|subscribe|upgrade|transfer|price|prices|delete|erase|wipe|void|remove|cancel|decline|reject|deactivate|close\s+account|log\s?out|sign\s?out|customer|customers|everyone|all|subscribers?|members?|guests?|campaign|broadcast|sms|text|email|e-mail|whatsapp|call|post|launch|go\s+live|send|password|permission|permissions|owner)\b|[$%€£\d]/i
const NEVER_PAGE = /^\/(?:owner\/[^/]+\/(?:decisions|money|dispute|autopilot)|dashboard\/(?:billing|bas|cash|finance|financing|payroll|approvals|inbox|marketing|winback|reviews|social|community|website-chat|churn|customers|gift-cards|loyalty|orders|suppliers|supplier-import|reorder|invoices|wholesale|quote-builder|dynamic-pricing|timed-prices|promotions|xero|integrations|import-data|staff\/(?:payroll|permissions|pos-users|timesheets|pay)|settings\/(?:connections|capabilities|security|billing|privacy)))/
/** One kind of press: this button on this page. Null when it may never be trusted. Names of things in the address are left out, so "publish" counts for every week. */
export function trustKey(at: string, words: string): string | null {
  const w = words.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim()
  if (!w || w.length > 40 || NEVER.test(w)) return null
  let p = ''; try { const u = new URL(at, 'https://aria.invalid'); p = u.pathname } catch { return null }
  if (!/^\/(dashboard|owner)(\/|$)/.test(p) || NEVER_PAGE.test(p)) return null
  return p.replace(/^\/owner\/[^/]+/, '/owner').split('/').filter(s => s && !/\d/.test(s)).join('/') + '|' + w
}
export interface Trusted { key: string; label: string; n: number; always: boolean }
export const trustLabel = (key: string) => { const [p, w] = key.split('|'), last = p.split('/').at(-1)!.replace(/-/g, ' '); return w.charAt(0).toUpperCase() + w.slice(1) + (last && last !== 'dashboard' && last !== 'owner' ? ', in ' + last : '') }
/** A yes counts up. A no starts again from nothing, and takes back what was given. */
export function answered(list: Trusted[], key: string, yes: boolean): Trusted[] {
  const was = list.find(t => t.key === key), rest = list.filter(t => t.key !== key)
  return yes ? [{ key, label: trustLabel(key), n: Math.min(999, (was?.n ?? 0) + 1), always: was?.always ?? false }, ...rest].slice(0, 60) : rest
}
/** Only what has earned it can be switched on. Off is always possible. */
export const giveTrust = (list: Trusted[], key: string, on: boolean): Trusted[] | null => { const t = list.find(x => x.key === key); return !t || (on && t.n < ENOUGH) ? null : list.map(x => (x.key === key ? { ...x, always: on } : x)) }
export function readTrust(v: unknown): Trusted[] {
  return (Array.isArray(v) ? v : []).flatMap(x => { const t = x as Partial<Trusted> | null, [p, w] = String(t?.key ?? '').split('|'); return t && typeof t.key === 'string' && w && trustKey('/' + p.replace(/^owner/, 'owner/x'), w) === t.key && Number.isInteger(t.n) && Number(t.n) > 0 ? [{ key: t.key, label: trustLabel(t.key), n: Number(t.n), always: t.always === true && Number(t.n) >= ENOUGH }] : [] }).slice(0, 60)
}
