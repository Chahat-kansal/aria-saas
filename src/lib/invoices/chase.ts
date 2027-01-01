/**
 * MS-MONEY (M109) — chasing overdue invoices. Off until the owner has read every text and turned it on. Pure: what is due to go, to whom and when.
 * Times and how often follow the ACCC and ASIC debt collection guideline (April 2021, read 1 Jan 2027): weekdays 7:30 am to 9 pm, weekends 9 am to 9 pm, never on a
 * national public holiday, no more than three contacts a week. These are tighter: 9 am to 6 pm, Monday to Saturday, three days apart for one customer.
 */
import { createHash } from 'node:crypto'
import { addDaysYmd, formatAuDate, ymdDiffDays } from '@/lib/date-au'
import { dollars } from '@/lib/money/made'

export const FROM_HOUR = 9, TO_HOUR = 18, GAP_DAYS = 3, MAX_STEPS = 5, MAX_TEXT = 400
export const DEFAULT_DAYS = [3, 10, 21]
export const DEFAULT_TEXTS = [
  'Hi {name}, invoice {invoice} from {business} for {amount} was due on {due}. You can see it here: {link} If you have already paid, thank you, and please ignore this.',
  'Hi {name}, checking in on invoice {invoice} from {business} for {amount}, due {due}. {link} If something is not right with it, or you need more time, please let us know.',
  'Hi {name}, invoice {invoice} from {business} for {amount} is still open. It was due on {due}. {link} Please pay it when you can, or get in touch so we can agree on a plan.',
]
export interface ChaseSent { step: number; /** YYYY-MM-DD, the shop's date. */ on: string; by: 'sms' | 'email'; state: 'sending' | 'sent' | 'failed' }
export interface ChaseDoc { on: boolean; days: number[]; texts: string[]; /** Fingerprint of the days and texts the owner last read. */ seen: string | null; stopped: Record<string, string>; sent: Record<string, ChaseSent[]> }
export interface ChaseInvoice { id: string; invoice_number: string; status: string; bill_to_name: string; bill_to_email: string | null; customer_id: string | null; phone: string | null; total: number; due_date: string | null; sent_at: string | null; signature_token: string | null; auto_reminders: boolean | null }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
export function normaliseChase(raw: unknown): ChaseDoc {
  const r = obj(raw), days = Array.isArray(r.days) ? r.days.map(Number).filter(n => Number.isInteger(n) && n > 0) : [], texts = Array.isArray(r.texts) ? r.texts.map(String) : [], ok = days.length > 0 && days.length === texts.length
  return { on: r.on === true && ok, days: ok ? days : DEFAULT_DAYS, texts: ok ? texts : DEFAULT_TEXTS, seen: typeof r.seen === 'string' ? r.seen : null, stopped: obj(r.stopped) as Record<string, string>, sent: obj(r.sent) as Record<string, ChaseSent[]> }
}
export const fingerprint = (days: number[], texts: string[]) => createHash('sha256').update(JSON.stringify([days, texts])).digest('hex').slice(0, 24)

/** Words that threaten, or that the law keeps for courts and collectors. */
const THREAT = /\b(legal action|lawyers?|solicitors?|sue|suing|courts?|tribunal|debt collect\w*|collection agency|collectors?|credit (rating|score|file|report)|default (listing|notice)|police|bailiffs?|sheriff|seize|repossess\w*|final (notice|warning|demand)|last (warning|chance)|consequences|or else|escalat\w*|further action|penalt(y|ies)|name and shame|we know where|immigration)\b/i
/** null = fine. Otherwise one plain sentence. */
export function textProblem(days: number[], texts: string[]): string | null {
  if (!days.length || days.length > MAX_STEPS || days.length !== texts.length) return `Set between 1 and ${MAX_STEPS} texts, each with its day.`
  for (const [i, d] of days.entries()) {
    if (!Number.isInteger(d) || d < 1 || d > 120) return 'Each day must be a whole number from 1 to 120 after the due date.'
    if (i && d - days[i - 1] < GAP_DAYS) return `Leave at least ${GAP_DAYS} days between texts.`
  }
  for (const [i, t] of texts.entries()) {
    const n = `Text ${i + 1}`, bad = t.match(THREAT)
    if (!t.trim()) return `${n} is empty.`
    if (t.length > MAX_TEXT) return `${n} is longer than ${MAX_TEXT} characters.`
    if (bad) return `${n} says “${bad[0]}”. Aria does not send texts that threaten. Ask for the payment, or offer to talk.`
    if (!t.includes('{invoice}') || !t.includes('{amount}')) return `${n} must say which invoice and how much: keep {invoice} and {amount} in it.`
    const odd = [...t.matchAll(/\{(\w*)\}/g)].map(m => m[1]).find(k => !['name', 'invoice', 'amount', 'due', 'link', 'business'].includes(k))
    if (odd !== undefined) return `${n} has {${odd}}, which Aria cannot fill in.`
  }
  return null
}
export function fill(text: string, i: Pick<ChaseInvoice, 'id' | 'invoice_number' | 'bill_to_name' | 'total' | 'due_date' | 'signature_token'>, business: string, origin: string): string {
  const v: Record<string, string> = { name: i.bill_to_name.trim().split(/\s+/)[0] || 'there', invoice: i.invoice_number, amount: dollars(i.total), due: formatAuDate(i.due_date?.slice(0, 10)), business, link: i.signature_token ? `${origin}/invoice/${i.id}?t=${i.signature_token}` : '' }
  return text.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? '').replace(/ {2,}/g, ' ').trim()
}
/** One person, however many invoices they have. */
export const customerKey = (i: Pick<ChaseInvoice, 'customer_id' | 'bill_to_email' | 'bill_to_name'>) => i.customer_id ?? (i.bill_to_email?.trim().toLowerCase() || 'name:' + i.bill_to_name.trim().toLowerCase())
export const canSendNow = (hour: number, weekday: number, holiday: boolean | null) => hour >= FROM_HOUR && hour < TO_HOUR && weekday !== 0 && holiday !== true
/** Sent to the customer, past due, and nobody has said it is paid or cancelled. A customer who says they have paid is left alone until the owner has looked. */
export const owing = (i: ChaseInvoice, today: string) => (i.status === 'sent' || i.status === 'overdue') && !!i.sent_at && !!i.due_date && i.due_date.slice(0, 10) < today && i.total > 0 && i.auto_reminders !== false

export interface ChaseNext { invoice: ChaseInvoice; step: number; /** The first date it can go. */ on: string; why_not: 'stopped' | 'no_contact' | null }
/** The next text for every unpaid invoice. An invoice already weeks late gets the first text first, then the others with their usual gaps: never three at once. */
export function nextTexts(d: ChaseDoc, invoices: ChaseInvoice[], today: string): ChaseNext[] {
  return invoices.filter(i => owing(i, today)).flatMap((i): ChaseNext[] => {
    const had = (d.sent[i.id] ?? []).filter(s => s.state !== 'failed'), step = had.length ? Math.max(...had.map(s => s.step)) + 1 : 0
    if (step >= d.days.length) return []
    const byDue = addDaysYmd(i.due_date!.slice(0, 10), d.days[step]), last = had.map(s => s.on).sort().pop(), byGap = last && step > 0 ? addDaysYmd(last, d.days[step] - d.days[step - 1]) : byDue
    return [{ invoice: i, step, on: byDue > byGap ? byDue : byGap, why_not: d.stopped[customerKey(i)] ? 'stopped' : i.phone || i.bill_to_email ? null : 'no_contact' }]
  }).sort((a, b) => a.on.localeCompare(b.on) || a.invoice.due_date!.localeCompare(b.invoice.due_date!) || a.invoice.id.localeCompare(b.invoice.id))
}
/** What goes today: due, not stopped, and one text a customer, at least GAP_DAYS after their last one about any invoice. */
export function textsToday(d: ChaseDoc, invoices: ChaseInvoice[], today: string): ChaseNext[] {
  if (!d.on || d.seen !== fingerprint(d.days, d.texts)) return []
  const keyOf = new Map(invoices.map(i => [i.id, customerKey(i)])), last = new Map<string, string>()
  for (const [id, list] of Object.entries(d.sent)) for (const s of list) { const k = keyOf.get(id); if (k && (last.get(k) ?? '') < s.on) last.set(k, s.on) }
  const out: ChaseNext[] = []
  for (const n of nextTexts(d, invoices, today)) {
    const k = customerKey(n.invoice), before = last.get(k)
    if (n.why_not || n.on > today || (before && ymdDiffDays(before, today) < GAP_DAYS)) continue
    out.push(n); last.set(k, today)
  }
  return out
}
