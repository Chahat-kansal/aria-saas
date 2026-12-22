export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { validateToken, SESSION_MAX_AGE, TABLET_MAX_AGE } from '@/lib/kiosk/tokens'
import { signKioskValue } from '@/lib/kiosk/cookie'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ biz: z.string().optional(), key: z.string().optional(), next: z.string().optional(), t: z.string().optional() }).passthrough()

// Redeems a kiosk token (?t=, customer phone, 7-min) or tablet key (?key=, 30-day),
// sets the session cookie and redirects to the clean kiosk URL. Path=/ so the chat
// API under /api/public/instore can read it (a /in-store path cookie would not reach it).
async function _GET(req: Request) {
  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const biz = searchParams.get('biz') ?? ''
  const t = searchParams.get('t')
  const key = searchParams.get('key')
  const next = searchParams.get('next')
  if (!biz) return NextResponse.redirect(new URL('/', req.url))

  // Only allow known sub-pages as a post-redeem destination.
  const suffix = next === 'welcome' || next === 'cart' ? `/${next}` : ''
  const dest = new URL(`/in-store/${biz}${suffix}`, req.url)
  let maxAge = 0
  if (t && await validateToken(supabaseAdmin, biz, t)) {
    maxAge = SESSION_MAX_AGE
  } else if (key) {
    const { data } = await supabaseAdmin.from('instore_kiosk_configs').select('id').eq('business_id', biz).eq('tablet_api_key', key).maybeSingle()
    if (data) maxAge = TABLET_MAX_AGE
  }

  // EXTERNAL-1 — a printed code lasts 5 days. An old one, and a changed tablet key, landed on the same "scan the
  // code" page with no reason given, so people scanned it again and again.
  if (maxAge === 0) return NextResponse.redirect(new URL(key ? `/kiosk-tablet/${encodeURIComponent(biz)}?old=1` : `/in-store/${encodeURIComponent(biz)}?old=1`, req.url))

  const res = NextResponse.redirect(dest)
  if (maxAge > 0) {
    res.cookies.set(`ariakiosk_${biz}`, signKioskValue(biz, maxAge), {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge,
    })
  }
  return res
}

export const GET = withErrorCapture('public/instore/session', _GET)
