export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { limit } from '@/lib/rate-limit'
import { getThread } from '@/lib/inbox/store'
import { customerVisible } from '@/lib/inbox/pure'
import { gateFor } from '@/lib/widget/origin'

/**
 * INBOX-1 P1 — the website chat asks "anything new from a person?" (polled while the chat is open).
 * Returns ONLY replies written by a person (or an owner-enabled auto-reply) after `since` — never notes,
 * never unsent drafts, never the AI turns the widget already has. The caller must present the widget's
 * chat_token AND the visitor id the conversation was started with; anything else is a 404.
 */
// The widget runs on the business's own website. Token + visitor id gate the data, and the browser permission
// is given to that website only (EXTERNAL-1: it was '*').
const BASE = { Vary: 'Origin', 'Cache-Control': 'no-store' }

// M21 WALL 11b — the query keys this route reads (all optional; nothing refused yet).
const RouteQuery = z.object({ 'chat_token': z.string().optional(), 'conversation_id': z.string().optional(), 'visitor_id': z.string().optional(), 'since': z.string().optional() }).passthrough()

export async function GET(req: Request) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const u = { searchParams: qp.params }
  const token = u.searchParams.get('chat_token') ?? ''
  const convId = u.searchParams.get('conversation_id') ?? ''
  const visitorId = u.searchParams.get('visitor_id') ?? ''
  const since = Date.parse(u.searchParams.get('since') ?? '') || 0
  let CORS: Record<string, string> = BASE
  const nf = () => NextResponse.json({ error: 'Not found' }, { status: 404, headers: CORS })
  if (!token || !/^[0-9a-f-]{36}$/i.test(convId) || !visitorId) return nf()
  const rl = await limit('widget:poll:' + convId, { requests: 30, window: '1 m', whenDown: 'refuse' })
  if (!rl.ok) return NextResponse.json({ messages: [] }, { status: 429, headers: CORS })
  const { data: cfg, error } = await supabaseAdmin.from('widget_configs').select('business_id, allowed_domain').eq('chat_token', token).eq('enabled', true).limit(1).maybeSingle()
  if (error || !cfg?.business_id) return nf()
  const gate = await gateFor(cfg as { business_id: string; allowed_domain: string | null }, req.headers.get('origin'), 'GET')
  CORS = gate.cors
  if (!gate.ok) return nf()
  const row = await getThread(cfg.business_id as string, convId)
  if (!row || row.visitor_id !== visitorId) return nf()
  const fresh = customerVisible(row.messages)
    .filter(m => m.role === 'assistant' && (m.by === 'owner' || m.by === 'staff' || m.by === 'auto' || m.by === 'flow') && Date.parse(m.timestamp) > since)
    .map(m => ({ id: m.id ?? null, content: m.content, at: m.timestamp, from: m.by === 'auto' || m.by === 'flow' ? 'assistant' : 'team' }))
  return NextResponse.json({ messages: fresh, now: new Date().toISOString() }, { headers: CORS })
}
