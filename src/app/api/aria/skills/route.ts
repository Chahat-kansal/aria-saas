export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { must } from '@/lib/db/saved'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { skillEnabledForIndustry } from '@/lib/aria/industry-skills'
import { z } from 'zod'
import { validateOptionalBody, zFlag, validateQuery } from '@/lib/api/validate'
import { JOB_SKILLS, jobSkillCard } from '@/lib/aria/skills/registry'
import { editTaughtScope, isTaughtRow, type TaughtScope } from '@/lib/aria/skills/taught'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// M21 — a new custom skill, as the skill picker's form sends it. The handler keeps its own messages.
const CreateSkillBody = z.object({
  name: z.string().nullish(),
  icon: z.string().nullish(),
  description: z.string().nullish(),
  system_prompt_addition: z.string().nullish(),
}).passthrough()

// M21 — switch a skill on or off, or edit a custom one. The handler keeps its own messages.
const UpdateSkillBody = z.object({
  id: z.string().nullish(),
  enabled: zFlag.nullish(),
  name: z.string().nullish(),
  icon: z.string().nullish(),
  description: z.string().nullish(),
  system_prompt_addition: z.string().nullish(),
  // PARITY-10 P2 — a TAUGHT skill's steps, in plain words (one per entry). Ignored for any other skill.
  steps: z.array(z.string()).max(12).nullish(),
}).passthrough()

// ── Built-in seed skills — auto-created the first time GET is called per business
const BUILT_IN_SKILLS: Array<{ name: string; icon: string; description: string; system_prompt_addition: string }> = [
  {
    name: 'Accountant',
    icon: '🧮',
    description: 'Cash flow, expenses, GST, profitability.',
    system_prompt_addition: 'Act as the business owner\'s accountant. Focus on cash flow, expenses, GST (10%), BAS lodgement, profitability and margin. Use Australian SMB accounting context. Quote exact dollar figures from the data — never round generously.',
  },
  {
    name: 'Marketing strategist',
    icon: '📣',
    description: 'Customer acquisition, win-back, SEO, campaigns.',
    system_prompt_addition: 'Act as the business\'s marketing strategist. Focus on customer acquisition, win-back of lapsed customers, SEO, social media, and SMS/email campaigns. Suggest specific audiences and message hooks grounded in the business\'s real customer data.',
  },
  {
    name: 'Inventory expert',
    icon: '📦',
    description: 'Stock levels, reorder timing, supplier performance, waste.',
    system_prompt_addition: 'Act as the business\'s inventory expert. Focus on stock levels, reorder timing, supplier performance, slow movers, dead stock and waste reduction. Use real product velocity from sales data, not guesses.',
  },
  {
    name: 'Compliance officer',
    icon: '🛡️',
    description: 'BAS, super, awards, insurance, licences.',
    system_prompt_addition: 'Act as the business\'s compliance officer for Australian SMB rules. Focus on BAS, GST, superannuation, Fair Work awards, insurance, RSA/food safety/liquor licences as applicable. Flag any compliance items approaching their due date.',
  },
  {
    name: 'HR coach',
    icon: '👥',
    description: 'Staff scheduling, rosters, training, retention, awards.',
    system_prompt_addition: 'Act as the business\'s HR coach. Focus on staff scheduling, rostering against demand forecasts, training, retention and Fair Work award compliance. Suggest concrete schedule changes from real labour-ratio data.',
  },
  {
    name: 'Growth advisor',
    icon: '📈',
    description: 'Long-term strategy, expansion, new revenue streams.',
    system_prompt_addition: 'Act as the business\'s growth advisor. Focus on long-term strategy, expansion options, new revenue streams (online, wholesale, second outlet) and industry benchmarking. Use real performance data to size opportunities in A$.',
  },
]

async function ensureBuiltInSeeded(bid: string) {
  const { count } = await supabaseAdmin.from('aria_skills')
    .select('id', { count: 'exact', head: true })
    .eq('business_id', bid).eq('built_in', true)
  if ((count ?? 0) > 0) return
  // I6 — enable by default per the business's industry (universal skills always; industry-specific
  // where matched; null industry → only universal). Owner can still toggle via PUT.
  const { data: biz } = await supabaseAdmin.from('businesses').select('industry').eq('id', bid).maybeSingle()
  const industry = (biz?.industry as string | null) ?? null
  await supabaseAdmin.from('aria_skills').insert(BUILT_IN_SKILLS.map(s => ({
    business_id: bid,
    name: s.name,
    icon: s.icon,
    description: s.description,
    system_prompt_addition: s.system_prompt_addition,
    built_in: true,
    enabled: skillEnabledForIndustry(s.name, industry),
  })))
}

// GET — list this business's skills, seeding built-ins on first visit
async function _GET(_req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  await ensureBuiltInSeeded(bid)
  const { data, error } = await supabaseAdmin.from('aria_skills')
    .select('id, name, icon, description, system_prompt_addition, built_in, enabled, created_at, kind, data_scope')
    .eq('business_id', bid)
    .order('built_in', { ascending: false })
    .order('created_at', { ascending: true })
  // PARITY-10 — read the error (RULE 7): an empty list here used to be indistinguishable from "no skills".
  if (error) return NextResponse.json({ error: 'Could not load skills' }, { status: 500 })
  // PARITY-10 P1/P2 — additive: each row says whether it is a taught job (its slash + steps), and the
  // built-in JOB skills ride alongside (code, not rows: they exist for every business, nothing to seed).
  const skills = (data ?? []).map(r => {
    const { data_scope, ...rest } = r as typeof r & { data_scope: unknown }
    const taught = isTaughtRow({ data_scope }) ? (data_scope as TaughtScope).taught : null
    return { ...rest, taught: taught ? { slash: taught.slash, steps: taught.steps, base: taught.base } : null }
  })
  return NextResponse.json({ skills, job_skills: JOB_SKILLS.map(jobSkillCard) })
}

// POST — create a custom skill
async function _POST(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateOptionalBody(req, CreateSkillBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const name = (body.name ?? '').trim().slice(0, 80)
  const sysAdd = (body.system_prompt_addition ?? '').trim().slice(0, 1000)
  if (!name || !sysAdd) return NextResponse.json({ error: 'name and system_prompt_addition required' }, { status: 400 })

  // Cap custom skills at 20 per business to prevent runaway
  const { count } = await supabaseAdmin.from('aria_skills')
    .select('id', { count: 'exact', head: true })
    .eq('business_id', bid).eq('built_in', false)
  if ((count ?? 0) >= 20) {
    return NextResponse.json({ error: 'Custom skill limit reached (20). Delete one first.' }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin.from('aria_skills').insert({
    business_id: bid,
    name,
    icon: (body.icon ?? '').slice(0, 8) || null,
    description: (body.description ?? '').slice(0, 200) || null,
    system_prompt_addition: sysAdd,
    built_in: false,
    enabled: true,
  }).select('id, name, icon, description, system_prompt_addition, built_in, enabled, created_at').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ skill: data })
}

// PUT — toggle enabled or edit a custom skill
async function _PUT(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const parsed = await validateOptionalBody(req, UpdateSkillBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  // Only the enabled flag is editable on built-ins; everything else only on custom skills
  const { data: existing } = await supabaseAdmin.from('aria_skills')
    .select('id, built_in, name, data_scope').eq('id', body.id).eq('business_id', bid).maybeSingle()
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const patch: Record<string, unknown> = {}
  // PARITY-10 P2 — edit a taught skill's steps in plain words: the steps, the instructions the main lane is
  // told, and the card's description move together (one source of truth: data_scope.taught).
  if (body.steps && !existing.built_in && isTaughtRow(existing as { data_scope?: unknown })) {
    const name = body.name ? String(body.name).trim().slice(0, 80) : String((existing as { name?: string }).name ?? '')
    const edited = editTaughtScope((existing as { data_scope: TaughtScope }).data_scope, name, body.steps)
    if (!edited) return NextResponse.json({ error: 'A skill needs at least one step' }, { status: 400 })
    Object.assign(patch, edited)
  }
  if (body.enabled !== undefined) patch.enabled = !!body.enabled
  if (!existing.built_in) {
    if (body.name !== undefined) patch.name = String(body.name).trim().slice(0, 80)
    if (body.icon !== undefined) patch.icon = String(body.icon).slice(0, 8) || null
    if (body.description !== undefined) patch.description = String(body.description).slice(0, 200) || null
    if (body.system_prompt_addition !== undefined && !('system_prompt_addition' in patch)) {
      const v = String(body.system_prompt_addition).trim().slice(0, 1000)
      if (!v) return NextResponse.json({ error: 'system_prompt_addition cannot be empty' }, { status: 400 })
      patch.system_prompt_addition = v
    }
  }
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'No changes' }, { status: 400 })

  // PARITY-10 — the update's error is read (RULE 7): an edit that did not land no longer answers ok.
  const { error: upErr } = await supabaseAdmin.from('aria_skills').update(patch).eq('id', body.id).eq('business_id', bid)
  if (upErr) return NextResponse.json({ error: 'Could not save the change' }, { status: 500 })
  return NextResponse.json({ ok: true })
}

// DELETE — only custom skills (built-ins are protected)
async function _DELETE(req: Request, _context: unknown, { businessId: bid }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const { data: existing } = await supabaseAdmin.from('aria_skills')
    .select('id, built_in').eq('id', id).eq('business_id', bid).maybeSingle()
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (existing.built_in) return NextResponse.json({ error: 'Built-in skills cannot be deleted — toggle off instead' }, { status: 400 })

  must(await supabaseAdmin.from('aria_skills').delete().eq('id', id).eq('business_id', bid), 'aria_skills delete')
  return NextResponse.json({ ok: true })
}

export const GET    = withBusinessContext('aria/skills', _GET)
export const POST   = withBusinessContext('aria/skills', _POST)
export const PUT    = withBusinessContext('aria/skills', _PUT)
export const DELETE = withBusinessContext('aria/skills', _DELETE)
