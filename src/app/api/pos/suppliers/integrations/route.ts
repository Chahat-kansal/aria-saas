export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — connect or disconnect a supplier. The handler keeps its own 'missing_required' reply.
const SupplierIntegrationBody = z.object({
  supplier_key: z.string().nullish(),
  account_number: z.string().nullish(),
  contact_email: z.string().nullish(),
  contact_name: z.string().nullish(),
  contact_phone: z.string().nullish(),
  notes: z.string().nullish(),
  action: z.string().nullish(),
}).passthrough()

async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from('user_active_business').select('business_id').eq('user_id', userId).maybeSingle()
  if (active?.business_id) return active.business_id as string
  const { data } = await supabase.from('businesses').select('id').eq('user_id', userId).eq('is_active', true).limit(1).maybeSingle()
  return data?.id ?? null
}

async function _GET() {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ integrations: [] })

  const { data } = await supabase
    .from('pos_oauth_integrations')
    .select('*')
    .eq('business_id', bid)
    .order('created_at', { ascending: false })

  return NextResponse.json({ integrations: data ?? [] })
}

async function _POST(request: NextRequest) {
  const parsed = await validateBody(request, SupplierIntegrationBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { supplier_key, account_number, contact_email, contact_name, contact_phone, notes, action } = body

  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const bid = await getBid(supabase, user.id)
  if (!bid) return NextResponse.json({ error: 'no_business' }, { status: 404 })

  if (action === 'disconnect' && supplier_key) {
    // REPAIR-6 P2 — 'disconnected' is rejected by pos_oauth_integrations_status_check; 'revoked' is the
    // allowed value (PARITY-11's Slack fix). The error is read: a failed disconnect is no longer an ok.
    const { error: discErr } = await supabase
      .from('pos_oauth_integrations')
      .update({ status: 'revoked', updated_at: new Date().toISOString() })
      .eq('business_id', bid)
      .eq('integration_key', supplier_key)
    if (discErr) return NextResponse.json({ error: discErr.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  }

  if (!supplier_key || !contact_email) {
    return NextResponse.json({ error: 'missing_required' }, { status: 400 })
  }

  const { data, error } = await supabase
    .from('pos_oauth_integrations')
    .upsert({
      business_id: bid,
      integration_key: supplier_key,
      external_account_id: account_number ?? null,
      external_account_name: contact_name ?? null,
      config: { contact_email, contact_phone: contact_phone ?? null, notes: notes ?? null },
      status: 'connected',
      updated_at: new Date().toISOString(),
    }, { onConflict: 'business_id,integration_key' })
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ integration: data })
}

export const GET = withErrorCapture('pos/suppliers/integrations', _GET)
export const POST = withErrorCapture('pos/suppliers/integrations', _POST)
