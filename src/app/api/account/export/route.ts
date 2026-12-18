export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { decryptCustomerPII } from '@/lib/aria/customer-pii'
import { recordDataExport } from '@/lib/security/export-watch'
import { hasValidStepUp, stepUpRequired } from '@/lib/auth/step-up'

async function _GET(req?: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // AUTH-HARDEN-1 P3 — a full export of the owner's data is a step-up action: a stolen session can
  // read pages one at a time, but it cannot walk off with everything in one file. Checked BEFORE the
  // rate limit, so an unconfirmed attempt never burns the owner's one export per hour.
  if (!req || !hasValidStepUp(req, user.id)) return stepUpRequired()

  // SEC-4 — rate limit: one export per hour per user (Australian Privacy Act DSAR abuse guard)
  const oneHourAgo = new Date(Date.now() - 3600_000).toISOString()
  const { data: recentExport } = await supabaseAdmin
    .from('admin_audit_log')
    .select('id')
    .eq('admin_email', user.email ?? '')
    .eq('action', 'data_export')
    .gte('created_at', oneHourAgo)
    .limit(1)
    .maybeSingle()
  if (recentExport) {
    return NextResponse.json({ error: 'Rate limited — one data export per hour. Try again later.' }, { status: 429 })
  }

  const { data: businesses } = await supabaseAdmin
    .from('businesses')
    .select('*')
    .eq('user_id', user.id)

  const businessIds = (businesses ?? []).map((b: { id: string }) => b.id)

  const [customers, sales, products, conversations] = businessIds.length > 0
    ? await Promise.all([
        supabaseAdmin.from('pos_customers').select('*').in('business_id', businessIds),
        supabaseAdmin.from('pos_sales').select('*').in('business_id', businessIds),
        supabaseAdmin.from('pos_products').select('*').in('business_id', businessIds),
        supabaseAdmin.from('aria_conversations').select('*').in('business_id', businessIds),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }]

  // SEC-4 — return decrypted PII (prefers ciphertext, falls back to retained plaintext) and
  // never leak the *_enc ciphertext columns into the export.
  const exportedCustomers = (customers.data ?? []).map((c: Record<string, unknown>) => {
    const pii = decryptCustomerPII(c, String(c.business_id ?? ''))
    const rest = { ...c }
    delete (rest as Record<string, unknown>).email_enc
    delete (rest as Record<string, unknown>).phone_enc
    delete (rest as Record<string, unknown>).name_enc
    delete (rest as Record<string, unknown>).notes_enc
    return { ...rest, ...pii }
  })

  const exportData = {
    exported_at: new Date().toISOString(),
    user_id: user.id,
    businesses: businesses ?? [],
    pos_customers: exportedCustomers,
    pos_sales: sales.data ?? [],
    pos_products: products.data ?? [],
    aria_conversations: conversations.data ?? [],
  }

  // SEC-4 Part 6 — audit this bulk PII read (who, when, which businesses)
  await supabaseAdmin.from('admin_audit_log').insert({
    admin_email: user.email ?? user.id,
    action: 'data_export',
    target_type: 'business',
    target_id: businessIds[0] ?? null,
    details: { business_ids: businessIds, customer_count: exportedCustomers.length },
    created_at: new Date().toISOString(),
  })

  // SCAM-5 — one activity-log entry (and, if large/out-of-hours, one owner card) PER business whose
  // customers left in this export. Watch-only; the export is returned regardless.
  for (const bizId of businessIds) {
    const n = exportedCustomers.filter(c => String((c as Record<string, unknown>).business_id ?? '') === bizId).length
    await recordDataExport({
      businessId: bizId, userId: user.id, actor: user.email ?? 'Your account',
      kind: 'customers', rowCount: n, source: 'Account data export (JSON)', request: req,
    })
  }

  return new NextResponse(JSON.stringify(exportData, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': 'attachment; filename="aria-data-export.json"',
    },
  })
}

export const GET = withErrorCapture('account/export', _GET)
// Australian Privacy Act DSAR — also expose as POST per SEC-4 spec (same handler)
export const POST = withErrorCapture('account/export', _GET)
