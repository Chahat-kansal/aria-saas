export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getCommunityMember } from '@/lib/community/session'
import { z } from 'zod'
import { validateOptionalBody, zId } from '@/lib/api/validate'

// M21 B6 — a customer reports a message. The handler keeps its own 400s (missing, not a uuid).
const ReportBody = z.object({ message_id: zId.nullish(), business_id: zId.nullish(), reason: z.union([z.string(), z.number()]).nullish() }).passthrough()

// Public — an anonymous visitor reports a message. Body: { message_id, business_id, reason? }
export async function POST(req: Request) {
  try {
    const bodyParse = await validateOptionalBody(req, ReportBody)
    if ('error' in bodyParse) return bodyParse.error
    const body = bodyParse.data as { message_id?: string; business_id?: string; reason?: string }
    if (!body.message_id || !body.business_id) {
      return NextResponse.json({ error: 'message_id and business_id required' }, { status: 400 })
    }
    // FIX-SECURITY-LEFTOVERS-1 (20 Dec 2026) — the reported thread must belong to the business named.
    // Before this, any business_id was accepted with any message_id, so anyone could fill any
    // business's moderation queue (community/owner/block + dashboard/inbox read it by business_id)
    // with reports about threads that are not theirs. The only reporter
    // (community/market/[id]/page.tsx) sends a marketplace_chats.id + that chat's listing business.
    // Same 404 for "malformed", "no such thread" and "other business's thread".
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!UUID.test(String(body.message_id)) || !UUID.test(String(body.business_id))) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    const { data: thread, error: threadErr } = await supabaseAdmin.from('marketplace_chats')
      .select('id').eq('id', body.message_id).eq('business_id', body.business_id).limit(1).maybeSingle()
    if (threadErr) {
      console.error('[community/report] thread lookup failed:', threadErr.message)
      return NextResponse.json({ error: 'Internal error' }, { status: 500 })
    }
    if (!thread) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const member = await getCommunityMember()
    const { error: insertErr } = await supabaseAdmin.from('community_message_reports').insert({
      message_id: body.message_id,
      business_id: body.business_id,
      reported_by_session_token: member?.session_token ?? null,
      reason: (body.reason ?? '').toString().slice(0, 280) || null,
      status: 'pending',
    })
    // RULE 7 — the insert's error was discarded, so a failed report still answered { ok: true }.
    if (insertErr) {
      console.error('[community/report] insert failed:', insertErr.message)
      return NextResponse.json({ error: 'Internal error' }, { status: 500 })
    }
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[community/report]', err)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
