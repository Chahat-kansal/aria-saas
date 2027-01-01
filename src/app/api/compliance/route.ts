export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { categoryOf, isPaperKind, kindOf, PAPERS } from '@/lib/licence/papers'
import { validateBody, validateOptionalBody, zId, zFlag, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ action: z.string().optional(), business_id: z.string().optional(), industry: z.string().optional() }).passthrough()

// M21 — one compliance item's editable fields. The handler keeps its own allow-list and messages.
const CompliancePatchBody = z.object({
  id: zId.nullish(),
  status: z.string().nullish(),
  evidence_note: z.string().nullish(),
  evidence_url: z.string().nullish(),
  document_url: z.string().nullish(),
  reminder_enabled: zFlag.nullish(),
  // M277 — the end date could be read here but never typed in, so nothing ever warned about one.
  expiry_date: z.string().nullish(),
  title: z.string().max(120).nullish(),
}).passthrough()
const YMD = /^\d{4}-\d{2}-\d{2}$/
const realDay = (v: unknown): v is string => typeof v === 'string' && YMD.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) === v
const PaperBody = z.object({ business_id: z.string(), kind: z.string(), title: z.string().max(120).nullish(), expiry_date: z.string().nullish(), evidence_note: z.string().max(400).nullish() }).passthrough()

const SEED: Record<string, Array<{ title: string; description: string; category: string; priority: 'high' | 'medium' | 'low' }>> = {
  liquor_store: [
    { title: 'RSA Certification', description: 'All staff serving alcohol must hold a valid RSA certificate.', category: 'liquor', priority: 'high' },
    { title: 'Liquor Licence Display', description: 'Current liquor licence must be displayed at the premises.', category: 'liquor', priority: 'high' },
    { title: 'CCTV Operational', description: 'CCTV system must be operational and recording at all times.', category: 'general', priority: 'medium' },
    { title: 'Minors Policy Posted', description: 'ID checking policy for minors must be prominently displayed.', category: 'liquor', priority: 'high' },
    { title: 'ID Checking Policy', description: 'Written policy for checking IDs of customers who appear under 25.', category: 'liquor', priority: 'high' },
    { title: 'ATO BAS Lodgement', description: 'Business Activity Statement must be lodged each quarter.', category: 'tax', priority: 'high' },
    { title: 'WorkCover Insurance', description: 'Current WorkCover insurance for all employees.', category: 'insurance', priority: 'high' },
    { title: 'Public Liability Insurance', description: 'Minimum $10M public liability insurance policy.', category: 'insurance', priority: 'high' },
  ],
  cafe: [
    { title: 'Food Safety Supervisor Certificate', description: 'At least one certified food safety supervisor must be on premises.', category: 'food_safety', priority: 'high' },
    { title: 'Council Food Premises Approval', description: 'Council registration for food premises must be current.', category: 'food_safety', priority: 'high' },
    { title: 'WorkCover Insurance', description: 'Current WorkCover insurance for all employees.', category: 'insurance', priority: 'high' },
    { title: 'Public Liability Insurance', description: 'Minimum $10M public liability insurance policy.', category: 'insurance', priority: 'high' },
    { title: 'Menu Allergen Display', description: 'Allergen information must be available for all menu items.', category: 'food_safety', priority: 'medium' },
    { title: 'Fair Work Compliance', description: 'Employment contracts, awards, and pay records must comply with Fair Work Act.', category: 'employment', priority: 'high' },
  ],
  retail: [
    { title: 'WorkCover Insurance', description: 'Current WorkCover insurance for all employees.', category: 'insurance', priority: 'high' },
    { title: 'Public Liability Insurance', description: 'Minimum $10M public liability insurance policy.', category: 'insurance', priority: 'high' },
    { title: 'Fire Safety Compliance', description: 'Fire extinguishers serviced, smoke detectors operational, evacuation plan posted.', category: 'fire', priority: 'high' },
    { title: 'ATO BAS Lodgement', description: 'Business Activity Statement must be lodged each quarter.', category: 'tax', priority: 'high' },
  ],
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id')
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  if (searchParams.get('action') === 'seed') {
    const raw = searchParams.get('industry') ?? 'retail'
    const key = raw.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z_]/g, '')
    const templates = SEED[key] ?? SEED.retail
    const rows = templates.map(t => ({ ...t, business_id, status: 'pending', industry: key }))
    const { data: inserted, error: ie } = await supabaseAdmin.from('compliance_items').insert(rows).select()
    if (ie) return NextResponse.json({ error: ie.message }, { status: 500 })
    return NextResponse.json({ items: inserted ?? [] })
  }

  const { data, error: e } = await supabaseAdmin
    .from('compliance_items')
    .select('id,title,description,category,status,priority,due_date,expiry_date,evidence_note,evidence_url,document_url,reminder_enabled')
    .eq('business_id', business_id)
    .order('created_at', { ascending: true })

  if (e) return NextResponse.json({ items: [] })
  return NextResponse.json({ items: data ?? [] })
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, CompliancePatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { id, ...rest } = body
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  if (rest.expiry_date != null && !realDay(rest.expiry_date)) return NextResponse.json({ error: 'Please check the end date.' }, { status: 400 })

  const { data: item, error: itemErr } = await supabaseAdmin.from('compliance_items').select('business_id, category').eq('id', id).maybeSingle()
  if (itemErr) return NextResponse.json({ error: 'That could not be read. Try again.' }, { status: 500 })
  if (!item) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', item.business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const allowed = ['status', 'evidence_note', 'evidence_url', 'document_url', 'reminder_enabled', 'expiry_date']
  // The name is the owner's own only on their licences; the checklist's items keep theirs.
  if (kindOf(item.category as string | null)) allowed.push('title')
  const update: Record<string, unknown> = {}
  for (const k of allowed) if (k in rest) update[k] = rest[k]
  if (Object.keys(update).length === 0) return NextResponse.json({ ok: true })

  const { error: e } = await supabaseAdmin.from('compliance_items').update(update).eq('id', id)
  if (e) return NextResponse.json({ error: e.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

/** M277 — add a licence, registration, insurance or lease. */
async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, PaperBody)
  if ('error' in parsed) return parsed.error
  const { business_id, kind, title, expiry_date, evidence_note } = parsed.data
  if (!isPaperKind(kind)) return NextResponse.json({ error: 'Choose what it is.' }, { status: 400 })
  if (expiry_date != null && !realDay(expiry_date)) return NextResponse.json({ error: 'Please check the end date.' }, { status: 400 })
  if (kind === 'other' && !title?.trim()) return NextResponse.json({ error: 'Give it a name.' }, { status: 400 })
  const { data: biz, error: bizErr } = await supabase.from('businesses').select('id, industry').eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (bizErr) return NextResponse.json({ error: 'That could not be read. Try again.' }, { status: 500 })
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data, error: e } = await supabaseAdmin.from('compliance_items').insert({
    business_id, industry: (biz.industry as string | null) || 'retail', category: categoryOf(kind), title: title?.trim() || PAPERS[kind].label, description: PAPERS[kind].stops ?? '',
    status: 'pending', priority: PAPERS[kind].stops ? 'high' : 'medium', expiry_date: expiry_date ?? null, evidence_note: evidence_note?.trim() || null, reminder_enabled: true,
  }).select('id,title,description,category,status,priority,due_date,expiry_date,evidence_note,evidence_url,document_url,reminder_enabled').single()
  if (e) return NextResponse.json({ error: 'That was not saved. Please try again.' }, { status: 500 })
  return NextResponse.json({ item: data })
}

export const POST = withErrorCapture('compliance', _POST)
export const GET = withErrorCapture('compliance', _GET)
export const PATCH = withErrorCapture('compliance', _PATCH)
