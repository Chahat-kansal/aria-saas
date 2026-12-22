export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'

/** FILES-1 — the old report maker saved its refusals as finished reports ("Request Outside System Scope", $0.00). They are kept, not shown. */
const NOT_A_FILE = /^(request|task) outside\b|^unable to process\b/i

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

export async function GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ deliverables: [] })

  // ASK-PARITY-1 P1 — ONE deliverable by id, so a thread reopened from history can render the
  // `[DELIVERABLE:<id>]` it stored. Scoped to the caller's business: another business's id reads
  // as not-found, never as its content. Additive — without `?id=` the list below is unchanged.
  const id = new URL(req.url).searchParams.get('id')
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ deliverable: null }, { status: 400 })
    const { data: one, error: oneErr } = await supabaseAdmin
      .from('aria_task_outputs')
      .select('id, title, output_kind, status, created_at, render_html')
      .eq('business_id', bid)
      .eq('id', id)
      .maybeSingle()
    if (oneErr) {
      console.error('[aria/deliverables] read by id failed:', oneErr.message)
      return NextResponse.json({ error: 'Could not read that report' }, { status: 500 })
    }
    return NextResponse.json({ deliverable: one ?? null }, { status: one ? 200 : 404 })
  }

  const { data, error: listErr } = await supabaseAdmin
    .from('aria_task_outputs')
    .select('id, title, output_kind, status, created_at, render_html, current_version_id, data_snapshot->>engine')
    .eq('business_id', bid)
    // FILES-1 — 'partial' IS a finished file with a note, and was hidden here; the founder's only good report was one.
    .in('status', ['ready', 'partial', 'generating'])
    .order('created_at', { ascending: false })
    .limit(60)
  if (listErr) return NextResponse.json({ error: 'Could not read what Aria has made' }, { status: 500 })

  return NextResponse.json({ deliverables: (data ?? []).filter(d => !NOT_A_FILE.test(String(d.title ?? ''))).slice(0, 30) })
}
