export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateOptionalBody, validateQuery } from '@/lib/api/validate'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getPosUser, tillStaffId } from '@/lib/pos/check-permission'
import { ACTS, type Act } from '@/lib/pos/close-day'
import type { ActBody } from '@/lib/pos/close-day-server'
import { deviceTime, isUuid, managerWhoMay } from '@/lib/pos/register-sync'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ limit: z.string().optional(), offset: z.string().optional() }).passthrough()

async function _GET(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const limit  = Math.min(Number(searchParams.get('limit'))  || 200, 500)
  const offset = Number(searchParams.get('offset')) || 0

  const { data: entries, error: e } = await supabase
    .from('activity_log')
    .select('id, action_type, description, metadata, created_at')
    .eq('business_id', bid)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)

  if (e) return NextResponse.json({ error: e.message }, { status: 500 })
  return NextResponse.json({ entries: entries ?? [] })
}

// SCAM-FIX-1 P2 — the till's "coached by a scammer" pause logs the staff member's answer here, into
// pos_audit_log (the existing till audit table). Called fire-and-forget by the till; it never sits on
// the sale path. Written with supabaseAdmin because pos_audit_log has a SELECT-only RLS policy for
// owners (verified live 19 Dec 2026) — a session-client insert is rejected, which is why the table
// held 0 rows (see P6). Business membership is verified by withBusinessContext first.
const SCAM_KINDS = new Set(['gift_card_sale', 'refund_to_other_card'])
const SCAM_DECISIONS = new Set(['continued', 'cancelled'])
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// M66, M62 — what a till writes down by itself: the drawer opened without a sale, and the cash figures a person chose not
// to use. Kept on the till first and sent when it can be, so `ref` makes the second arrival the same row.
const ENTRIES: Record<string, (note: string, amount: string) => string> = {
  drawer_opened: note => `Cash drawer opened without a sale: ${note}`,
  register_float_not_used: (_n, amount) => `Register was already open on another till. The float counted here, A$${amount}, was not used`,
  register_count_not_used: (_n, amount) => `Register was already closed. The second count, A$${amount}, was not used`,
  register_late_sales_left: () => 'Sales arrived after the register was closed. Its count was left as it was',
  // M34 — closing the day. The first five also do the thing (close-day-server.ts).
  closing_clock_out: note => `At closing, clocked out: ${note}`,
  closing_collected: note => `At closing, order given out: ${note}`,
  closing_waste: note => `At closing, waste recorded: ${note}`,
  closing_temp: note => `At closing, temperature: ${note}`,
  closing_prep: note => `At closing, prep for tomorrow: ${note}`,
  day_closed: note => `Day closed. ${note}`,
}
async function keepEntry(b: Record<string, unknown>, { supabase, userId, businessId: bid }: BusinessContext) {
  const say = ENTRIES[String(b.entry)], note = String(b.reason ?? '').trim().slice(0, 300)
  if (!say || !isUuid(b.ref)) return NextResponse.json({ error: 'entry and ref required' }, { status: 400 })
  if (b.entry === 'drawer_opened' && !note) return NextResponse.json({ error: 'Say why the drawer was opened.' }, { status: 400 })
  const staff = await tillStaffId(supabase, bid, b.pos_user_id), who = staff ? await getPosUser(supabase, staff, bid) : null
  const manager = b.manager_token ? await managerWhoMay(supabase, bid, b.manager_token, 'drawer') : null
  const allowed = b.entry !== 'drawer_opened' || !who || !!manager || who.permissions?.can_open_cash_drawer !== false
  const amount = b.amount === null || b.amount === undefined || !Number.isFinite(Number(b.amount)) ? null : Number(b.amount)
  const extra = b.metadata && typeof b.metadata === 'object' ? b.metadata as Record<string, unknown> : {}
  let notDone: string | null = null
  if ((ACTS as readonly string[]).includes(String(b.entry))) {
    // `ref` seen before = it was done then.
    const { data: had, error: hadErr } = await supabaseAdmin.from('pos_audit_log').select('id').eq('id', b.ref).eq('business_id', bid).maybeSingle()
    if (hadErr) return NextResponse.json({ error: 'Could not log' }, { status: 500 })
    if (had) return NextResponse.json({ ok: true, already: true })
    const { runAct } = await import('@/lib/pos/close-day-server')
    try { notDone = await runAct(supabaseAdmin, { act: b.entry as Act, ref: String(b.ref), at: deviceTime(b.at), businessId: bid, userId, by: { id: staff, name: who?.name ?? 'Staff' }, body: (extra.act ?? {}) as ActBody }) }
    catch (e) { console.error('[pos/audit-log] closing step failed:', b.entry, (e as Error).message); return NextResponse.json({ error: 'This was not saved. Try again.' }, { status: 500 }) }
    // Somebody is at the till: they are told. Kept with no signal and sent later: nobody is, so the owner's page says it.
    if (notDone && !extra.late) return NextResponse.json({ error: notDone }, { status: 409 })
  }
  const { error } = await supabaseAdmin.from('pos_audit_log').insert({
    id: b.ref, business_id: bid, action: b.entry, reason_note: note || null, amount, pos_user_id: staff, manager_approved_by: manager, performed_by: userId,
    created_at: deviceTime(b.at), metadata: { ...extra, source: 'till', ...(notDone ? { not_done: notDone } : {}), ...(allowed ? {} : { without_permission: true }) },
  })
  if (error?.code === '23505') return NextResponse.json({ ok: true, already: true })
  if (error) { console.error('[pos/audit-log] till entry not written:', error.message); return NextResponse.json({ error: 'Could not log' }, { status: 500 }) }
  // The page owners read (/pos/audit-log) lists activity_log.
  const { logActivity } = await import('@/lib/aria/brain')
  await logActivity(bid, String(b.entry), (notDone ? `Not done (${notDone}) ` : '') + say(note, (amount ?? 0).toFixed(2)) + (who?.name ? ` (${who.name})` : ''), { ref: b.ref, at: deviceTime(b.at), ...extra }).catch(() => {})
  return NextResponse.json({ ok: true }, { status: 201 })
}

async function _POST(req: Request, _context: unknown, ctx: BusinessContext) {
  const { supabase, userId, businessId: bid } = ctx
  const parsed = await validateOptionalBody(req, z.object({ entry: z.unknown(), kind: z.unknown(), decision: z.unknown(), amount: z.unknown(), pos_user_id: z.unknown(), sale_ref: z.unknown() }).passthrough())
  if ('error' in parsed) return parsed.error
  const body = parsed.data as Record<string, unknown>
  if (body.entry !== undefined) return keepEntry(body, ctx)
  const kind = String(body.kind ?? '')
  const decision = String(body.decision ?? '')
  if (!SCAM_KINDS.has(kind) || !SCAM_DECISIONS.has(decision)) {
    return NextResponse.json({ error: 'kind and decision required' }, { status: 400 })
  }
  const amount = Number(body.amount)
  // Staff attribution only if the pos user really belongs to this business — never trust the id.
  let posUserId: string | null = null
  if (typeof body.pos_user_id === 'string' && UUID_RE.test(body.pos_user_id)) {
    const { data: pu, error: puErr } = await supabase.from('pos_users').select('id').eq('id', body.pos_user_id).eq('business_id', bid).maybeSingle()
    if (puErr) console.error('[pos/audit-log] pos user lookup failed:', puErr.message)
    posUserId = (pu as { id?: string } | null)?.id ?? null
  }
  const { error } = await supabaseAdmin.from('pos_audit_log').insert({
    business_id: bid,
    action: decision === 'continued' ? 'scam_warning_acknowledged' : 'scam_warning_cancelled',
    reason_code: kind,
    reason_note: 'Staff were asked: is someone on the phone telling you to do this?',
    amount: Number.isFinite(amount) ? amount : null,
    pos_user_id: posUserId,
    performed_by: userId,
    metadata: { source: 'till_scam_pause', kind, decision, sale_ref: typeof body.sale_ref === 'string' ? body.sale_ref.slice(0, 64) : null },
  })
  if (error) {
    console.error('[pos/audit-log] scam pause log failed:', error.message)
    return NextResponse.json({ error: 'Could not log' }, { status: 500 })
  }
  return NextResponse.json({ ok: true }, { status: 201 })
}

export const GET = withBusinessContext('pos/audit-log', _GET)
export const POST = withBusinessContext('pos/audit-log', _POST)