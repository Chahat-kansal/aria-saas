export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ archived: z.string().optional(), business_id: z.string().optional(), churn_risk: z.string().optional(), page: z.string().optional(), q: z.string().optional(), segment: z.string().optional(), sort_by: z.string().optional(), sort_dir: z.string().optional() }).passthrough()

const PAGE_SIZE = 50

const SELECT = 'id, business_id, name, email, phone, company, address, city, postcode, tags, notes, source, customer_segment, churn_risk, visit_count, total_spent, total_spend, last_visit, ai_summary, ai_summary_at, archived, rfm_score_numeric, created_at, updated_at'

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id')
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const q = searchParams.get('q') ?? ''
  const archived = searchParams.get('archived') === 'true'
  const segment = searchParams.get('segment') ?? ''
  const churn_risk = searchParams.get('churn_risk') ?? ''
  const sort_by = searchParams.get('sort_by') ?? 'created_at'
  const sort_dir = searchParams.get('sort_dir') === 'asc'
  const page = Math.max(0, parseInt(searchParams.get('page') ?? '0'))

  const allowed_sorts = ['created_at', 'name', 'total_spent', 'total_spend', 'visit_count', 'last_visit', 'rfm_score_numeric']
  const safe_sort = allowed_sorts.includes(sort_by) ? sort_by : 'created_at'

  let query = supabaseAdmin
    .from('customers')
    .select(SELECT)
    .eq('business_id', business_id)
    .eq('archived', archived)

  if (q) query = query.or(`name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`)
  if (segment) query = query.eq('customer_segment', segment)
  if (churn_risk) query = query.eq('churn_risk', churn_risk)
  query = query.order(safe_sort, { ascending: sort_dir }).range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)

  const { data, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const customers = data ?? []

  // Merge pos_customers loyalty data by email/phone
  const emails = customers.filter(c => c.email).map(c => c.email as string)
  const phones = customers.filter(c => c.phone).map(c => c.phone as string)
  const posMap = new Map<string, { loyalty_points: number | null; total_spent: number | null; visit_count: number | null; last_visit_at: string | null }>()

  if (emails.length > 0) {
    const { data: byEmail } = await allRows(supabaseAdmin
      .from('pos_customers')
      .select('email, loyalty_points, total_spent, visit_count, last_visit_at')
      .eq('business_id', business_id)
      .in('email', emails).order('id'))
    for (const p of byEmail ?? []) { if (p.email) posMap.set(p.email, p) }
  }
  if (phones.length > 0) {
    const { data: byPhone } = await allRows(supabaseAdmin
      .from('pos_customers')
      .select('phone, loyalty_points, total_spent, visit_count, last_visit_at')
      .eq('business_id', business_id)
      .in('phone', phones).order('id'))
    for (const p of byPhone ?? []) {
      if (p.phone && !posMap.has(p.phone)) posMap.set(p.phone, p)
    }
  }

  const merged = customers.map(c => {
    const pos = posMap.get(c.email ?? '') ?? posMap.get(c.phone ?? '') ?? null
    return {
      ...c,
      loyalty_points: pos?.loyalty_points ?? null,
      total_spent: c.total_spent ?? c.total_spend ?? pos?.total_spent ?? 0,
      visit_count: c.visit_count ?? pos?.visit_count ?? 0,
      last_visit: c.last_visit ?? pos?.last_visit_at ?? null,
    }
  })

  // CUSTOMERS-ONE-LIST (23 Dec, founder screenshot: "Customers · 0 active" under an Aria card naming his top
  // 5 spenders) — this list read only the CRM `customers` table, which Sip has never written (0 rows), while
  // every real customer the till knows lives in pos_customers (49 live). Till customers not already in the
  // CRM list are now listed too, marked source 'pos' (read-only here; edits stay on CRM rows).
  let posOnly: Array<Record<string, unknown>> = []
  if (!archived && !segment && !churn_risk) {
    const seenEmail = new Set(customers.map(c => (c.email ?? '').toLowerCase()).filter(Boolean))
    const seenPhone = new Set(customers.map(c => c.phone ?? '').filter(Boolean))
    let pq = supabaseAdmin.from('pos_customers')
      .select('id, business_id, name, email, phone, notes, tags, total_spent, total_spend, visit_count, last_visit_at, last_visit, loyalty_points, segment, created_at, updated_at')
      .eq('business_id', business_id).is('deleted_at', null).is('merged_into', null)
    if (q) pq = pq.or(`name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`)
    const { data: posRows, error: posErr } = await pq.order('total_spent', { ascending: false, nullsFirst: false }).range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
    if (posErr) return NextResponse.json({ error: posErr.message }, { status: 500 })
    posOnly = (posRows ?? [])
      .filter(r => !(r.email && seenEmail.has(String(r.email).toLowerCase())) && !(r.phone && seenPhone.has(String(r.phone))))
      .map(r => ({
        id: r.id, business_id: r.business_id, name: r.name, email: r.email, phone: r.phone,
        company: null, address: null, city: null, postcode: null, tags: r.tags ?? [], notes: r.notes,
        source: 'pos', customer_segment: r.segment ?? null, churn_risk: null,
        visit_count: r.visit_count ?? 0, total_spent: r.total_spent ?? r.total_spend ?? 0,
        last_visit: r.last_visit_at ?? r.last_visit ?? null, loyalty_points: r.loyalty_points ?? null,
        ai_summary: null, archived: false, created_at: r.created_at, updated_at: r.updated_at, read_only: true,
      }))
  }

  return NextResponse.json({ customers: [...merged, ...posOnly], page, page_size: PAGE_SIZE })
}

const CreateCustomerSchema = z.object({
  business_id: z.string().uuid(),
  name: z.string().min(1).max(200).transform(s => s.trim()),
  email: z.string().email().optional().nullable(),
  phone: z.string().max(50).optional().nullable(),
  company: z.string().max(200).optional().nullable(),
  address: z.string().max(500).optional().nullable(),
  city: z.string().max(100).optional().nullable(),
  postcode: z.string().max(20).optional().nullable(),
  tags: z.array(z.string()).optional().default([]),
  notes: z.string().max(2000).optional().nullable(),
})

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, CreateCustomerSchema)
  if ('error' in parsed) return parsed.error
  const { business_id, name, email, phone, company, address, city, postcode, tags, notes } = parsed.data

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data, error } = await supabaseAdmin.from('customers').insert({
    business_id,
    name,
    email: email?.trim() || null,
    phone: phone?.trim() || null,
    company: company?.trim() || null,
    address: address?.trim() || null,
    city: city?.trim() || null,
    postcode: postcode?.trim() || null,
    tags: tags ?? [],
    notes: notes?.trim() || null,
    source: 'manual',
    archived: false,
  }).select(SELECT).single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ customer: data }, { status: 201 })
}

export const GET  = withErrorCapture('customers', _GET)
export const POST = withErrorCapture('customers', _POST)
