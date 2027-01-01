export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

import { NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { rateLimit, tooManyRequests, clientIp } from '@/lib/security/rate-limit'
import { sendWhatsApp } from '@/lib/whatsapp'
import { handleOwnerMessage } from '@/lib/aria/proactive/inbound'
import { secretMatches } from '@/lib/aria/proactive/webhook-verify'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

const WaBody = z.object({ from: z.unknown().optional(), sender: z.unknown().optional(), body: z.unknown().optional(), text: z.unknown().optional(), message: z.unknown().optional() }).passthrough()

/**
 * PARITY-12 P4 — the owner messages Aria on WhatsApp. PROVIDER-AGNOSTIC: any provider that can POST
 * `{ from, body }` (JSON or form; also `sender` / `message` / `text`) with the shared secret in
 * `x-aria-secret` or `?secret=` works. INERT until WHATSAPP_PROVIDER and WHATSAPP_INBOUND_SECRET are set.
 * Replies go through lib/whatsapp.ts (the one WhatsApp chokepoint — audit-logged, no Twilio).
 * Only the number the owner linked with a code is answered; everyone else gets an identical empty 200.
 */
async function readBody(req: Request): Promise<{ from: string; text: string }> {
  const ct = req.headers.get('content-type') ?? ''
  const pick = (o: Record<string, unknown>, ks: string[]) => { for (const k of ks) if (typeof o[k] === 'string' && o[k]) return o[k] as string; return '' }
  if (ct.includes('application/json')) {
    // WALL 11 — the body has a schema (wide on purpose: providers name the fields differently).
    const parsed = await validateOptionalBody(req, WaBody)
    if ('error' in parsed) return { from: '', text: '' }
    const j = parsed.data as Record<string, unknown>
    const msg = (j.message && typeof j.message === 'object' ? j.message : j) as Record<string, unknown>
    return { from: pick(msg, ['from', 'sender', 'wa_id', 'phone']), text: pick(msg, ['body', 'text', 'message', 'content']) }
  }
  const f = await req.formData().catch(() => null)
  if (!f) return { from: '', text: '' }
  const o = Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)]))
  return { from: pick(o, ['from', 'sender', 'From']), text: pick(o, ['body', 'text', 'message', 'Body']) }
}

async function _POST(req: Request) {
  const rl = await rateLimit('wh:owner-wa:' + clientIp(req), 60, 60, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const secret = process.env.WHATSAPP_INBOUND_SECRET
  if (!secret || !process.env.WHATSAPP_PROVIDER) return NextResponse.json({ error: 'not_configured' }, { status: 404 })
  const url = new URL(req.url)
  if (!secretMatches(req.headers.get('x-aria-secret') ?? url.searchParams.get('secret'), secret)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { from, text } = await readBody(req)
  if (from && text) {
    waitUntil((async () => {
      try {
        const out = await handleOwnerMessage({ channel: 'whatsapp', from, text })
        if (out.reply && out.businessId) {
          const r = await sendWhatsApp(from, out.reply.slice(0, 1_500), { category: 'transactional', businessId: out.businessId, template: 'owner_reply' })
          if (!r.ok) console.error('[owner-whatsapp] reply not sent:', r.status, r.error)
        }
      } catch (e) { console.error('[owner-whatsapp] failed:', (e as Error).message) }
    })())
  }
  return NextResponse.json({ ok: true })
}

export const POST = _POST
