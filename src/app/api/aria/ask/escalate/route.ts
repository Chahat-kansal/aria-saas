export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { createSupportTicket } from '@/lib/aria/ask/escalate'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — a support ticket is text. The handler keeps its own 'subject and message required'.
const EscalateBody = z.object({
  subject: z.string().nullish(),
  message: z.string().nullish(),
  category: z.string().nullish(),
  conversation_id: z.string().nullish(),
  aria_diagnosis: z.string().nullish(),
  from_support_page: z.boolean().nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business found' }, { status: 404 })

  const parsed = await validateBody(req, EscalateBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (!body.subject || !body.message) {
    return NextResponse.json({ error: 'subject and message required' }, { status: 400 })
  }

  const ticket = await createSupportTicket({
    businessId: bid,
    userEmail: user.email ?? 'unknown',
    subject: body.subject.slice(0, 200),
    message: body.message,
    category: body.category ?? undefined,
    conversationId: body.conversation_id ?? undefined,
    ariaDiagnosis: body.aria_diagnosis ?? undefined,
    byOwner: body.from_support_page === true,
  })

  return NextResponse.json({ ticket_id: ticket.id })
}

export const POST = withErrorCapture('aria/ask/escalate', _POST)
