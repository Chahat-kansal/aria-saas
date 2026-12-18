export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { getBid } from '@/lib/auth/get-bid'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — a new skill or area (no in-repo caller, so every field is left wide). The handler keeps its own messages.
const SkillBody = z.object({
  kind: z.unknown(),
  name: z.unknown(),
  outlet_id: z.unknown(),
  description: z.unknown(),
  color: z.unknown(),
}).passthrough()

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ skills: [], areas: [] })

  const [skillsQ, areasQ] = await Promise.all([
    supabase.from('staff_skills').select('*').eq('business_id', bid).order('sort_order'),
    supabase.from('staff_areas').select('*').eq('business_id', bid).eq('is_active', true).order('sort_order'),
  ])
  return NextResponse.json({ skills: skillsQ.data ?? [], areas: areasQ.data ?? [] })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  const parsed = await validateOptionalBody(req, SkillBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const kind = String(body.kind ?? 'skill')
  const name = String(body.name ?? '').trim()
  if (!name) return NextResponse.json({ error: 'name required' }, { status: 400 })

  if (kind === 'area') {
    const { data, error } = await supabase.from('staff_areas').insert({
      business_id: bid, outlet_id: body.outlet_id ?? null,
      name, description: body.description ?? null, color: body.color ?? '#6366f1',
    }).select('*').single()
    if (error) return NextResponse.json({ error: error.message }, { status: (error as { code?: string }).code === '23505' ? 409 : 500 })
    return NextResponse.json({ area: data }, { status: 201 })
  }

  const { data, error } = await supabase.from('staff_skills').insert({
    business_id: bid, name, description: body.description ?? null, color: body.color ?? '#6366f1',
  }).select('*').single()
  if (error) return NextResponse.json({ error: error.message }, { status: (error as { code?: string }).code === '23505' ? 409 : 500 })
  return NextResponse.json({ skill: data }, { status: 201 })
}

export const GET = withErrorCapture('staff/skills', _GET)
export const POST = withErrorCapture('staff/skills', _POST)
