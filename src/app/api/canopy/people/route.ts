export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'

/** CANOPY-OS-1 — the names on the lock screen. Names only: who somebody is gets decided by their PIN, not by the face they tap. */
async function _GET(_req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const [biz, staff] = await Promise.all([
    supabase.from('businesses').select('owner_name').eq('id', businessId).maybeSingle(),
    supabase.from('pos_staff').select('id, name').eq('business_id', businessId).eq('is_active', true).order('name').limit(24),
  ])
  if (biz.error || staff.error) { console.error('[canopy/people]', biz.error?.message ?? staff.error?.message); return NextResponse.json({ error: 'The names could not be read.' }, { status: 500 }) }
  return NextResponse.json({ owner: ((biz.data?.owner_name as string | null) ?? '').trim().split(' ')[0] || 'Owner', staff: (staff.data ?? []).map(s => ({ id: s.id as string, name: s.name as string })) })
}
export const GET = withBusinessContext('canopy/people', _GET)
