export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const { id } = params
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0] ?? null
  const ua = req.headers.get('user-agent') ?? null

  const { data: quote } = await supabaseAdmin
    .from('quotes')
    .select('id,status,view_count')
    .eq('id', id)
    .maybeSingle()
  if (!quote) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const newCount = ((quote.view_count as number | null) ?? 0) + 1
  // The quote stays 'sent': 'viewed' is not a status the table allows, and it lost the view count with it.
  // "Viewed" is view_count > 0.
  const [viewRes, countRes] = await Promise.all([
    supabaseAdmin.from('quote_views').insert({
      quote_id: id, ip_address: ip, user_agent: ua,
    }),
    supabaseAdmin.from('quotes').update({
      view_count: newCount,
      last_viewed_at: new Date().toISOString(),
    }).eq('id', id),
  ])
  if (viewRes.error) console.error('[quotes/view] view not logged:', viewRes.error.message)
  if (countRes.error) return NextResponse.json({ error: countRes.error.message }, { status: 500 })

  return NextResponse.json({ ok: true, view_count: newCount })
}
