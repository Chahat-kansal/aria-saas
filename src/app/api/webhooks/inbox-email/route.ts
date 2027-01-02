export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { rateLimit, tooManyRequests, clientIp } from '@/lib/security/rate-limit'
import { verifySvix, emailAuthenticated, newEmailText } from '@/lib/aria/proactive/webhook-verify'
import { businessForEmail } from '@/lib/inbox/resolve'
import { ingestInbound } from '@/lib/inbox/ingest'
import { afterCustomerMessage } from '@/lib/inbox/after-ingest'
import { parseEmailAddress } from '@/lib/inbox/pure'
import { takeEmailBills, type Kept } from '@/lib/inventory/email-bills-store'

/**
 * INBOX-1 P1 — CUSTOMER email into the shared inbox (Resend inbound, `email.received`).
 *
 * Its own Resend webhook with its own signing secret (RESEND_INBOX_WEBHOOK_SECRET), separate from the
 * owner's PARITY-12 endpoint. INERT (404 not_configured) until that secret and RESEND_API_KEY exist.
 * The webhook carries metadata only; the body, To list and SPF/DKIM/DMARC verdict are fetched from
 * GET https://api.resend.com/emails/receiving/{id} (same call the owner endpoint makes). A message is
 * filed only when one of its recipients is a business's inbox address; an unauthenticated sender is
 * still filed (a person can read it) but is never auto-answered.
 */
type Mail = {
  from?: string; reply_to?: string[] | string | null; to?: string[] | string; cc?: string[] | string | null; subject?: string; text?: string | null; html?: string | null
  message_id?: string | null; attachments?: Array<{ filename?: string; content_type?: string }> | null
  authentication?: { spf?: string; dkim?: string; dmarc?: string } | null
}
const list = (v: string[] | string | null | undefined) => (Array.isArray(v) ? v : v ? String(v).split(',') : []).map(s => s.trim()).filter(Boolean)

async function _POST(req: Request) {
  const rl = await rateLimit('wh:inbox-email:' + clientIp(req), 120, 60, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const secret = process.env.RESEND_INBOX_WEBHOOK_SECRET
  const apiKey = process.env.RESEND_API_KEY
  if (!secret || !apiKey) return NextResponse.json({ error: 'not_configured' }, { status: 404 })

  const raw = await req.text()
  const ok = verifySvix(raw, { id: req.headers.get('svix-id'), timestamp: req.headers.get('svix-timestamp'), signature: req.headers.get('svix-signature') }, secret)
  if (!ok) return NextResponse.json({ error: 'bad_signature' }, { status: 401 })
  let evt: { type?: string; data?: { email_id?: string } }
  try { evt = JSON.parse(raw) } catch { return NextResponse.json({ error: 'bad_json' }, { status: 400 }) }
  if (evt.type !== 'email.received' || !evt.data?.email_id) return NextResponse.json({ ok: true, ignored: evt.type ?? 'unknown' })
  const emailId = evt.data.email_id

  waitUntil((async () => {
    try {
      const res = await fetch('https://api.resend.com/emails/receiving/' + encodeURIComponent(emailId), { headers: { Authorization: 'Bearer ' + apiKey }, signal: AbortSignal.timeout(10_000) })
      if (!res.ok) { console.error('[inbox-email] retrieve failed:', res.status); return }
      const mail = await res.json() as Mail
      const businessId = await businessForEmail([...list(mail.to), ...list(mail.cc)])
      if (!businessId) return
      const sender = parseEmailAddress(mail.from ?? '')
      if (!sender.email.includes('@')) return
      const text = newEmailText(mail.text ?? (mail.html ?? '').replace(/<[^>]+>/g, ' ')) || (mail.subject ?? '')
      const files = (mail.attachments ?? []).map(a => a.filename).filter(Boolean)
      // MS-MONEY (V6) — the files are kept, and a supplier's bill goes to the Receipt Scan list. A failure here never loses the message.
      const trusted = emailAuthenticated(mail.authentication)
      const took: Kept | null = files.length ? await takeEmailBills({ businessId, emailId, from: sender.email.toLowerCase(), replyTo: parseEmailAddress(list(mail.reply_to)[0] ?? '').email || null, subject: mail.subject ?? '', authenticated: trusted }, apiKey).catch((e: Error) => { console.error('[inbox-email] files not kept:', e.message); return null }) : null
      const kept = !took ? '' : [took.waiting ? `${took.waiting} ${took.waiting === 1 ? 'bill is' : 'bills are'} waiting for you in Receipt Scan.` : '', ...took.refused.map(r => `Not kept: ${r}.`)].filter(Boolean).join(' ')
      await ingestInbound({
        businessId, channel: 'email', address: sender.email, name: sender.name,
        text: files.length ? `${text}\n\n[${files.length} attachment${files.length > 1 ? 's' : ''} in the original email: ${files.join(', ')}]${kept ? ' ' + kept : ''}` : text,
        subject: mail.subject ?? null, externalId: mail.message_id ?? emailId,
        trusted,
      }, { afterIngest: afterCustomerMessage })
    } catch (e) { console.error('[inbox-email] failed:', (e as Error).message) }
  })())
  return NextResponse.json({ ok: true })
}

export const POST = _POST
