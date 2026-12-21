/**
 * INBOX-1 — sending a message back on the thread's own channel, through the EXISTING chokepoints:
 *   sms      → lib/clicksend.ts sendSMS   (ClickSend only; marketing = consent + suppression + STOP)
 *   email    → lib/external-apis.ts sendEmail (Resend; marketing = consent + unsubscribe)
 *   whatsapp → lib/whatsapp.ts sendWhatsApp (Meta Cloud API or ClickSend WA; inert until configured)
 *   web      → the reply is stored on the thread; the website chat picks it up (public/widget/thread).
 *
 * A reply to a conversation the customer started is TRANSACTIONAL. Anything an automation sends that
 * is not a reply (a promotion, a win-back) is MARKETING and goes through the consent rail — this file
 * never decides that a marketing send may skip it.
 *
 * Also: the content-free realtime ping that tells an open inbox to refetch.
 */
import { createHmac } from 'node:crypto'
import { sendSMS } from '@/lib/clicksend'
import { sendEmail } from '@/lib/external-apis'
import { sendWhatsApp, whatsappConfigured } from '@/lib/whatsapp'
import { parseThreadKey, whatsappWindowOpen } from './pure'
import type { InboxChannel, InboxMessage, InboxSettings } from './types'
import type { ThreadRow } from './store'

export interface SendOutcome { status: 'sent' | 'failed' | 'skipped'; error: string | null }

export function channelOf(row: Pick<ThreadRow, 'visitor_id'>): InboxChannel {
  return parseThreadKey(row.visitor_id).channel
}

/** Which channels can actually deliver right now (env present). The UI shows "Connect …" for the rest. */
export function channelReadiness(env: Record<string, string | undefined> = process.env): Record<InboxChannel, { ready: boolean; needs: string[] }> {
  const need = (names: string[]) => names.filter(n => !env[n])
  const sms = need(['CLICKSEND_USERNAME', 'CLICKSEND_API_KEY', 'CLICKSEND_INBOUND_SECRET'])
  const email = need(['RESEND_API_KEY', 'RESEND_INBOX_WEBHOOK_SECRET'])
  const wa = env.WHATSAPP_PROVIDER === 'meta' ? need(['META_WA_TOKEN', 'META_WA_APP_SECRET', 'META_WA_VERIFY_TOKEN']) : ['WHATSAPP_PROVIDER=meta', ...need(['META_WA_TOKEN', 'META_WA_APP_SECRET', 'META_WA_VERIFY_TOKEN'])]
  return {
    web: { ready: true, needs: [] },
    sms: { ready: sms.length === 0, needs: sms },
    email: { ready: email.length === 0, needs: email },
    whatsapp: { ready: wa.length === 0 && whatsappConfigured(), needs: wa },
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string))

export async function sendOnChannel(args: {
  businessId: string
  businessName: string
  row: ThreadRow
  text: string
  settings: InboxSettings
  category?: 'transactional' | 'marketing'
  customerId?: string | null
  now?: Date
}): Promise<SendOutcome> {
  const { row, text, businessId } = args
  const category = args.category ?? 'transactional'
  const { channel, address } = parseThreadKey(row.visitor_id)
  const body = text.trim()
  if (!body) return { status: 'skipped', error: 'empty' }

  if (channel === 'web') return { status: 'sent', error: null } // stored on the thread = delivered to the chat

  if (channel === 'sms') {
    const to = address ?? row.visitor_phone
    if (!to) return { status: 'skipped', error: 'no_number' }
    const r = await sendSMS(to, body.slice(0, 1_200), { category, businessId, customerId: args.customerId ?? null })
    return r.ok ? { status: 'sent', error: null } : { status: r.error === 'no_consent' || r.error === 'suppressed' || r.error === 'unusable_phone' ? 'skipped' : 'failed', error: r.error ?? 'send_failed' }
  }

  if (channel === 'email') {
    const to = address ?? row.visitor_email
    if (!to) return { status: 'skipped', error: 'no_address' }
    const lastSubject = [...row.messages].reverse().find(m => m.subject)?.subject ?? null
    const subject = lastSubject ? (/^re:/i.test(lastSubject) ? lastSubject : 'Re: ' + lastSubject) : 'Your message to ' + args.businessName
    const ok = await sendEmail({
      to, subject, from_name: args.businessName, reply_to: args.settings.email_address,
      html: '<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5">' + esc(body).replace(/\n/g, '<br>') + '</div>',
    }, { category, businessId, customerId: args.customerId ?? null })
    return ok ? { status: 'sent', error: null } : { status: 'failed', error: 'email_not_sent' }
  }

  // whatsapp
  const to = address ?? row.visitor_phone
  if (!to) return { status: 'skipped', error: 'no_number' }
  if (category === 'transactional' && !whatsappWindowOpen(row.messages as InboxMessage[], args.now ?? new Date())) {
    // Meta refuses free-form text 24h after the customer's last message; only an approved template may go.
    return { status: 'skipped', error: 'whatsapp_24h_window_closed' }
  }
  const r = await sendWhatsApp(to, body.slice(0, 4_000), { category, businessId, customerId: args.customerId ?? null, template: 'inbox_reply', phoneNumberId: args.settings.wa_phone_number_id })
  return r.ok ? { status: 'sent', error: null } : { status: r.status === 'skipped' ? 'skipped' : 'failed', error: r.error ?? 'send_failed' }
}

// ── realtime ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The broadcast topic for a business's inbox. Unguessable (HMAC with a server secret), and the ping
 * carries only a thread id — the open inbox refetches through its authenticated API, so nothing a
 * customer wrote ever travels over the public channel.
 */
export function inboxTopic(businessId: string, secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.CRON_SECRET ?? ''): string {
  return 'inbox-' + createHmac('sha256', 'aria-inbox:' + secret).update(businessId).digest('hex').slice(0, 24)
}

/** Fire-and-forget "this thread changed" (Supabase Realtime broadcast REST). Never throws. */
export async function pingInbox(businessId: string, threadId: string): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return
  try {
    const res = await fetch(url.replace(/\/$/, '') + '/realtime/v1/api/broadcast', {
      method: 'POST', signal: AbortSignal.timeout(4_000),
      headers: { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + key },
      body: JSON.stringify({ messages: [{ topic: inboxTopic(businessId), event: 'changed', payload: { thread_id: threadId } }] }),
    })
    if (!res.ok) console.error('[inbox] realtime ping failed:', res.status)
  } catch (e) { console.error('[inbox] realtime ping failed:', (e as Error).message) }
}
