export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { allRows, orStop } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { refreshXeroToken, getXeroTenants } from '@/lib/integrations/oauth-clients/xero'
import { encryptFieldSafe, decryptFieldSafe } from '@/lib/encryption'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'
import { sumSaleGst } from '@/lib/pos/sales-stats'
import { REPORTABLE_STATUSES } from '@/lib/pos/revenue'

// M21 — which day to push to Xero (the handler defaults to yesterday).
const XeroSyncBody = z.object({
  date: z.string().nullish(),
}).passthrough()

async function _POST(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  // Get sync date from body (default yesterday)
  const parsed = await validateOptionalBody(req, XeroSyncBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const syncDate = body.date ?? new Date(Date.now() - 86400000).toISOString().split('T')[0]

  // Get Xero integration
  const { data: integration, error: intErr } = await supabaseAdmin
    .from('pos_oauth_integrations')
    .select('*')
    .eq('business_id', bid)
    .eq('integration_key', 'xero')
    .eq('status', 'connected') // the table's word for it; 'active' never matched, so Xero always read as not connected
    .maybeSingle()

  if (intErr) return NextResponse.json({ error: intErr.message }, { status: 500 })
  if (!integration) return NextResponse.json({ error: 'Xero not connected. Connect via Setup → Integrations.' }, { status: 400 })

  // SECURITY-RESIDUE-FIX-1 PART 4 — this refresh used to read/write both token columns as plain
  // text with no encrypt/decrypt call at all. decryptFieldSafe dual-reads (passes a still-plaintext
  // stored refresh_token through unchanged, decrypts once this row has been through a write under
  // the new path); the refreshed pair is now always written back encrypted, per-business, via the
  // same AES-256-GCM helper (src/lib/encryption.ts) Square/Slack already use.
  let accessToken = decryptFieldSafe(integration.access_token_encrypted as string | null, bid) ?? (integration.access_token_encrypted as string)
  try {
    const storedRefreshToken = decryptFieldSafe(integration.refresh_token_encrypted as string | null, bid) ?? (integration.refresh_token_encrypted as string)
    const refreshed = await refreshXeroToken(storedRefreshToken)
    accessToken = refreshed.access_token
    // Update stored token
    await supabaseAdmin.from('pos_oauth_integrations').update({
      access_token_encrypted: encryptFieldSafe(refreshed.access_token, bid),
      refresh_token_encrypted: encryptFieldSafe(refreshed.refresh_token, bid),
      token_expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
    }).eq('id', integration.id)
  } catch {
    return NextResponse.json({ error: 'Xero token expired. Please reconnect via Setup → Integrations.' }, { status: 401 })
  }

  // Get Xero tenant (organisation)
  let tenantId = integration.external_account_id as string | null
  if (!tenantId) {
    const tenants = await getXeroTenants(accessToken)
    tenantId = tenants[0]?.tenantId ?? null
    if (tenantId) await supabaseAdmin.from('pos_oauth_integrations').update({ external_account_id: tenantId }).eq('id', integration.id)
  }
  if (!tenantId) return NextResponse.json({ error: 'No Xero organisation found' }, { status: 400 })

  // Fetch day's sales
  const dayStart = `${syncDate}T00:00:00.000Z`
  const dayEnd   = `${syncDate}T23:59:59.999Z`

  const { data: sales } = await orStop(allRows(supabaseAdmin
    .from('pos_sales')
    .select('id, total_amount, tax_amount, tax_total, subtotal, payment_method, status')
    .eq('business_id', bid)
    // FIX-ROUND-6 P1 (RULE 6) — revenue rail: completed + refunded rows, so refunds still net out; held carts, open tabs and part-paid splits no longer count — daily receipts journal (refund rows net, as before).
    .in('status', REPORTABLE_STATUSES)
    .gte('created_at', dayStart)
    .lte('created_at', dayEnd).order('id')))

  if (!sales?.length) return NextResponse.json({ ok: true, synced: 0, message: 'No sales found for this date' })

  // Summarise
  const totalRevenue = sales.reduce((s, x) => s + Number(x.total_amount ?? 0), 0)
  // SUBSTRATE-1 FIX A — GST from the column the BAS export reads (tax_amount; tax_total is never
  // written, so this used to post a $0 GST line and book the whole GST-inclusive total as revenue).
  // A sale whose GST is unknown is not posted as $0: the day is refused, not half-posted.
  const gst = sumSaleGst(sales)
  if (gst.unknown.length > 0) {
    return NextResponse.json({
      error: `GST is not recorded on ${gst.unknown.length} of ${sales.length} sales for ${syncDate} — not syncing a $0 GST figure to Xero.`,
      unknown_gst_sale_ids: gst.unknown.slice(0, 50),
    }, { status: 422 })
  }
  const totalTax     = gst.total
  const totalEx      = totalRevenue - totalTax
  const byMethod: Record<string, number> = {}
  for (const s of sales) {
    const m = String(s.payment_method ?? 'other')
    byMethod[m] = (byMethod[m] ?? 0) + Number(s.total_amount ?? 0)
  }

  // Push to Xero as a manual journal entry (daily sales summary)
  const xeroDate = syncDate  // YYYY-MM-DD

  const journalLines = [
    // Debit accounts receivable / cash for total (by payment method)
    ...Object.entries(byMethod).map(([method, amount]) => ({
      LineAmount: amount,
      AccountCode: method === 'cash' ? '090' : '091',  // Cash / EFTPOS accounts
      Description: `${method.toUpperCase()} receipts — ${syncDate}`,
      TaxType: 'NONE',
    })),
    // Credit sales revenue (excl GST)
    {
      LineAmount: -totalEx,
      AccountCode: '200',  // Sales Revenue
      Description: `Daily sales revenue — ${syncDate} (${sales.length} transactions)`,
      TaxType: 'NONE',
    },
    // Credit GST collected
    ...(totalTax > 0 ? [{
      LineAmount: -totalTax,
      AccountCode: '820',  // GST Collected
      Description: `GST collected — ${syncDate}`,
      TaxType: 'NONE',
    }] : []),
  ]

  const journalPayload = {
    Date: xeroDate,
    Narration: `Aria POS — Daily Sales Summary ${syncDate} (${sales.length} sales, $${totalRevenue.toFixed(2)} total)`,
    JournalLines: journalLines,
  }

  const xeroRes = await fetch('https://api.xero.com/api.xro/2.0/ManualJournals', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Xero-tenant-id': tenantId,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify({ ManualJournals: [journalPayload] }),
  })

  const xeroData = await xeroRes.json() as { ManualJournals?: Array<{ ManualJournalID?: string }>; Status?: string; Message?: string }

  if (!xeroRes.ok || xeroData.Status === 'ERROR') {
    console.error('[xero-sync] Xero API error:', JSON.stringify(xeroData).slice(0, 500))
    return NextResponse.json({
      error: `Xero rejected the sync: ${xeroData.Message ?? JSON.stringify(xeroData).slice(0, 200)}`,
      hint: 'Check account codes 090 (Cash), 091 (EFTPOS), 200 (Sales), 820 (GST) exist in your Xero chart of accounts.'
    }, { status: 400 })
  }

  const journalId = xeroData.ManualJournals?.[0]?.ManualJournalID

  // Log sync
  const { error: stampErr } = await supabaseAdmin.from('pos_oauth_integrations').update({
    last_sync_at: new Date().toISOString(),
  }).eq('id', integration.id)
  if (stampErr) console.error('[xero-sync] sent, but the time was not saved:', stampErr.message)

  return NextResponse.json({
    ok: true,
    synced: sales.length,
    total: totalRevenue,
    xero_journal_id: journalId,
    message: `Synced ${sales.length} sales ($${totalRevenue.toFixed(2)}) to Xero for ${syncDate}`,
  })
}

export const POST = withBusinessContext('pos/xero-sync', _POST)
