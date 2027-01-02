import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { saveOnlineSettings } from '@/lib/ordering/public-ordering'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { userCanUseBusiness } from '@/lib/auth/get-bid'

// M21 — the two online-ordering switches. The handler copies only real booleans and keeps its own messages.
const MenuSettingsPatchBody = z.object({
  online_ordering_enabled: z.unknown(),
  accept_orders: z.unknown(),
}).passthrough()

// Auth helper: verifies user owns business
async function getBid() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  // Try user_active_business first, then fall back to businesses table
  const { data: active } = await supabase
    .from('user_active_business')
    .select('business_id')
    .eq('user_id', user.id)
    .maybeSingle()
  if (active?.business_id && await userCanUseBusiness(user.id, active.business_id as string)) return active.business_id as string
  const { data: biz } = await supabase
    .from('businesses')
    .select('id')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  return (biz?.id as string | null) ?? null
}

export async function GET() {
  const bid = await getBid()
  if (!bid) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // EXTERNAL-1 — pos_online_settings is what the public menu and the order route read. This tab showed and
  // saved two columns on businesses that nothing public ever looked at, so its switch did nothing.
  const [{ data, error }, pub] = await Promise.all([
    supabaseAdmin.from('businesses').select('id,name').eq('id', bid).maybeSingle(),
    supabaseAdmin.from('pos_online_settings').select('enabled, accept_orders').eq('business_id', bid).maybeSingle(),
  ])

  if (error || pub.error) {
    return NextResponse.json({ error: (error ?? pub.error)!.message }, { status: 500 })
  }

  return NextResponse.json({
    settings: {
      online_ordering_enabled: pub.data?.enabled ?? false,
      accept_orders: pub.data?.accept_orders ?? true,
      business_name: data?.name ?? null,
    },
  })
}

export async function PATCH(req: Request) {
  const bid = await getBid()
  if (!bid) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const parsed = await validateBody(req, MenuSettingsPatchBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data

  const update: Record<string, unknown> = {}
  if (typeof body.online_ordering_enabled === 'boolean') {
    update.online_ordering_enabled = body.online_ordering_enabled
  }
  if (typeof body.accept_orders === 'boolean') {
    update.accept_orders = body.accept_orders
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 })
  }

  const { error } = await supabaseAdmin
    .from('businesses')
    .update(update)
    .eq('id', bid)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  const pubError = await saveOnlineSettings(bid, {
    ...(typeof body.online_ordering_enabled === 'boolean' ? { enabled: body.online_ordering_enabled } : {}),
    ...(typeof body.accept_orders === 'boolean' ? { accept_orders: body.accept_orders } : {}),
  })
  if (pubError) return NextResponse.json({ error: pubError }, { status: 500 })

  return NextResponse.json({ ok: true })
}