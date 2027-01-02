/** MB11 — the reads behind what taking payments costs. Server only; the route has checked it is the owner. Reads only: nothing is ever sent to Stripe but a question. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { toAESTEnd, toAESTStart } from '@/lib/date-au'
import { connectOn, shopAccount, stripe } from '@/lib/payments/shop-stripe'
import { isCardFee, shapeFees, type FeeLine, type PaymentFees, type StripeSaid } from './payment-fees'

const MOST = 2000
const rows = <T,>(what: string, q: { data: unknown; error: { message: string } | null }): T[] => { if (q.error) throw new Error(what + ' read failed: ' + q.error.message); return (q.data ?? []) as T[] }

/** What Stripe itself says it charged this shop, from the shop's own account. Australian dollars only. */
export async function askStripe(account: string, start: string, end: string): Promise<StripeSaid> {
  const said: StripeSaid = { fee_cents: 0, taken_cents: 0, payments: 0, other_cents: 0, more: false }
  const range = { gte: Math.floor(Date.parse(start) / 1000), lte: Math.floor(Date.parse(end) / 1000) }
  let after: string | undefined, seen = 0
  for (;;) {
    const page = await stripe().balanceTransactions.list({ created: range, limit: 100, ...(after ? { starting_after: after } : {}) }, { stripeAccount: account })
    for (const t of page.data) {
      if (t.currency !== 'aud') continue
      if (t.type === 'charge' || t.type === 'payment') { said.fee_cents += t.fee; said.taken_cents += t.amount; said.payments++ }
      else if (t.type === 'stripe_fee') said.other_cents += -t.amount // a fee on the account itself, not on one payment
    }
    seen += page.data.length
    if (!page.has_more || !page.data.length) return said
    if (seen >= MOST) return { ...said, more: true }
    after = page.data[page.data.length - 1].id
  }
}

export async function loadPaymentFees(bid: string, from: string, to: string, ask: boolean): Promise<PaymentFees & { from: string; to: string; stripe: 'not_connected' | 'not_asked' | 'asked' | 'failed'; notes: string[] }> {
  const tz = await resolveBusinessTimezone(bid), start = toAESTStart(from, tz), end = toAESTEnd(to, tz)
  const [paid, online, bank, conn, spending] = await Promise.all([
    allRows(supabaseAdmin.from('pos_sale_payments').select('id, sale_id, method, amount, amount_cents, pos_sales!inner(business_id, status, created_at)').eq('pos_sales.business_id', bid).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', start).lte('pos_sales.created_at', end).order('id')),
    allRows(supabaseAdmin.from('pos_online_orders').select('id, sale_id').eq('business_id', bid).eq('stripe_payment_status', 'succeeded').not('sale_id', 'is', null).gte('created_at', start).order('id')),
    allRows(supabaseAdmin.from('bank_transactions').select('id, amount, direction, description, transaction_date').eq('business_id', bid).gte('transaction_date', from).lte('transaction_date', to).order('id')),
    supabaseAdmin.from('basiq_connections').select('id').eq('business_id', bid).limit(1),
    allRows(supabaseAdmin.from('business_expenses').select('id, label, category, amount, expense_date, date').eq('business_id', bid).order('id')),
  ])
  const byCard = new Set(rows<{ sale_id: string }>('online orders', online).map(o => o.sale_id)), notes: string[] = []
  const payments = rows<{ sale_id: string; method: string; amount: number | null; amount_cents: number | null }>('payments', paid).map(p => ({ method: p.method, cents: p.amount_cents != null ? Number(p.amount_cents) : Math.round((Number(p.amount) || 0) * 100), online: byCard.has(p.sale_id) }))
  const lines: FeeLine[] = []
  for (const t of rows<{ amount: number | null; direction: string | null; description: string | null; transaction_date: string }>('bank lines', bank)) {
    const a = Number(t.amount) || 0, out = t.direction ? t.direction !== 'credit' : a < 0
    if (out && a && isCardFee(t.description ?? '')) lines.push({ on: t.transaction_date.slice(0, 10), what: t.description!.trim(), cents: Math.round(Math.abs(a) * 100), from: 'bank' })
  }
  for (const e of rows<{ label: string; category: string | null; amount: number | null; expense_date: string | null; date: string | null }>('spending', spending)) {
    const on = (e.expense_date ?? e.date ?? '').slice(0, 10), a = Number(e.amount) || 0
    if (on >= from && on <= to && a > 0 && isCardFee(`${e.label} ${e.category ?? ''}`.replace(/_/g, ' '))) lines.push({ on, what: e.label, cents: Math.round(a * 100), from: 'spending' })
  }
  lines.sort((a, b) => a.on.localeCompare(b.on))
  const shop = connectOn() ? await shopAccount(bid) : { ok: false as const, why: '' }
  let said: 'not_connected' | 'not_asked' | StripeSaid = shop.ok ? 'not_asked' : 'not_connected', state: 'not_connected' | 'not_asked' | 'asked' | 'failed' = shop.ok ? 'not_asked' : 'not_connected'
  if (shop.ok && ask) {
    try {
      said = await askStripe(shop.account, start, end); state = 'asked'
      if (said.more) notes.push(`Stripe has more payments than Aria reads at once. This covers the newest ${MOST}. Pick fewer days to see them all.`)
      if (said.other_cents > 0) notes.push(`Stripe also charged $${(said.other_cents / 100).toFixed(2)} to your account that is not for one payment. It is not in the figures above.`)
    } catch (e) { console.error('[payment-fees] stripe:', (e as Error).message); state = 'failed'; notes.push('Stripe could not be asked just now. Try again.') }
  }
  return { ...shapeFees({ payments, lines, bank: rows('bank', conn).length ? 'connected' : 'none', stripe: said }), from, to, stripe: state, notes }
}
