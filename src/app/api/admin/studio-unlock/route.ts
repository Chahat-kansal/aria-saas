export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// STUDIO-SPEND-GATE — Aria admin unlocks or locks paid Studio video for one business.
// The flag row is created the first time a business is unlocked, with no plans on it.
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { getAdminClient, isAdminEmail, logAdminAction } from '@/lib/admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { STUDIO_VIDEO_FLAG } from '@/lib/studio/paid-media-gate'

const UnlockBody = z.object({ business_id: z.string().uuid(), unlocked: z.boolean() })

async function adminUser() {
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  return user && isAdminEmail(user.email) ? user : null
}

async function readFlag(db: ReturnType<typeof getAdminClient>) {
  return db.from('feature_flags')
    .select('enabled_for_business_ids, disabled_for_business_ids, is_globally_enabled')
    .eq('flag_key', STUDIO_VIDEO_FLAG).maybeSingle()
}

async function _GET() {
  if (!(await adminUser())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const db = getAdminClient()
  const [flag, biz] = await Promise.all([
    readFlag(db),
    db.from('businesses').select('id, name').order('name').limit(1000),
  ])
  const error = flag.error ?? biz.error
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const on = new Set((flag.data?.enabled_for_business_ids as string[] | null) ?? [])
  const off = new Set((flag.data?.disabled_for_business_ids as string[] | null) ?? [])
  const all = !!flag.data?.is_globally_enabled
  return NextResponse.json({
    all_unlocked: all,
    businesses: (biz.data ?? []).map(b => ({ id: b.id, name: b.name, unlocked: !off.has(b.id) && (all || on.has(b.id)) })),
  })
}

async function _POST(req: Request) {
  const user = await adminUser()
  if (!user) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const parsed = await validateBody(req, UnlockBody)
  if ('error' in parsed) return parsed.error
  const { business_id, unlocked } = parsed.data

  const db = getAdminClient()
  const { data: biz, error: bizErr } = await db.from('businesses').select('id, name').eq('id', business_id).maybeSingle()
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 })
  if (!biz) return NextResponse.json({ error: 'Business not found' }, { status: 404 })

  const { data: flag, error: flagErr } = await readFlag(db)
  if (flagErr) return NextResponse.json({ error: flagErr.message }, { status: 500 })
  const without = (ids: unknown) => ((ids as string[] | null) ?? []).filter(id => id !== business_id)
  const on = without(flag?.enabled_for_business_ids)
  const off = without(flag?.disabled_for_business_ids)
  // When the flag is on for everyone, locking one business means naming it in the off list.
  if (unlocked) on.push(business_id)
  else if (flag?.is_globally_enabled) off.push(business_id)
  const lists = { enabled_for_business_ids: on, disabled_for_business_ids: off, updated_at: new Date().toISOString() }

  const { error } = flag
    ? await db.from('feature_flags').update(lists).eq('flag_key', STUDIO_VIDEO_FLAG)
    : await db.from('feature_flags').insert({
        ...lists, flag_key: STUDIO_VIDEO_FLAG, label: 'Studio AI video',
        description: 'Paid AI video in Aria Studio. Locked unless unlocked per business. Plans are ignored.',
        enabled_for_plans: [], is_globally_enabled: false,
      })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await logAdminAction({
    admin_email: user.email!, action: unlocked ? 'unlock_studio_video' : 'lock_studio_video',
    target_type: 'business', target_id: business_id, target_name: biz.name ?? undefined,
  })
  return NextResponse.json({ ok: true, business_id, unlocked })
}

export const GET = withErrorCapture('admin/studio-unlock', _GET)
export const POST = withErrorCapture('admin/studio-unlock', _POST)
