export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext } from '@/lib/api/with-error-capture'
import { listConnections } from '@/lib/connectors/vault'
import { buildCards } from '@/lib/connectors/directory'

/**
 * PARITY-11 P1 — GET /api/connectors → the Settings › Connections directory for the caller's own
 * business: one card per service with its state, what Aria may read/do in plain words, and per-tool
 * permissions when connected. Never a token, ciphertext, state token or env VALUE — only env-derived
 * "needs setup" states. Business comes from the session (withBusinessContext), never the query.
 */
async function _GET(_req: Request, _ctx: unknown, biz: { businessId: string }) {
  let rows
  try { rows = await listConnections(biz.businessId) } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
  const { data: shop, error } = await supabaseAdmin.from('shopify_connections')
    .select('store_url, access_token').eq('business_id', biz.businessId).limit(1).maybeSingle()
  if (error) console.error('[connectors] shopify read failed:', error.message)
  const cards = buildCards(rows, { shopifyConnected: !!shop?.access_token, shopifyStore: (shop?.store_url as string | null) ?? null })
  return NextResponse.json({ connectors: cards })
}

export const GET = withBusinessContext('connectors', _GET)
