export const dynamic = 'force-dynamic'
import { createClient } from '@/lib/supabase-fresh'
import { NextResponse } from 'next/server'
import { rewardsName } from '@/lib/brand/brand'
import { resolveBusinessId } from '@/lib/aria/resolve-business'

type Params = { params: Promise<{ business_id: string }> | { business_id: string } }

export async function GET(_req: Request, { params }: Params) {
  const { business_id } = 'then' in params ? await params : params
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
  const realId = await resolveBusinessId(db, business_id)
  if (!realId) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const [{ data: biz }, { data: config }, { data: till }] = await Promise.all([
    db.from('businesses').select('name, industry, slug, logo_url, loyalty_program_name').eq('id', realId).eq('is_active', true).maybeSingle(),
    db.from('pos_loyalty_config')
      .select('program_enabled,program_type,points_per_dollar,stamps_to_reward,stamp_reward_text,public_enrol_enabled,tier_silver_points,tier_gold_points,tier_platinum_points')
      .eq('business_id', realId).maybeSingle(),
    db.from('pos_settings').select('loyalty_program_name').eq('business_id', realId).maybeSingle(),
  ])
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // Return the config even when enrolment is off — the page renders a friendly
  // "coming soon" state from public_enrol_enabled rather than 404ing.
  const { loyalty_program_name: _chosen, ...shown } = biz
  return NextResponse.json({ business: { ...shown, program_name: rewardsName(biz, till?.loyalty_program_name) }, config: config ?? null })
}
