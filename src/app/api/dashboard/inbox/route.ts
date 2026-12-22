export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ filter: z.string().optional(), id: z.string().optional(), source: z.string().optional() }).passthrough()

const FILTER_SOURCES: Record<string, string[]> = {
  messages: ['kiosk_chat', 'marketplace_chat', 'kiosk_help_request'],
  demand: ['demand_signal'],
  feedback: ['feedback'],
  flagged: ['community_report', 'blocked_visitor'],
}

async function _GET(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const source = searchParams.get('source')
  const id = searchParams.get('id')

  // ── Detail mode ──
  if (source && id) {
    return detail(bid, source, id)
  }

  // ── List mode ──
  const filter = searchParams.get('filter') ?? 'all'
  let q = supabaseAdmin.from('customer_interactions_v').select('*').eq('business_id', bid).order('created_at', { ascending: false }).limit(150)
  if (filter === 'unread') q = q.eq('has_unread', true)
  else if (FILTER_SOURCES[filter]) q = q.in('source', FILTER_SOURCES[filter])
  // Unread count across the whole inbox (independent of current filter) — SPEED-1: so read beside it.
  const [{ data: items }, { count: unreadCount }] = await Promise.all([
    q,
    supabaseAdmin.from('customer_interactions_v')
      .select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('has_unread', true),
  ])

  return NextResponse.json({ items: items ?? [], unread_count: unreadCount ?? 0 })
}

async function detail(bid: string, source: string, id: string) {
  switch (source) {
    case 'kiosk_chat': {
      const { data } = await supabaseAdmin.from('instore_conversations')
        .select('id, business_id, messages, email_captured, started_at, ended_at')
        .eq('id', id).eq('business_id', bid).maybeSingle()
      if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      return NextResponse.json({ detail: { source, ...data } })
    }
    case 'marketplace_chat': {
      const { data } = await supabaseAdmin.from('marketplace_chats')
        .select('id, business_id, listing_id, member_id, messages, last_message_at, marketplace_listings(title, price, media_urls, status), community_members(nickname)')
        .eq('id', id).eq('business_id', bid).maybeSingle()
      if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      // Opening marks the owner side read.
      await supabaseAdmin.from('marketplace_chats').update({ unread_for_owner: false }).eq('id', id).eq('business_id', bid)
      return NextResponse.json({ detail: { source, ...data } })
    }
    case 'demand_signal': {
      const { data } = await supabaseAdmin.from('instore_demand_signals')
        .select('id, business_id, query_text, product_asked, in_stock, signal_type, created_at')
        .eq('id', id).eq('business_id', bid).maybeSingle()
      if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      return NextResponse.json({ detail: { source, ...data } })
    }
    case 'community_report': {
      const { data } = await supabaseAdmin.from('community_message_reports')
        .select('id, business_id, message_id, reported_by_session_token, reason, status, created_at')
        .eq('id', id).eq('business_id', bid).maybeSingle()
      if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      return NextResponse.json({ detail: { source, ...data } })
    }
    case 'blocked_visitor': {
      const { data } = await supabaseAdmin.from('community_blocked_visitors')
        .select('id, business_id, session_token, reason, blocked_at')
        .eq('id', id).eq('business_id', bid).maybeSingle()
      if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      return NextResponse.json({ detail: { source, ...data } })
    }
    case 'kiosk_help_request': {
      const { data } = await supabaseAdmin.from('aria_autopilot_actions')
        .select('id, business_id, title, description, action_data, status, priority, created_at')
        .eq('id', id).eq('business_id', bid).maybeSingle()
      if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      return NextResponse.json({ detail: { source, ...data } })
    }
    case 'scan_and_go': {
      const { data } = await supabaseAdmin.from('pos_self_checkout_carts')
        .select('id, business_id, items, subtotal_cents, status, finished_at, redeemed_at, created_at')
        .eq('id', id).eq('business_id', bid).maybeSingle()
      if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
      return NextResponse.json({ detail: { source, ...data } })
    }
    default:
      return NextResponse.json({ error: 'Unknown source' }, { status: 400 })
  }
}

export const GET = withBusinessContext('dashboard/inbox', _GET)
