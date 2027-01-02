export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { rateLimit, tooManyRequests, clientIp } from '@/lib/security/rate-limit'
import { businessForWhatsApp } from '@/lib/inbox/resolve'
import { ingestInbound } from '@/lib/inbox/ingest'
import { afterCustomerMessage } from '@/lib/inbox/after-ingest'
import { parseMetaWebhook, metaSignatureValid } from '@/lib/inbox/meta'

/**
 * INBOX-1 P1 — WhatsApp Business (Meta Cloud API) customer messages into the shared inbox.
 * INERT (404) until META_WA_VERIFY_TOKEN and META_WA_APP_SECRET are set.
 *   GET  — Meta's subscription handshake (hub.mode=subscribe + hub.verify_token → echo hub.challenge).
 *   POST — every payload must carry X-Hub-Signature-256 = HMAC-SHA256(app secret, raw body).
 * A message is filed against the business whose inbox settings hold that phone_number_id; none → dropped.
 */
// M21 WALL 11b — the query keys this route reads (all optional; nothing refused yet).
const RouteQuery = z.object({ 'hub.mode': z.string().optional(), 'hub.verify_token': z.string().optional(), 'hub.challenge': z.string().optional() }).passthrough()

export async function GET(req: Request) {
  const token = process.env.META_WA_VERIFY_TOKEN
  if (!token || !process.env.META_WA_APP_SECRET) return NextResponse.json({ error: 'not_configured' }, { status: 404 })
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const u = { searchParams: qp.params }
  if (u.searchParams.get('hub.mode') === 'subscribe' && u.searchParams.get('hub.verify_token') === token) {
    return new Response(u.searchParams.get('hub.challenge') ?? '', { status: 200, headers: { 'content-type': 'text/plain' } })
  }
  return NextResponse.json({ error: 'forbidden' }, { status: 403 })
}

export async function POST(req: Request) {
  const rl = await rateLimit('wh:inbox-wa:' + clientIp(req), 300, 60, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const secret = process.env.META_WA_APP_SECRET
  if (!secret || !process.env.META_WA_VERIFY_TOKEN) return NextResponse.json({ error: 'not_configured' }, { status: 404 })
  const raw = await req.text()
  if (!metaSignatureValid(raw, req.headers.get('x-hub-signature-256'), secret)) return NextResponse.json({ error: 'bad_signature' }, { status: 401 })
  let payload: unknown
  try { payload = JSON.parse(raw) } catch { return NextResponse.json({ error: 'bad_json' }, { status: 400 }) }
  const msgs = parseMetaWebhook(payload)
  if (msgs.length) {
    waitUntil((async () => {
      for (const m of msgs) {
        try {
          const businessId = await businessForWhatsApp(m.phoneNumberId)
          if (!businessId) continue
          await ingestInbound({ businessId, channel: 'whatsapp', address: m.from, name: m.name, text: m.text, media: m.media, externalId: m.id }, { afterIngest: afterCustomerMessage })
        } catch (e) { console.error('[inbox-whatsapp] failed:', (e as Error).message) }
      }
    })())
  }
  return NextResponse.json({ ok: true })
}
