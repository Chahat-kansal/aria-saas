import { createHash } from 'node:crypto'
import { normalisePhone } from '@/lib/clicksend'
import type { PlannedAction } from './action-planner'

/**
 * GAPS-1 (B3 / I4) — AN EMAIL OR TEXT DRAFTED IN CHAT, AS A CARD THE OWNER SENDS.
 *
 * The send tools were (rightly) blocked mid-answer with "Confirm and I'll do it" — and nothing was ever
 * staged, so "confirm" went nowhere. The draft now becomes a pending action like any other, with one
 * extra rule: only a tap on the card that shows this exact recipient and these exact words sends it.
 *
 *   · The tap carries `digest`, a fingerprint of channel + recipient + subject + text. The server compares
 *     it with the draft it holds: a draft that changed since the card was drawn does not go.
 *   · A typed or spoken "yes" never sends (the pending-action lane and the confirm route both refuse).
 *   · The text is plain and is what is sent. An offer texted out carries its "Reply STOP" line in the
 *     draft itself, so nothing is added after the owner read it.
 */
export type MessageChannel = 'email' | 'sms'
export interface MessageDraft { channel: MessageChannel; to: string; subject: string | null; text: string }

export const MESSAGE_FROM_EMAIL = 'Aria <aria@ariaos.site>'
const PROMO = /\b(sale|special|offer|discount|% ?off|deal|promo|free\b.*\b(with|when)|limited time|come (in|back)|miss you)\b/i
const STOP = 'Reply STOP to opt out'

export function draftDigest(d: MessageDraft): string {
  return createHash('sha256').update(JSON.stringify([d.channel, d.to, d.subject ?? '', d.text])).digest('hex').slice(0, 32)
}

/** Model HTML → the plain text the owner reads and the recipient gets. */
export function plainBody(s: string): string {
  return s.replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
    .replace(/<li[^>]*>/gi, '\n- ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<\/(div|h[1-6]|li|tr|ul|ol)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function textToHtml(text: string): string {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  return esc.split(/\n{2,}/).map(p => '<p>' + p.replace(/\n/g, '<br>') + '</p>').join('')
}

/** A tool call → the draft, or the reason there is nothing sendable yet (said to the model, for the owner). */
export function draftFromTool(tool: string, input: Record<string, unknown>): { draft: MessageDraft } | { error: string } {
  const to = String(input.to ?? '').trim()
  if (tool === 'send_email_now') {
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) return { error: 'There is no single, valid email address yet. Ask the owner who it goes to.' }
    const subject = plainBody(String(input.subject ?? '')).replace(/\s+/g, ' ').slice(0, 200)
    const text = plainBody(String(input.body ?? ''))
    if (!subject || !text) return { error: 'The email needs a subject and a message.' }
    return { draft: { channel: 'email', to, subject, text } }
  }
  const phone = normalisePhone(to)
  if (!phone) return { error: 'There is no valid Australian mobile number yet. Ask the owner who it goes to.' }
  let text = plainBody(String(input.message ?? ''))
  if (!text) return { error: 'The text message is empty.' }
  if (PROMO.test(text) && !/reply\s+stop/i.test(text)) text += '\n\n' + STOP
  return { draft: { channel: 'sms', to: phone, subject: null, text } }
}

export function planMessage(d: MessageDraft): PlannedAction {
  return {
    type: 'send_message',
    title: (d.channel === 'email' ? 'Email to ' : 'Text to ') + d.to,
    description: d.text,
    preview: d.channel === 'email'
      ? ['To: ' + d.to, 'Subject: ' + d.subject, 'From: ' + MESSAGE_FROM_EMAIL]
      : ['To: ' + d.to],
    affected_count: 1,
    payload: { ...d, digest: draftDigest(d) },
    estimated_impact: 'Cannot be unsent',
    reversible: false,
    risk: 'medium',
    requires_confirmation: true,
  }
}

/** Read a stored pending action back as a draft, recomputing the fingerprint from the stored words. */
export function draftFromPlan(p: { type?: unknown; payload?: unknown } | null | undefined): { draft: MessageDraft; digest: string } | null {
  if (!p || p.type !== 'send_message' || !p.payload || typeof p.payload !== 'object') return null
  const x = p.payload as Record<string, unknown>
  if ((x.channel !== 'email' && x.channel !== 'sms') || typeof x.to !== 'string' || typeof x.text !== 'string') return null
  const draft: MessageDraft = { channel: x.channel, to: x.to, subject: typeof x.subject === 'string' ? x.subject : null, text: x.text }
  return { draft, digest: draftDigest(draft) }
}

export const isPromotional = (text: string) => PROMO.test(text)
export const SEND_NEEDS_TAP = 'I only send a message when you tap Send on the card, so you can see exactly who it goes to and what it says. Nothing has been sent.'
