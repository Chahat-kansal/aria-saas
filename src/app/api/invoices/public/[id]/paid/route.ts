export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — the customer saying how they paid, with the invoice's own token. The handler keeps its
// own 'method must be cash or bank_transfer' and its 404 for a wrong token.
const InvoicePaidBody = z.object({
  method: z.string().nullish(),
  signature_token: z.string().nullish(),
}).passthrough()

async function _POST(req: Request, { params }: { params: { id: string } }) {
  const parsed = await validateOptionalBody(req, InvoicePaidBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const method = String(body.method ?? '').trim()
  if (!['cash', 'bank_transfer'].includes(method)) {
    return NextResponse.json({ error: 'method must be cash or bank_transfer' }, { status: 400 })
  }

  const { data: inv } = await supabaseAdmin
    .from('invoices')
    .select('id, status, signature_token')
    .eq('id', params.id)
    .maybeSingle()
  if (!inv) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  // SECURITY-P1 (H-07) — UUID alone used to be sufficient to flip any invoice's status; a financial
  // state transition must not be authorisable by a guessable/enumerable UUID. Same signature_token
  // the GET route and /sign now both require.
  const signatureToken = String(body.signature_token ?? '')
  if (!inv.signature_token || signatureToken !== inv.signature_token) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  if (inv.status === 'paid') return NextResponse.json({ ok: true, already_paid: true })

  await supabaseAdmin.from('invoices').update({
    status: 'pending_payment_confirm',
    payment_method_hint: method,
    updated_at: new Date().toISOString(),
  }).eq('id', params.id)

  return NextResponse.json({ ok: true })
}

export const POST = withErrorCapture('invoices/public/[id]/paid', _POST)
