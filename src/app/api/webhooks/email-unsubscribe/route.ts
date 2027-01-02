export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { createElement } from 'react'
import { render } from '@react-email/render'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { suppressEmail } from '@/lib/external-apis'
import { verifyUnsubToken } from '@/lib/unsubscribe-token'
import { rateLimit, tooManyRequests, clientIp } from '@/lib/security/rate-limit'
import { UnsubscribedPage } from '@/emails/UnsubscribedPage'

// MSG-COMPLIANCE-2 — email List-Unsubscribe One-Click endpoint. The token (minted by sendEmail) is
// HMAC-signed and carries business + customer/email, so it can't be forged to suppress an arbitrary
// address. POST handles the RFC 8058 one-click unsubscribe; GET handles a human clicking the footer link.

async function handle(token: string | null): Promise<{ status: number; ok: boolean; error?: string }> {
  if (!token) return { status: 400, ok: false, error: 'missing token' }
  const p = verifyUnsubToken(token)
  if (!p) return { status: 400, ok: false, error: 'invalid token' }

  let email = p.e ?? null
  if (!email && p.c) {
    const { data: c } = await supabaseAdmin.from('pos_customers').select('email').eq('id', p.c).maybeSingle()
    email = (c?.email as string | null) ?? null
  }
  if (!email) return { status: 400, ok: false, error: 'unresolvable recipient' }

  const saved = await suppressEmail(p.b ?? null, email, 'unsubscribe') // idempotent (unique constraint)
  if (!saved) return { status: 500, ok: false, error: 'not saved' }
  return { status: 200, ok: true }
}

export async function POST(req: Request) {
  const rl = await rateLimit(`wh:unsub:${clientIp(req)}`, 60, 60, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)

  const url = new URL(req.url)
  let token = url.searchParams.get('token')
  if (!token) {
    const f = await req.formData().catch(() => null)
    if (f) token = String(f.get('token') ?? '') || null
  }
  const r = await handle(token)
  return NextResponse.json(r.ok ? { ok: true, unsubscribed: true } : { error: r.error }, { status: r.status })
}

export async function GET(req: Request) {
  const rl = await rateLimit(`wh:unsub:${clientIp(req)}`, 60, 60, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)

  const token = new URL(req.url).searchParams.get('token')
  const r = await handle(token)
  if (r.ok) {
    // B28-REACT-EMAIL — confirmation page now rendered from the branded React Email component.
    const page = await render(createElement(UnsubscribedPage))
    return new NextResponse(page, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
  // EXTERNAL-1 — a person clicked this from an email: say what happened in words, not raw JSON.
  const text = r.status === 500 ? 'We could not save that just now. Please open the link again in a minute.' : 'This unsubscribe link is not valid. Please use the link in the newest email you received.'
  return new NextResponse(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Unsubscribe</title></head><body style="font-family:system-ui,sans-serif;background:#f6f7f5;color:#1a2e1a;margin:0;display:grid;place-items:center;min-height:100vh;padding:24px;box-sizing:border-box"><p style="max-width:420px;font-size:16px;line-height:1.55;text-align:center">${text}</p></body></html>`, { status: r.status, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
}
