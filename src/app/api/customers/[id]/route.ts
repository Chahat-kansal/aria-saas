export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { must, noted } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { markBriefingStale } from '@/lib/aria/briefing-invalidate'
import { z } from 'zod'
import { validateOptionalBody, zFlag } from '@/lib/api/validate'
import { findCustomerSales } from '@/app/api/aria/customer-intel/intel'
import { posCustomerUpdate } from '@/lib/pos/customer-update'

// M21 — an edit to one customer record. Only the listed keys are ever written; anything else
// the page sends is ignored. marketing_consent is written for till customers (FIX-NINE-1).
const CustomerPatchBody = z.object({
  name: z.string().nullish(),
  email: z.string().nullish(),
  phone: z.string().nullish(),
  company: z.string().nullish(),
  address: z.string().nullish(),
  city: z.string().nullish(),
  postcode: z.string().nullish(),
  tags: z.array(z.unknown()).nullish(),
  notes: z.string().nullish(),
  archived: zFlag.nullish(),
  customer_segment: z.string().nullish(),
  marketing_consent: zFlag.nullish(),
}).passthrough()

type Params = { params: { id: string } }

async function ownerCheck(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string, id: string) {
  const { data: customer } = await supabaseAdmin.from('customers').select('id, business_id, email, phone').eq('id', id).maybeSingle()
  if (!customer) return null
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', customer.business_id).eq('user_id', userId).single()
  return biz ? customer : null
}

async function _GET(req: Request, { params }: Params) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const customer = await ownerCheck(supabase, user.id, params.id)
  if (!customer) {
    // CUSTOMERS-ONE-LIST — a till customer (pos_customers) listed on the Customers page opens read-only.
    const { data: pos, error: posErr } = await supabaseAdmin.from('pos_customers').select('*').eq('id', params.id).is('deleted_at', null).maybeSingle()
    if (posErr) return NextResponse.json({ error: posErr.message }, { status: 500 })
    if (!pos) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const { data: own, error: ownErr } = await supabase.from('businesses').select('id').eq('id', pos.business_id).eq('user_id', user.id).maybeSingle()
    if (ownErr) return NextResponse.json({ error: ownErr.message }, { status: 500 })
    if (!own) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    const { data: psales, error: psErr } = await findCustomerSales(supabaseAdmin, pos.business_id as string,
      { id: pos.id as string, phone: pos.phone as string | null, email: pos.email as string | null },
      'id, total_amount, created_at, status', 10)
    if (psErr) return NextResponse.json({ error: psErr.message }, { status: 500 })
    return NextResponse.json({
      customer: { ...pos, source: 'pos', read_only: true, last_visit: pos.last_visit_at ?? pos.last_visit ?? null,
        rfm_scores: { r: pos.rfm_recency_score, f: pos.rfm_frequency_score, m: pos.rfm_monetary_score } },
      sales: psales ?? [],
    })
  }

  const { data: full } = await supabaseAdmin.from('customers').select('*').eq('id', params.id).maybeSingle()

  // LIVE-REPAIR-3 — last 10 COMPLETED sales in this customer's business (RULE 6). This used to
  // filter on pos_sales.customer_email and select items_count — neither column exists, so the
  // query errored and `sales` was always []. Matching is shared with customer-intel.
  const { data: sales, error: salesErr } = await findCustomerSales(supabaseAdmin, customer.business_id as string,
    { id: customer.id as string, phone: customer.phone as string | null, email: customer.email as string | null },
    'id, total_amount, created_at, status', 10)
  if (salesErr) return NextResponse.json({ error: salesErr.message }, { status: 500 })

  // Fetch pos_customers loyalty data
  let posCustomer: { loyalty_points: number | null; rfm_recency_score: number | null; rfm_frequency_score: number | null; rfm_monetary_score: number | null } | null = null
  // LIVE-REPAIR-3 — was one string-built .or('email.eq.<email>,phone.eq.<phone>') (a comma or
  // paren in a value breaks or rewrites the filter) ending in .maybeSingle() with no limit (errors
  // on >1 match, RULE 7). Now two exact .eq lookups, email first then phone — the same order the
  // old filter listed them — each .limit(1) before .maybeSingle(), errors checked.
  for (const [col, val] of [['email', customer.email], ['phone', customer.phone]] as const) {
    if (posCustomer || !val) continue
    const { data: pos, error: posErr } = await supabaseAdmin
      .from('pos_customers')
      .select('loyalty_points, rfm_recency_score, rfm_frequency_score, rfm_monetary_score')
      .eq('business_id', full?.business_id ?? '')
      .eq(col, val)
      .limit(1)
      .maybeSingle()
    if (posErr) return NextResponse.json({ error: posErr.message }, { status: 500 })
    posCustomer = pos ?? null
  }

  return NextResponse.json({
    customer: { ...full, loyalty_points: posCustomer?.loyalty_points ?? null, rfm_scores: posCustomer ? { r: posCustomer.rfm_recency_score, f: posCustomer.rfm_frequency_score, m: posCustomer.rfm_monetary_score } : null },
    sales: sales ?? [],
  })
}

// FIX-NINE-1 — the Customers page lists till customers (pos_customers), but a save looked only in `customers`, so every
// tag, note and marketing change came back "Not found".
async function patchTillCustomer(req: Request, supabase: ReturnType<typeof createServerSupabaseClient>, userId: string, id: string) {
  const { data: pos, error: posErr } = await supabaseAdmin.from('pos_customers').select('id, business_id').eq('id', id).is('deleted_at', null).maybeSingle()
  if (posErr) return NextResponse.json({ error: posErr.message }, { status: 500 })
  if (!pos) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: own, error: ownErr } = await supabase.from('businesses').select('id').eq('id', pos.business_id as string).eq('user_id', userId).maybeSingle()
  if (ownErr) return NextResponse.json({ error: ownErr.message }, { status: 500 })
  if (!own) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, CustomerPatchBody)
  if ('error' in parsed) return parsed.error
  const update = posCustomerUpdate(parsed.data as Record<string, unknown>, own.id as string)
  if (!update) return NextResponse.json({ error: 'Nothing to save' }, { status: 400 })
  const { data, error } = await supabaseAdmin.from('pos_customers').update(update).eq('id', id).eq('business_id', own.id as string).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  void markBriefingStale(own.id as string)
  return NextResponse.json({ customer: { ...data, source: 'pos', read_only: true, last_visit: data.last_visit_at ?? data.last_visit ?? null,
    rfm_scores: { r: data.rfm_recency_score, f: data.rfm_frequency_score, m: data.rfm_monetary_score } } })
}

async function _PATCH(req: Request, { params }: Params) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: customer, error: readErr } = await supabaseAdmin.from('customers').select('id, business_id').eq('id', params.id).maybeSingle()
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })
  if (!customer) return patchTillCustomer(req, supabase, user.id, params.id)

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', customer.business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const parsed = await validateOptionalBody(req, CustomerPatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const allowed = ['name', 'email', 'phone', 'company', 'address', 'city', 'postcode', 'tags', 'notes', 'archived', 'customer_segment']
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  for (const k of allowed) if (k in body) update[k] = body[k]

  const { data, error } = await supabaseAdmin.from('customers').update(update).eq('id', params.id).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  void markBriefingStale(customer.business_id)
  return NextResponse.json({ customer: data })
}

async function _DELETE(req: Request, { params }: Params) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: customer } = await supabaseAdmin.from('customers').select('id, business_id').eq('id', params.id).maybeSingle()
  if (!customer) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', customer.business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const permanent = new URL(req.url).searchParams.get('permanent') === 'true'
  if (permanent) {
    // Hard-delete for GDPR/Privacy Act right to erasure
    must(await supabaseAdmin.from('customers').delete().eq('id', params.id), 'customers delete')
  } else {
    noted(await supabaseAdmin.from('customers').update({ archived: true, updated_at: new Date().toISOString() }).eq('id', params.id), 'customers update')
  }
  return NextResponse.json({ ok: true })
}

export const GET    = withErrorCapture('customers/[id]', _GET)
export const PATCH  = withErrorCapture('customers/[id]', _PATCH)
export const DELETE = withErrorCapture('customers/[id]', _DELETE)
