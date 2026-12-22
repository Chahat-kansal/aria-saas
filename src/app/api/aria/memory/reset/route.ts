export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'

/**
 * GAPS-1 (H3) — FORGET EVERYTHING. The owner's own act: the page asks him to type the word first and it is
 * checked again here. Memories get the same soft delete as "Forget"; the chat summaries (which later chats
 * also read) are removed. House rules stay — they are instructions he gave, and have their own page. The
 * chats themselves stay.
 */
const Body = z.object({ confirm: z.string() }).passthrough()

async function _POST(req: Request, _ctx: unknown, { businessId: bid, userId }: BusinessContext) {
  const b = await validateBody(req, Body)
  if ('error' in b) return b.error
  if (b.data.confirm.trim().toUpperCase() !== 'FORGET') return NextResponse.json({ error: 'Type FORGET to confirm. Nothing has changed.' }, { status: 422 })
  const { data, error } = await supabaseAdmin.from('aria_business_memory')
    .update({ deleted_at: new Date().toISOString(), deleted_reason: 'owner_forgot_everything', is_active: false })
    .eq('business_id', bid).is('deleted_at', null).neq('kind', 'house_rule').select('id')
  if (error) { console.error('[memory/reset] failed:', error.message); return NextResponse.json({ error: 'Aria could not forget everything. Try again.' }, { status: 500 }) }
  const { error: sErr } = await supabaseAdmin.from('aria_conversation_summaries').delete().eq('business_id', bid)
  if (sErr) console.error('[memory/reset] summaries not removed:', sErr.message)
  const { error: logErr } = await supabaseAdmin.from('aria_action_log').insert({
    business_id: bid, action_type: 'memory_reset', entity_type: 'memory', entity_ids: [], before_state: {}, after_state: { forgotten: data?.length ?? 0 }, triggered_by: 'owner', user_id: userId,
  })
  if (logErr) console.error('[memory/reset] not logged:', logErr.message)
  return NextResponse.json({ ok: true, forgotten: data?.length ?? 0, ...(sErr ? { warning: 'Your memories are gone, but the short chat summaries could not be removed. Try again.' } : {}) })
}
export const POST = withBusinessContext('aria/memory/reset', _POST)
