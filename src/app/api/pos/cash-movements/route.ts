// Alias for /api/pos/cash — same pos_cash_movements table.
// Exists so external clients can use a semantically clear URL.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { startOfDayAEST } from '@/lib/date-au'
import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { REPORTABLE_STATUSES } from '@/lib/pos/revenue'

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ movements: [], balance: 0 })

  const today = startOfDayAEST(undefined, await resolveBusinessTimezone(bid))

  const { data: cashMovements, error: movErr } = await supabase
    .from('pos_cash_movements')
    .select('*')
    .eq('business_id', bid)
    .gte('created_at', today.toISOString())
    .order('created_at', { ascending: false })
    .limit(100)

  if (movErr?.code === '42P01') {
    // Table doesn't exist — derive from cash sales
    const { data: todaySales } = await allRows(supabase.from('pos_sales')
      .select('id, total_amount, sale_number, created_at')
      .eq('business_id', bid)
      .eq('payment_method', 'cash')
      // FIX-ROUND-6 P1 (RULE 6) — revenue rail: completed + refunded rows, so refunds still net out; held carts, open tabs and part-paid splits no longer count — cash drawer balance fallback (cash refunds net, as before).
      .in('status', REPORTABLE_STATUSES)
      .gte('created_at', today.toISOString()).order('id'))
    const movements = (todaySales ?? []).map(s => ({
      id: `sale:${s.id}`,
      type: 'cash_in',
      amount: Number(s.total_amount) || 0,
      note: `Sale ${s.sale_number}`,
      created_at: s.created_at,
    }))
    const balance = movements.reduce((sum, m) => sum + m.amount, 0)
    return NextResponse.json({ movements, balance })
  }

  if (movErr) return NextResponse.json({ error: movErr.message }, { status: 500 })
  const movements = cashMovements ?? []
  const balance = movements.reduce((sum, m) => {
    const sign = (m.type === 'cash_out' || m.type === 'cash_drop') ? -1 : 1
    return sum + sign * (Number(m.amount) || 0)
  }, 0)
  return NextResponse.json({ movements, balance })
}

export const GET = withErrorCapture('pos/cash-movements', _GET)
