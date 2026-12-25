export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ownerRoute } from '@/lib/staff/team-actor'

/** The owner opened a message sent to them. TEAM-8 — the owner is checked here, and only a message to the owner's own record can be marked. */
async function _PATCH(_req: Request, { params }: { params: { id: string } }) {
  const own = await ownerRoute()
  if ('denied' in own) return own.denied
  const { data: me, error: meErr } = await supabaseAdmin.from('staff_members').select('id').eq('business_id', own.bid).eq('user_id', own.user.id).limit(20)
  if (meErr) return NextResponse.json({ error: meErr.message }, { status: 500 })
  const mine = ((me ?? []) as Array<{ id: string }>).map(m => m.id)
  if (!mine.length) return NextResponse.json({ ok: true })
  const { error } = await supabaseAdmin.from('staff_messages').update({ read_at: new Date().toISOString() }).eq('id', params.id).eq('business_id', own.bid).in('recipient_id', mine).is('read_at', null)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const PATCH = withErrorCapture('staff/messages/[id]', _PATCH)
