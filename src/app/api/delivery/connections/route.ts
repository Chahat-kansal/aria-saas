export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zFlag, zNumeric } from '@/lib/api/validate'
import { getBid } from '@/lib/auth/get-bid'
import { isShopOwner } from '@/lib/access/membership'

// M21 — connecting a delivery platform. The handler keeps its own 'platform required'.
const DeliveryConnectionBody = z.object({
  platform: z.string().nullish(),
  store_id: z.string().nullish(),
  store_name: z.string().nullish(),
  commission_rate: zNumeric.nullish(),
  auto_accept: zFlag.nullish(),
}).passthrough()

// M21 — an edit to one connection. `id` picks the row.
// LIVE-REPAIR-3 B3 — every other key used to be passed straight to the update, so a request could
// rewrite business_id, webhook_secret or api_key_encrypted. The writable list is the
// third_party_delivery_connections columns from src/types/database.types.ts minus id, business_id,
// created_at, updated_at (set below), webhook_secret and api_key_encrypted — everything that was
// writable before and is not protected stays writable (RULE 0). Other keys are accepted and ignored.
const DELIVERY_CONNECTION_PATCH_FIELDS = [
  'auto_accept', 'auto_print', 'commission_rate', 'connected_at', 'error_message', 'last_synced_at',
  'menu_sync_enabled', 'platform', 'status', 'store_id', 'store_name',
] as const
const ACCOUNT_FIELDS = new Set(['platform', 'store_id', 'store_name', 'status', 'connected_at', 'commission_rate'])
const DeliveryConnectionPatchBody = z.object({
  id: z.string().nullish(),
  auto_accept: zFlag.nullish(),
  auto_print: zFlag.nullish(),
  commission_rate: zNumeric.nullish(),
  connected_at: z.string().nullish(),
  error_message: z.string().nullish(),
  last_synced_at: z.string().nullish(),
  menu_sync_enabled: zFlag.nullish(),
  platform: z.string().nullish(),
  status: z.string().nullish(),
  store_id: z.string().nullish(),
  store_name: z.string().nullish(),
}).passthrough()


async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ connections: [] })
  // LIVE-REPAIR-3 — a read error used to come back as an empty list.
  const { data, error } = await supabaseAdmin.from('third_party_delivery_connections').select('*').eq('business_id', bid).order('platform')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ connections: data ?? [] })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 })
  if (!(await isShopOwner(user.id, bid))) return NextResponse.json({ error: 'Only the owner can connect a delivery app.' }, { status: 403 })
  const parsed = await validateBody(req, DeliveryConnectionBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { platform, store_id, store_name, commission_rate, auto_accept } = body
  if (!platform) return NextResponse.json({ error: 'platform required' }, { status: 400 })
  const { data, error } = await supabaseAdmin.from('third_party_delivery_connections').upsert({
    business_id: bid, platform, store_id: store_id || null, store_name: store_name || null,
    commission_rate: commission_rate ?? 30, auto_accept: auto_accept ?? false,
    status: store_id ? 'connected' : 'pending', updated_at: new Date().toISOString(),
    connected_at: store_id ? new Date().toISOString() : null,
  }, { onConflict: 'business_id,platform' }).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ connection: data })
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 404 })
  const parsed = await validateBody(req, DeliveryConnectionPatchBody)
  if ('error' in parsed) return parsed.error
  const { id, ...rest } = parsed.data
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  // A manager runs the orders (accept, print, menu). Which account it is, and what it charges, is the owner's.
  if (Object.keys(rest).some(k => ACCOUNT_FIELDS.has(k)) && !(await isShopOwner(user.id, bid))) return NextResponse.json({ error: 'Only the owner can change which delivery account this is.' }, { status: 403 })
  const updates: Record<string, unknown> = {}
  for (const k of DELIVERY_CONNECTION_PATCH_FIELDS) if (k in rest) updates[k] = (rest as Record<string, unknown>)[k]
  updates.updated_at = new Date().toISOString()
  const { data, error } = await supabaseAdmin.from('third_party_delivery_connections').update(updates).eq('id', id).eq('business_id', bid).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ connection: data })
}

export const GET = withErrorCapture('delivery/connections', _GET)
export const POST = withErrorCapture('delivery/connections', _POST)
export const PATCH = withErrorCapture('delivery/connections', _PATCH)
