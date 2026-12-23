export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { openBillOnTable } from '@/lib/pos/open-bills'
import { z } from 'zod'
import { validateBody, zId, zNumeric } from '@/lib/api/validate'

// M21 — seat a table. No in-repo caller, so both fields are widened.
const SeatTableBody = z.object({
  cover_count: zNumeric.nullish(),
  sale_id: zId.nullish(),
}).passthrough()

type Params = { params: Promise<{ id: string }> }

async function _POST(req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: _ab } = await supabase.from('user_active_business').select('business_id').eq('user_id', user.id).maybeSingle()
  const bid = (_ab?.business_id as string) ?? null
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })
  const { data: _tableCheck } = await supabase.from('pos_tables').select('id').eq('id', id).eq('business_id', bid).maybeSingle()
  if (!_tableCheck) return NextResponse.json({ error: 'Table not found' }, { status: 404 })
  if (await openBillOnTable(bid, id)) return NextResponse.json({ error: 'This table has an unpaid bill. Pay it, move it or close it first.' }, { status: 409 })

  const parsed = await validateBody(req, SeatTableBody)
  if ('error' in parsed) return parsed.error
  const { cover_count, sale_id } = parsed.data

  // LIVE-REPAIR-5 — the sale linked to the table must belong to this business.
  if (sale_id) {
    const { data: sale, error: saleErr } = await supabase.from('pos_sales').select('id').eq('id', sale_id).eq('business_id', bid).maybeSingle()
    if (saleErr) return NextResponse.json({ error: saleErr.message }, { status: 500 })
    if (!sale) return NextResponse.json({ error: 'Sale not found' }, { status: 404 })
  }

  const { data: table, error } = await supabase
    .from('pos_tables')
    .update({
      status: 'occupied', // the table's word for it; 'seated' is refused
      seated_at: new Date().toISOString(),
      current_sale_id: sale_id ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('business_id', bid)
    .select().single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, table })
}

export const POST = withErrorCapture('pos/tables/[id]/seat', _POST)