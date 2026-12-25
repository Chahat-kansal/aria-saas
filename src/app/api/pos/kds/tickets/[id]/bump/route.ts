export const dynamic = 'force-dynamic'
import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'

type Params = { params: Promise<{ id: string }> }

async function _POST(_req: Request, { params }: Params) {
  const { id } = await params
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: _ab } = await supabase.from('user_active_business').select('business_id').eq('user_id', user.id).maybeSingle()
  const bid = (_ab?.business_id as string) ?? null
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const { data: ticket } = await supabase.from('pos_kds_tickets').select('id, fired_at, status').eq('id', id).eq('business_id', bid).maybeSingle()
  if (!ticket) return NextResponse.json({ error: 'Ticket not found' }, { status: 404 })

  const now = new Date()
  const prepSeconds = ticket.fired_at
    ? Math.round((now.getTime() - new Date(ticket.fired_at).getTime()) / 1000)
    : null

  must(await supabase.from('pos_kds_tickets').update({
    status: 'bumped',
    bumped_at: now.toISOString(),
    prep_time_seconds: prepSeconds,
    updated_at: now.toISOString(),
  }).eq('id', id), 'pos_kds_tickets update')

  return NextResponse.json({ ok: true, prep_time_seconds: prepSeconds })
}

export const POST = withErrorCapture('pos/kds/tickets/[id]/bump', _POST)