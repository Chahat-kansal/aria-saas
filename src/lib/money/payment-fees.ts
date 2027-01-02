/**
 * MB11 — what each way of being paid really costs. A fee is shown only when a record holds it: Stripe's own statement, or a fee the bank feed or
 * the owner's spending shows. Otherwise it is "not known" with how to find out. Published rates are only ever an estimate, and only for a
 * provider the owner picks. Pure: no reads.
 */
export type Way = 'card' | 'card_online' | 'cash' | 'gift_card' | 'account' | 'other'
export const WAYS: Record<Way, string> = { card: 'Card at the till', card_online: 'Card online', cash: 'Cash', gift_card: 'Gift cards and store credit', account: 'On account', other: 'Other' }
export type Fee = { known: true; cents: number; from: string; /** What the fee was charged on, when that is not the shop's own total. */ on_cents?: number } | { known: false; why: string; how: string; href?: string }
export interface WayRow { way: Way; label: string; taken_cents: number; payments: number; fee: Fee; /** Of what was taken, when both are known. */ pct: number | null }
export interface FeeLine { on: string; what: string; cents: number; from: 'bank' | 'spending' }
export interface StripeSaid { fee_cents: number; taken_cents: number; payments: number; other_cents: number; more: boolean }

/** Read from each company's own Australian price page. A rate is a dated fact: change the date when you read it again. */
export const PUBLISHED = [
  { id: 'square', name: 'Square', pct: 1.6, cents: 0, for: 'tap or insert', url: 'https://squareup.com/au/en/payments/our-fees', read_on: '1 January 2027' },
  { id: 'zeller', name: 'Zeller', pct: 1.4, cents: 0, for: 'tap or chip', url: 'https://www.myzeller.com/pricing', read_on: '1 January 2027' },
  { id: 'stripe', name: 'Stripe Terminal', pct: 1.65, cents: 10, for: 'Australian cards in person', url: 'https://stripe.com/au/pricing', read_on: '1 January 2027' },
] as const
export function estimate(id: string, taken_cents: number, payments: number): number | null {
  const p = PUBLISHED.find(x => x.id === id)
  return p && taken_cents > 0 ? Math.round(taken_cents * p.pct / 100 + payments * p.cents) : null
}

const FEE = /\b(merchant\s+(service\s+)?fees?|eftpos\s+(terminal\s+)?(fees?|rental)|(card|payment)\s+(processing|terminal|machine)\s+fees?|card\s+fees?|terminal\s+rental|(tyro|square|zeller|stripe|smartpay|mint|live\s+payments|worldline|linkly)\s+(\w+\s+)?fees?)\b/i
/** Is this line a charge for taking cards? By its words only, so the lines are always listed for the owner to check. */
export const isCardFee = (words: string): boolean => FEE.test(words)

export function wayOf(method: string, paidOnline: boolean): Way {
  const m = method.toLowerCase()
  if (paidOnline && ['card', 'other', 'eftpos'].includes(m)) return 'card_online'
  return ['card', 'eftpos', 'credit', 'debit', 'tap'].includes(m) ? 'card' : m === 'cash' ? 'cash' : ['gift_card', 'store_credit', 'preload', 'credit_note'].includes(m) ? 'gift_card' : m === 'account' ? 'account' : 'other'
}

export interface FeeInput { payments: Array<{ method: string; cents: number; online: boolean }>; lines: FeeLine[]; bank: 'connected' | 'none'; stripe: 'not_connected' | 'not_asked' | StripeSaid }
export interface PaymentFees { rows: WayRow[]; lines: FeeLine[]; /** Typed in by the owner while the bank feed shows fees too: listed, not added, so one fee is not counted twice. */ not_added: FeeLine[]; known_cents: number; unknown: string[] }

export function shapeFees(i: FeeInput): PaymentFees {
  const by = new Map<Way, { c: number; n: number }>()
  for (const p of i.payments) { const w = wayOf(p.method, p.online), t = by.get(w) ?? { c: 0, n: 0 }; t.c += p.cents; t.n++; by.set(w, t) }
  const bank = i.lines.filter(l => l.from === 'bank'), typed = i.lines.filter(l => l.from === 'spending'), used = bank.length ? bank : typed
  let charged = 0; for (const l of used) charged += l.cents
  const fee = (w: Way): Fee => {
    if (w === 'card') return used.length ? { known: true, cents: charged, from: bank.length ? 'your bank feed' : 'the spending you typed in' }
      : { known: false, why: 'Your card machine company has not told Aria what it charged.', how: i.bank === 'none' ? 'Connect your bank, or add the fee from its monthly statement to your spending and call it “card fees”.' : 'No card fee was found in your bank feed for these dates. Some companies take their fee out before they pay you. Add it from the monthly statement to your spending and call it “card fees”.', href: i.bank === 'none' ? '/dashboard/integrations#bank' : '/dashboard/cash-flow' }
    if (w === 'card_online') return typeof i.stripe === 'object' ? { known: true, cents: i.stripe.fee_cents, on_cents: i.stripe.taken_cents, from: 'Stripe' }
      : i.stripe === 'not_asked' ? { known: false, why: 'Aria has not asked Stripe for these dates yet.', how: 'Press Ask Stripe. It only reads.' } : { known: false, why: 'Your Stripe account is not connected.', how: 'Connect it, and Stripe’s own figure shows here.', href: '/pos/settings/payments' }
    if (w === 'cash') return { known: false, why: 'Nobody charges a fee on each cash sale. Counting and banking it takes time, and that is not on record.', how: '' }
    if (w === 'gift_card') return { known: false, why: 'No fee when it is spent. The fee was on the payment that bought it.', how: '' }
    return { known: false, why: w === 'account' ? 'The fee depends on how they pay you later.' : 'These were not saved with how they were paid.', how: '' }
  }
  const rows = (Object.keys(WAYS) as Way[]).filter(w => by.has(w) || (w === 'card' && used.length > 0) || (w === 'card_online' && typeof i.stripe === 'object' && i.stripe.payments > 0)).map(w => {
    const t = by.get(w) ?? { c: 0, n: 0 }, f = fee(w), on = f.known ? f.on_cents ?? t.c : 0
    return { way: w, label: WAYS[w], taken_cents: t.c, payments: t.n, fee: f, pct: f.known && on > 0 ? Math.round(f.cents / on * 10000) / 100 : null }
  })
  let known = 0; for (const r of rows) if (r.fee.known) known += r.fee.cents
  return { rows, lines: used, not_added: bank.length ? typed : [], known_cents: known, unknown: rows.filter(r => !r.fee.known && (r.way === 'card' || r.way === 'card_online')).map(r => r.label) }
}
