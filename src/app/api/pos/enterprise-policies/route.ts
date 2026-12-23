export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag, zNumeric } from '@/lib/api/validate'

// LIVE-REPAIR-5 A6 — PATCH stored the whole request body as businesses.enterprise_policies and
// never read the update error. Only the keys the in-repo caller (/pos/settings/enterprise) sends
// are stored now.
const ENTERPRISE_POLICY_KEYS = [
  'max_discount_pct', 'void_requires_manager', 'max_refund_no_approval', 'min_sale_amount',
  'require_customer_for_sale',
  // SCAM-FIX-1 P1 — per-shift refund limit (max_refund_no_approval above is the per-refund one).
  'max_refund_per_shift_no_approval',
  // SCAM-FIX-1 P2 — gift-card sales above this show the till's scam pause (default A$100 when unset).
  'gift_card_scam_warn_amount',
] as const
const EnterprisePoliciesBody = z.object({
  max_discount_pct: zNumeric.nullish(),
  void_requires_manager: zFlag.nullish(),
  max_refund_no_approval: zNumeric.nullish(),
  min_sale_amount: zNumeric.nullish(),
  require_customer_for_sale: zFlag.nullish(),
  max_refund_per_shift_no_approval: zNumeric.nullish(),
  gift_card_scam_warn_amount: zNumeric.nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: a } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (a?.business_id) return a.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).order('created_at', { ascending: true }).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(_req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ policies: {} })
  const { data } = await supabase.from('businesses').select('enterprise_policies').eq('id', bid).maybeSingle()
  return NextResponse.json({ policies: data?.enterprise_policies ?? {} })
}

async function _PATCH(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const parsed = await validateBody(req, EnterprisePoliciesBody)
  if ('error' in parsed) return parsed.error
  const raw = parsed.data as Record<string, unknown>
  const policies: Record<string, unknown> = {}
  for (const k of ENTERPRISE_POLICY_KEYS) if (k in raw) policies[k] = raw[k]
  // POS-2 — other till choices (tips, label barcodes) are kept here too; saving this page must not wipe them.
  const { data: now, error: readErr } = await supabase.from('businesses').select('enterprise_policies').eq('id', bid).maybeSingle()
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })
  const kept = Object.fromEntries(Object.entries((now?.enterprise_policies as Record<string, unknown> | null) ?? {}).filter(([k]) => !(ENTERPRISE_POLICY_KEYS as readonly string[]).includes(k)))
  const { error } = await supabase.from('businesses').update({ enterprise_policies: { ...kept, ...policies } }).eq('id', bid)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('pos/enterprise-policies', _GET)
export const PATCH = withBusinessContext('pos/enterprise-policies', _PATCH)
