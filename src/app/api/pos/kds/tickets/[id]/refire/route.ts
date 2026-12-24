export const dynamic = 'force-dynamic'
import { must, noted } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'

type Params = { params: Promise<{ id: string }> }

async function _POST(_req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: original } = await supabase.from('pos_kds_tickets')
    .select('business_id, outlet_id, sale_id, sale_item_id, station, course, seat_number')
    .eq('id', id).maybeSingle()
  if (!original) return NextResponse.json({ error: 'Ticket not found' }, { status: 404 })

  // Ownership check
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', original.business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // Mark original as refired; create a fresh clone
  const now = new Date().toISOString()
  must(await supabase.from('pos_kds_tickets').update({ status: 'refired', updated_at: now }).eq('id', id), 'pos_kds_tickets update')

  const { data: newTicket } = noted(await supabase.from('pos_kds_tickets').insert({
    business_id: original.business_id,
    outlet_id: original.outlet_id,
    sale_id: original.sale_id,
    sale_item_id: original.sale_item_id,
    station: original.station,
    course: original.course,
    seat_number: original.seat_number,
    status: 'fired',
    fired_at: now,
    created_at: now,
    updated_at: now,
  }).select('id').single(), 'pos_kds_tickets insert')

  return NextResponse.json({ ok: true, new_ticket_id: newTicket?.id })
}

export const POST = withErrorCapture('pos/kds/tickets/[id]/refire', _POST)