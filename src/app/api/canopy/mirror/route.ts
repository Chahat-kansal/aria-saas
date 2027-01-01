export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { createHmac } from 'crypto'
import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { deriveBusinessKey } from '@/lib/encryption'

/**
 * CANOPY-MIRROR-1 — where the shop's screen is sent and the key it is sealed with. Both sides sign in as the owner and ask here, so nobody
 * else learns either. Both change at midnight UTC. The service that carries the pictures only ever holds sealed ones.
 */
async function _GET(_req: Request, _c: unknown, { supabase, businessId, userId }: BusinessContext) {
  const { data, error } = await supabase.from('businesses').select('id').eq('id', businessId).eq('user_id', userId).maybeSingle()
  if (error) { console.error('[canopy/mirror]', error.message); return NextResponse.json({ error: 'That could not be checked.' }, { status: 500 }) }
  if (!data) return NextResponse.json({ error: 'Only the owner can watch the shop.' }, { status: 403 })
  const day = new Date().toISOString().slice(0, 10), make = (what: string) => createHmac('sha256', deriveBusinessKey(businessId)).update(`canopy-mirror-v1:${what}:${day}`).digest('hex')
  return NextResponse.json({ topic: 'canopy-' + make('topic').slice(0, 40), key: make('key'), until: Date.parse(day) + 86_400_000 }, { headers: { 'Cache-Control': 'no-store' } })
}
export const GET = withBusinessContext('canopy/mirror', _GET)
