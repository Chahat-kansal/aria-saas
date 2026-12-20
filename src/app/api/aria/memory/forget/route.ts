export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

/**
 * PARITY-FEAT-1 P4 (H7) — "FORGET WHAT ARIA LEARNED IN THIS CHAT".
 *   POST { conversation_id } → { forgotten: n }
 * Forgets (soft: deleted_at + is_active=false + deleted_reason 'owner_forgot_chat', the same shape the
 * existing per-memory Forget writes) every memory that came from that chat: rows carrying it as
 * `source_conversation_id` (written since P2) and older extraction rows that carried it as
 * `source_id` with source_type 'conversation'. The thread must be this business's own.
 */
const ForgetBody = z.object({ conversation_id: z.string() }).passthrough()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function _POST(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const body = await validateBody(req, ForgetBody)
  if ('error' in body) return body.error
  const cid = body.data.conversation_id
  if (!UUID.test(cid)) return NextResponse.json({ error: 'conversation_id must be a conversation id' }, { status: 400 })
  const { data: conv, error: cErr } = await supabaseAdmin
    .from('aria_conversations').select('id').eq('id', cid).eq('business_id', bid).maybeSingle()
  if (cErr) return NextResponse.json({ error: 'That chat could not be read, so nothing was forgotten.' }, { status: 500 })
  if (!conv) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const stamp = { deleted_at: new Date().toISOString(), deleted_reason: 'owner_forgot_chat', is_active: false }
  const [a, b] = await Promise.all([
    supabaseAdmin.from('aria_business_memory').update(stamp)
      .eq('business_id', bid).eq('source_conversation_id', cid).is('deleted_at', null).select('id'),
    supabaseAdmin.from('aria_business_memory').update(stamp)
      .eq('business_id', bid).eq('source_type', 'conversation').eq('source_id', cid).is('deleted_at', null).select('id'),
  ])
  if (a.error || b.error) {
    console.error('[memory/forget] failed:', a.error?.message ?? b.error?.message)
    return NextResponse.json({ error: 'Aria could not forget this chat’s memories. Try again.' }, { status: 500 })
  }
  const ids = new Set([...(a.data ?? []), ...(b.data ?? [])].map(r => (r as { id: string }).id))
  return NextResponse.json({ ok: true, forgotten: ids.size })
}

export const POST = withBusinessContext('aria/memory/forget', _POST)
