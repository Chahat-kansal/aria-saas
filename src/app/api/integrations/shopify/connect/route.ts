export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { getShopifyOAuthUrl } from '@/lib/integrations/shopify'
import { supabaseAdmin } from '@/lib/supabase-admin'

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string): Promise<string | null> {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET(req: Request) {
  const url = new URL(req.url)
  const shop = url.searchParams.get('shop') ?? ''
  if (!shop) return NextResponse.json({ error: 'shop parameter required' }, { status: 400 })

  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.redirect(new URL('/login', req.url))
  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'No business' }, { status: 400 })

  // FIX-SECURITY-LEFTOVERS-1 (20 Dec 2026) — the stored nonce was `${bid}:${Date.now()}`: business
  // ids are public (kiosk URLs) and a millisecond timestamp is guessable, so the callback's
  // auth_state_token match (its ONLY binding — it has no session check) could be forged to attach an
  // attacker's account to a business with a pending connect. Now 192 random bits. Hex has no ':', so
  // the callback's state.split(':') parsing is unchanged.
  const state = `${bid}:${randomBytes(24).toString('hex')}`
  await supabaseAdmin.from('pos_oauth_integrations').upsert({
    business_id: bid,
    integration_key: 'shopify',
    status: 'pending',
    auth_state_token: state,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'business_id,integration_key' })

  return NextResponse.redirect(getShopifyOAuthUrl(shop, state))
}

export const GET = withErrorCapture('integrations/shopify/connect', _GET)
