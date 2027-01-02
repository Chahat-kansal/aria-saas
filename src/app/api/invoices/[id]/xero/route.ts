export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { openXero, sealRenewedToken } from '@/lib/integrations/token-store'
import { withErrorCapture } from '@/lib/api/with-error-capture'

const SENT = 'invoice.sent_to_xero' as const

async function refreshXeroToken(refreshToken: string): Promise<{ access_token: string; refresh_token: string } | null> {
  const clientId = process.env.XERO_CLIENT_ID
  const clientSecret = process.env.XERO_CLIENT_SECRET
  if (!clientId || !clientSecret) return null

  const res = await fetch('https://identity.xero.com/connect/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64'),
    },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken }),
  })
  if (!res.ok) return null
  const d = await res.json()
  return { access_token: d.access_token, refresh_token: d.refresh_token }
}

async function _POST(_req: Request, { params }: { params: { id: string } }) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: inv } = await supabaseAdmin.from('invoices').select('*').eq('id', params.id).maybeSingle()
  if (!inv) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: biz } = await supabase.from('businesses')
    .select('id, name, xero_refresh_token, xero_access_token, xero_tenant_id, xero_connected_at')
    .eq('id', inv.business_id).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!biz.xero_connected_at || !biz.xero_refresh_token) return NextResponse.json({ error: 'Xero not connected' }, { status: 400 })

  // The Xero id used to be written to a column invoices does not have, so nothing was kept and pressing the button again made a
  // second invoice in Xero. If the look fails, nothing is sent: a double invoice is worse than trying again.
  const { data: sent, error: sentErr } = await supabaseAdmin.from('audit_logs').select('created_at').eq('business_id', biz.id).eq('action', SENT).eq('resource_id', params.id).limit(1)
  if (sentErr) return NextResponse.json({ error: 'Aria could not check whether this invoice is already in Xero, so it was not sent. Try again.' }, { status: 503 })
  if (sent?.length) return NextResponse.json({ error: `This invoice went to Xero on ${String(sent[0].created_at).slice(0, 10).split('-').reverse().join('/')}. Change it there.` }, { status: 409 })

  const tokens = await refreshXeroToken((await openXero(biz)).xero_refresh_token ?? '')
  if (!tokens) return NextResponse.json({ error: 'Xero token refresh failed' }, { status: 502 })

  await supabaseAdmin.from('businesses').update({
    xero_access_token: sealRenewedToken(tokens.access_token, biz.id),
    xero_refresh_token: sealRenewedToken(tokens.refresh_token, biz.id),
  }).eq('id', biz.id)

  const { data: lines } = await supabaseAdmin
    .from('invoice_line_items').select('*').eq('invoice_id', params.id).order('position')

  const xeroInvoice = {
    Type: 'ACCREC',
    InvoiceNumber: inv.invoice_number,
    Reference: inv.id,
    Contact: { Name: inv.bill_to_name, EmailAddress: inv.bill_to_email ?? '' },
    Date: (inv.issue_date as string | null)?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
    DueDate: (inv.due_date as string | null)?.slice(0, 10) ?? '',
    Status: inv.status === 'paid' ? 'PAID' : 'AUTHORISED',
    LineAmountTypes: 'EXCLUSIVE',
    LineItems: (lines ?? []).map(l => ({
      Description: l.description,
      Quantity: Number(l.quantity) || 1,
      UnitAmount: Number(l.unit_price) || 0,
      TaxType: l.gst_applicable ? 'OUTPUT' : 'NONE',
      AccountCode: '200',
    })),
  }

  const xeroRes = await fetch('https://api.xero.com/api.xro/2.0/Invoices', {
    method: 'PUT',
    headers: {
      Authorization: 'Bearer ' + tokens.access_token,
      'Xero-Tenant-Id': biz.xero_tenant_id as string,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ Invoices: [xeroInvoice] }),
  })

  if (!xeroRes.ok) {
    const errText = await xeroRes.text().catch(() => xeroRes.statusText)
    return NextResponse.json({ error: 'Xero API error: ' + errText }, { status: 502 })
  }

  const xeroData = await xeroRes.json()
  const xeroInvId = xeroData?.Invoices?.[0]?.InvoiceID as string | undefined

  // Kept in audit_logs, the record sentBefore() reads. If it could not be kept, the reply says so.
  let saved = false
  if (xeroInvId) saved = !(await logAuditEvent(supabaseAdmin, { businessId: biz.id, userId: user.id, action: SENT, resourceType: 'invoice', resourceId: params.id, metadata: { xero_invoice_id: xeroInvId } })).error

  return NextResponse.json({ ok: true, xero_invoice_id: xeroInvId, ...(saved ? {} : { warning: 'Sent to Xero, but Aria could not record it. Do not send it again.' }) })
}

export const POST = withErrorCapture('invoices/[id]/xero', _POST)
