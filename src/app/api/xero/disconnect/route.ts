export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'

export async function POST() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: biz } = await supabaseAdmin
    .from('businesses')
    .select('id')
    .eq('user_id', user.id)
    .single()
  if (!biz) return NextResponse.json({ error: 'No business found' }, { status: 404 })

  // REPAIR-6 P2 — both writes' errors are read (RULE 7). Before, a failed disconnect still answered ok.
  const { error: bizErr } = await supabaseAdmin
    .from('businesses')
    .update({
      xero_access_token: null,
      xero_refresh_token: null,
      xero_tenant_id: null,
      xero_connected_at: null,
    })
    .eq('id', biz.id)
  if (bizErr) return NextResponse.json({ error: 'Disconnect failed: ' + bizErr.message }, { status: 500 })

  // REPAIR-6 P2 — 'disconnected' is NOT in pos_oauth_integrations_status_check
  // (pending|authorising|connected|revoked|error|token_expired — dumped live 21 Dec 2026), so Postgres
  // rejected this whole update and the row stayed 'connected'. 'revoked' is the CHECK's word for it —
  // the same value PARITY-11 used for the Slack disconnect (connector-tokens.ts clearConnectorTokens).
  const { error: intErr } = await supabaseAdmin
    .from('pos_oauth_integrations')
    .update({ status: 'revoked', updated_at: new Date().toISOString() })
    .eq('business_id', biz.id)
    .eq('integration_key', 'xero')
  if (intErr) return NextResponse.json({ error: 'Disconnect failed: ' + intErr.message }, { status: 500 })

  return NextResponse.json({ ok: true })
}
