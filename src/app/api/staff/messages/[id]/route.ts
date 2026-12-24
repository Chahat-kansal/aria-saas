export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'

async function _PATCH(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  must(await supabase.from('staff_messages')
    .update({ read_at: new Date().toISOString() })
    .eq('id', params.id).is('read_at', null), 'staff_messages update')
  return NextResponse.json({ ok: true })
}

export const PATCH = withErrorCapture('staff/messages/[id]', _PATCH)
