/** MS-MONEY (V6) — supplier bills that come by email: what counts as one, what is odd about the sender, and the waiting list. Pure. */
import { assessBankChangeContext } from './supplier-payment-details'
import { domainOfEmail, FREE_MAIL_DOMAINS, registrableDomain } from '@/lib/security/lookalike-domain'
import type { BillLineOut, SameBill } from './read-bill'
import type { BillCheck } from './bill-checks'

export const MAX_BYTES = 10 * 1024 * 1024, MAX_FILES = 5, READS_A_DAY = 20, KEEP = 200
/** Smaller than this and shown inside the email: a logo in a signature, not a bill. */
const LOGO_BYTES = 30 * 1024
const KINDS: Record<string, { type: string; ext: string }> = { pdf: { type: 'application/pdf', ext: 'pdf' }, jpg: { type: 'image/jpeg', ext: 'jpg' }, png: { type: 'image/png', ext: 'png' }, webp: { type: 'image/webp', ext: 'webp' } }
/** What the file really is, from its first bytes. The name and the type an email gives can say anything. null = not kept. */
export function fileKind(b: Uint8Array): { type: string; ext: string } | null {
  const s = Buffer.from(b.slice(0, 12)).toString('latin1')
  return s.startsWith('%PDF-') ? KINDS.pdf : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? KINDS.jpg : s.startsWith('\x89PNG\r\n') ? KINDS.png : s.startsWith('RIFF') && s.slice(8) === 'WEBP' ? KINDS.webp : null
}
export const isLogo = (type: string, bytes: number, inline: boolean) => inline && type !== 'application/pdf' && bytes < LOGO_BYTES

export interface KnownSupplier { id: string; name: string | null; email: string | null; order_email: string | null }
const low = (s: string | null | undefined) => String(s ?? '').trim().toLowerCase()
/** The supplier this address belongs to: the exact address, or the same company domain. Never by a free mail domain. */
export function supplierOfSender(email: string, all: KnownSupplier[]): KnownSupplier | null {
  const me = low(email), exact = all.find(s => [s.email, s.order_email].some(e => low(e) === me)); if (exact) return exact
  const d = domainOfEmail(me); if (!d || FREE_MAIL_DOMAINS.has(d)) return null
  const near = all.filter(s => [s.email, s.order_email].some(e => { const x = domainOfEmail(low(e)); return !!x && !FREE_MAIL_DOMAINS.has(x) && registrableDomain(x) === registrableDomain(d) }))
  return near.length === 1 ? near[0] : null
}
/** Worth reading as a bill: a supplier sent it, or it is called one. Anything else is kept and not read. */
export const looksLikeBill = (known: boolean, subject: string, file: string) => known || /\b(tax.?invoice|invoice|inv[-_ ]?\d+|bill|statement|amount due|receipt)\b/i.test((subject + ' ' + file).replace(/[_-]+/g, ' '))

export type BillState = 'reading' | 'unread' | 'waiting' | 'done' | 'set_aside'
export interface EmailBill {
  id: string; /** sha256 of the file. */ hash: string; path: string; file: string; type: string; state: BillState; at: string
  from: string; subject: string; reply_to: string | null; authenticated: boolean
  supplier: string | null; number: string | null; date: string | null; total: number | null; lines: BillLineOut[]
  check: Pick<BillCheck, 'message' | 'warn' | 'dock' | 'bank'> | null; same: SameBill | null; /** What a person should look at first. */ flags: string[]; why_unread: string | null; /** M122 — where its lines are saved. Bills from before 2 Jan 2027 have none. */ scan_id?: string | null
}
export interface EmailBillsDoc { bills: EmailBill[] }
export const normaliseBills = (raw: unknown): EmailBillsDoc => { const b = (raw as { bills?: unknown } | null)?.bills; return { bills: Array.isArray(b) ? b.filter((x): x is EmailBill => !!x && typeof (x as EmailBill).id === 'string' && typeof (x as EmailBill).hash === 'string') : [] } }
/** Newest first. Bills somebody has dealt with are forgotten first when the list is full; one still waiting never is. */
export function withBill(d: EmailBillsDoc, b: EmailBill): EmailBillsDoc {
  const all = [b, ...d.bills.filter(x => x.id !== b.id)]
  if (all.length <= KEEP) return { bills: all }
  const settled = all.filter(x => x.state === 'done' || x.state === 'set_aside').slice(-(all.length - KEEP)), drop = new Set(settled.map(x => x.id))
  return { bills: all.filter(x => !drop.has(x.id)) }
}

/** What is odd about who sent it, in the owner's words. The look-alike and reply-to tests are the scam check's own. */
export function senderFlags(o: { from: string; replyTo: string | null; authenticated: boolean; known: KnownSupplier | null; suppliers: KnownSupplier[]; billFrom: string | null; billSupplier: KnownSupplier | null }): string[] {
  const out: string[] = []
  if (!o.authenticated) out.push(`The email could not be proved to come from ${o.from}. Somebody may be pretending to be them.`)
  const compare = o.billSupplier ?? o.known
  const signals = assessBankChangeContext({ senderEmail: o.from, replyToEmail: o.replyTo, knownSupplierEmails: compare ? [compare.email, compare.order_email] : [] })
  for (const s of signals) if (s.state === 'flag' && (s.id === 'lookalike_sender' || s.id === 'reply_to_mismatch')) out.push(s.text)
  if (!o.known) out.push(`${o.from} is not the email address of any supplier on your list. Ring the supplier on a number you already have before you pay.`)
  else if (o.billSupplier && o.billSupplier.id !== o.known.id) out.push(`The email is from ${o.known.name ?? o.from}, but the bill says ${o.billFrom}.`)
  return out
}
