export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: a } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (a?.business_id) return a.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(_req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ customers: [] })

  const { data, error: readErr } = await supabase
    .from('pos_customers')
    .select('id, name, email, phone, balance, loyalty_points, total_spent, last_visit')
    .eq('business_id', bid)
    .gt('balance', 0)
    .order('balance', { ascending: false })
    .limit(100)
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })
  // POS-1 — the page reads account_balance; this sent only `balance`, so the first customer with a balance broke the page.
  return NextResponse.json({ customers: (data ?? []).map(c => ({ ...c, account_balance: Number(c.balance) || 0 })) })
}

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const { customer_id, amount, type, note } = await req.json()
  if (!customer_id || !amount || !type) return NextResponse.json({ error: 'customer_id, amount, type required' }, { status: 400 })

  if (!Number.isFinite(Number(amount)) || !['credit', 'debit'].includes(type)) return NextResponse.json({ error: 'Enter an amount.' }, { status: 400 })
  const { data: customer, error: findErr } = await supabase.from('pos_customers').select('balance').eq('id', customer_id).eq('business_id', bid).maybeSingle()
  if (findErr) return NextResponse.json({ error: findErr.message }, { status: 500 })
  if (!customer) return NextResponse.json({ error: 'Customer not found' }, { status: 404 })

  const delta = type === 'credit' ? Math.abs(Number(amount)) : -Math.abs(Number(amount))
  const newBalance = Math.round(((Number(customer.balance) || 0) + delta) * 100) / 100
  // Only if nobody changed it in between, and only when it was really written.
  let q = supabase.from('pos_customers').update({ balance: newBalance }).eq('id', customer_id).eq('business_id', bid)
  q = customer.balance == null ? q.is('balance', null) : q.eq('balance', customer.balance)
  const { data: done, error: saveErr } = await q.select('id')
  if (saveErr) return NextResponse.json({ error: saveErr.message }, { status: 500 })
  if (!done?.length) return NextResponse.json({ error: 'The balance was changed by someone else just now. Check it and try again.' }, { status: 409 })
  return NextResponse.json({ ok: true, new_balance: newBalance })
}

export const GET = withErrorCapture('pos/balances', _GET)
export const POST = withBusinessContext('pos/balances', _POST)
