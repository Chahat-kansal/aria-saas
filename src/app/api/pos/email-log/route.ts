export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ limit: z.string().optional() }).passthrough()

// M21 — one email-log row (a record only; nothing is sent). Text stored as given.
const EmailLogBody = z.object({
  recipient: z.string().nullish(),
  subject: z.string().nullish(),
  email_type: z.string().nullish(),
  status: z.string().nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: a } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (a?.business_id) return a.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ logs: [] })
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const limit = parseInt(searchParams.get('limit') ?? '50')
  const { data } = await supabase.from('email_log').select('*').eq('business_id', bid).order('sent_at', { ascending: false }).limit(limit)
  return NextResponse.json({ logs: data ?? [] })
}

async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, EmailLogBody)
  if ('error' in parsed) return parsed.error
  const { recipient, subject, email_type, status } = parsed.data
  const { data, error: e } = await supabase.from('email_log').insert({ business_id: bid, recipient, subject, email_type, status: status ?? 'sent' }).select().single()
  if (e) return NextResponse.json({ error: e.message }, { status: 500 })
  return NextResponse.json({ log: data }, { status: 201 })
}

export const GET = withErrorCapture('pos/email-log', _GET)
export const POST = withBusinessContext('pos/email-log', _POST)