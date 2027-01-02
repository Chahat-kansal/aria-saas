export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

import { addressOf, handOverEmail, others, ownDomains } from '@/lib/aria/proactive/email-handover'
import { limit } from '@/lib/rate-limit'
import { NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { rateLimit, tooManyRequests, clientIp } from '@/lib/security/rate-limit'
import { sendEmail } from '@/lib/external-apis'
import { handleOwnerMessage, resolveOwner } from '@/lib/aria/proactive/inbound'
import { verifySvix, emailAuthenticated, newEmailText } from '@/lib/aria/proactive/webhook-verify'

/**
 * PARITY-12 P4 — the owner EMAILS Aria (Resend inbound, `email.received`).
 *
 * INERT until RESEND_WEBHOOK_SECRET and RESEND_API_KEY exist (404 not_configured). Every request must carry a
 * valid Svix signature (Resend signs its webhooks with Svix). The webhook carries metadata only, so the body
 * and the SPF/DKIM/DMARC verdict are fetched from GET https://api.resend.com/emails/receiving/{id} (Resend
 * docs, read 21 Dec 2026). The From address is trusted only when that verdict passes (webhook-verify.ts).
 * An unknown or unauthenticated sender gets NOTHING — not even a bounce from us.
 */
async function _POST(req: Request) {
  const rl = await rateLimit('wh:owner-email:' + clientIp(req), 60, 60, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const secret = process.env.RESEND_WEBHOOK_SECRET
  const apiKey = process.env.RESEND_API_KEY
  if (!secret || !apiKey) return NextResponse.json({ error: 'not_configured' }, { status: 404 })

  const raw = await req.text()
  const ok = verifySvix(raw, { id: req.headers.get('svix-id'), timestamp: req.headers.get('svix-timestamp'), signature: req.headers.get('svix-signature') }, secret)
  if (!ok) return NextResponse.json({ error: 'bad_signature' }, { status: 401 })

  let evt: { type?: string; data?: { email_id?: string; subject?: string } }
  try { evt = JSON.parse(raw) } catch { return NextResponse.json({ error: 'bad_json' }, { status: 400 }) }
  if (evt.type !== 'email.received' || !evt.data?.email_id) return NextResponse.json({ ok: true, ignored: evt.type ?? 'unknown' })
  const emailId = evt.data.email_id

  waitUntil((async () => {
    try {
      const res = await fetch('https://api.resend.com/emails/receiving/' + encodeURIComponent(emailId), {
        headers: { Authorization: 'Bearer ' + apiKey }, signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) { console.error('[owner-email] retrieve failed:', res.status); return }
      const mail = await res.json() as { to?: unknown; cc?: unknown; from?: string; subject?: string; text?: string | null; html?: string | null; authentication?: { spf?: string; dkim?: string; dmarc?: string } | null }
      const text = newEmailText(mail.text ?? (mail.html ?? '').replace(/<[^>]+>/g, ' '))
      const question = text || (mail.subject ?? '')
      // ARIA-PHONE-9 — he copied her into an email to somebody else: she writes the answer for him to approve. Same proof of who he is as any other email.
      const people = others(mail, ownDomains()), known = people.length ? await resolveOwner('email', mail.from ?? '', emailAuthenticated(mail.authentication)) : null
      const handed = known && known !== 'ambiguous' ? { businessId: known.businessId, reply: (await limit('owner:handover:' + known.businessId, { requests: 20, window: '1 h', whenDown: 'refuse' })).ok ? await handOverEmail({ businessId: known.businessId, ownerEmail: addressOf(mail.from), people, subject: mail.subject ?? '', asked: question, thread: mail.text ?? (mail.html ?? '').replace(/<[^>]+>/g, ' ') }) : 'You have handed me a lot of emails this hour. Give me a little while.' } : null
      if (people.length && !handed) return // somebody we do not know gets nothing
      const out = handed ?? await handleOwnerMessage({ channel: 'email', from: mail.from ?? '', text: question, authenticated: emailAuthenticated(mail.authentication) })
      if (!out.reply || !out.businessId) return
      const to = (mail.from ?? '').match(/<([^>]+)>/)?.[1] ?? mail.from ?? ''
      const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string))
      const sent = await sendEmail({
        to, from_name: 'Aria', subject: 'Re: ' + (mail.subject ?? 'Your question'),
        html: '<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5">' + esc(out.reply).replace(/\n/g, '<br>') + '</div>',
      }, { category: 'transactional', businessId: out.businessId })
      if (!sent) console.error('[owner-email] reply failed to send')
    } catch (e) { console.error('[owner-email] failed:', (e as Error).message) }
  })())
  return NextResponse.json({ ok: true })
}

export const POST = _POST
