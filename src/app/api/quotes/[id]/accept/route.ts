export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { supabaseAdmin } from '@/lib/supabase-admin'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — the customer's name and the quote's view token. The handler keeps its own messages.
const AcceptQuoteBody = z.object({
  name: z.string().nullish(),
  token: z.string().nullish(),
}).passthrough()

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const { id } = params
  const parsed = await validateBody(req, AcceptQuoteBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  if (!body.name?.trim()) return NextResponse.json({ error: 'name required' }, { status: 400 })

  const { data: quote } = await supabaseAdmin
    .from('quotes')
    .select('id,business_id,status,customer_email,quote_amount,quote_breakdown,expires_at,token')
    .eq('id', id)
    .maybeSingle()
  if (!quote) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  // SECURITY-P1 (H-08) — UUID-only gate used to let anyone accept any quote as any name (binding
  // acceptance, fires emails). Reuses quotes.token — the same secret already gating the /quote/[token]
  // view page, so no new column/migration needed. A plain 404 (not 401/403) on mismatch avoids
  // confirming the quote id exists to a caller without the right token.
  if (!quote.token || body.token !== quote.token) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  if (quote.status === 'accepted') return NextResponse.json({ error: 'Already accepted' }, { status: 400 })
  if (quote.status === 'rejected') return NextResponse.json({ error: 'This quote was declined. Please ask for a new one.' }, { status: 400 })
  if (quote.expires_at && new Date(quote.expires_at as string) < new Date()) {
    return NextResponse.json({ error: 'Quote has expired' }, { status: 400 })
  }

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0] ?? null

  const { data, error } = await supabaseAdmin.from('quotes').update({
    status: 'accepted',
    accepted_at: new Date().toISOString(),
    accepted_by_name: body.name!.trim(),
    acceptance_ip: ip,
    updated_at: new Date().toISOString(),
    // Only the first acceptance counts, even if the button is pressed twice.
  }).eq('id', id).neq('status', 'accepted').select('id, status, accepted_at, accepted_by_name').maybeSingle()
  if (!error && !data) return NextResponse.json({ error: 'Already accepted' }, { status: 400 })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Email notifications
  const { data: biz } = await supabaseAdmin
    .from('businesses')
    .select('name,user_id')
    .eq('id', quote.business_id as string)
    .maybeSingle()

  const resendKey = process.env.RESEND_API_KEY
  if (resendKey && biz) {
    const bizName = (biz as { name: string; user_id: string }).name
    const from = process.env.RESEND_FROM_DOMAIN
      ? `${bizName} <quotes@${process.env.RESEND_FROM_DOMAIN}>`
      : `${bizName} <onboarding@resend.dev>`
    const qb = (quote.quote_breakdown ?? {}) as Record<string, unknown>
    const quoteNum = (qb.quoteNumber as string | undefined) ?? id.slice(0, 8)
    const total = Number(quote.quote_amount ?? 0)
    const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')
    const acceptedName = body.name!.trim().slice(0, 120)
    const acceptedDate = new Date().toLocaleString('en-AU', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Australia/Melbourne' })

    // Email customer
    if (quote.customer_email) {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from, to: quote.customer_email as string,
          subject: `Quote #${quoteNum} accepted — ${bizName}`,
          html: `<p>Hi ${esc(acceptedName)},</p><p>Thank you for accepting quote <strong>#${esc(quoteNum)}</strong> from <strong>${esc(bizName)}</strong>.</p><p><strong>Total: A$${total.toFixed(2)}</strong></p><p>Accepted: ${acceptedDate}</p><p>The ${bizName} team will be in touch soon to confirm next steps.</p>`,
        }),
      }).catch(() => {})
    }

    // Email owner
    const { data: { user } } = await supabaseAdmin.auth.admin.getUserById(
      (biz as { name: string; user_id: string }).user_id
    )
    if (user?.email) {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from, to: user.email,
          subject: `✅ Quote #${quoteNum} accepted by ${acceptedName}`,
          html: `<p>Your quote <strong>#${quoteNum}</strong> (A$${total.toFixed(2)}) has been accepted by <strong>${esc(acceptedName)}</strong>.</p><p>Accepted: ${acceptedDate}</p>`,
        }),
      }).catch(() => {})
    }
  }

  return NextResponse.json({ ok: true, quote: data })
}
