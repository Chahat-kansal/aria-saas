import { supabaseAdmin } from '@/lib/supabase-admin'
import { senderMatches } from './identity'
import { recordEvent } from '@/lib/moat/recordEvent'
import { auditDecisionAction } from '@/lib/owner-app/decisions'
import { limit } from '@/lib/rate-limit'
import { normalisePrefs, savePrefs, hashCode, pruneCodes, type ChannelPrefs } from './channels'
import { askAriaText } from './ask-text'

/**
 * PARITY-12 P4 — MESSAGE ARIA FROM SMS / EMAIL / WHATSAPP.
 *
 * THE ONE RULE: an UNVERIFIED SENDER GETS NOTHING. Not an answer, not an error that names a business, not a
 * "this number isn't linked" (that alone confirms Aria is behind the number). `handleOwnerMessage` returns
 * reply = null and the webhook answers the provider with an empty 200.
 *
 * VERIFIED means:
 *   SMS / WhatsApp — the sender's number equals a number the owner LINKED in Rules & alerts by entering a code
 *                    sent to it (prefs.<ch>.verified_at). businesses.owner_phone (typed at sign-up, never
 *                    proven) is NOT enough.
 *   Email          — the From address equals the owner's Supabase sign-in email captured when they saved
 *                    Rules & alerts, AND the receiving service's SPF/DKIM/DMARC verdict is not a fail
 *                    (`authenticated` from the webhook — a From header alone is forgeable).
 *   A sender matching MORE than one business is treated as unverified (ambiguous) — never a guess.
 *
 * APPROVING BY TEXT: "YES 4821" / "NO 4821" with a one-time code from a nudge (channels.ts, hashed, 24h).
 * Only for a decision that is still pending, not money and not step-up (R1: money needs a step-up a text
 * cannot give). A bare "yes" is never a confirmation. Everything else is a question for Ask (text lane).
 */
export type InboundChannel = 'sms' | 'email' | 'whatsapp'
export interface InboundResult { reply: string | null; businessId?: string; handled: 'ignored' | 'approved' | 'declined' | 'code_rejected' | 'asked' | 'rate_limited' | 'ambiguous' }

export { senderMatches }

interface Owner { businessId: string; userId: string; prefs: ChannelPrefs; slug: string }

async function resolveOwner(channel: InboundChannel, from: string, authenticated: boolean): Promise<Owner | 'ambiguous' | null> {
  const { data, error } = await supabaseAdmin.from('agent_settings').select('business_id, config').eq('agent_type', 'owner_channels')
  if (error) { console.error('[proactive/inbound] prefs read failed:', error.message); return null }
  const hits: Array<{ businessId: string; prefs: ChannelPrefs }> = []
  for (const r of (data ?? []) as Array<{ business_id: string; config: unknown }>) {
    const prefs = normalisePrefs(r.config)
    if (senderMatches(channel, from, prefs, prefs.owner_email, authenticated)) hits.push({ businessId: r.business_id, prefs })
  }
  if (hits.length === 0) return null
  if (hits.length > 1) return 'ambiguous'
  const { data: biz, error: bErr } = await supabaseAdmin.from('businesses').select('user_id, slug').eq('id', hits[0].businessId).maybeSingle()
  if (bErr || !biz?.user_id) return null
  return { businessId: hits[0].businessId, userId: biz.user_id as string, prefs: hits[0].prefs, slug: (biz.slug as string) ?? '' }
}

export const CODE_REPLY_RE = /^\s*(yes|y|approve|approved|ok|okay|no|n|decline|reject)\b[\s,.:-]*(\d{4})\b/i
const BARE_CONFIRM_RE = /^\s*(yes|y|yep|yeah|ok|okay|confirm|approve|go ahead|do it|no|nope|decline)\s*[.!]?\s*$/i

async function applyCode(o: Owner, verb: 'approve' | 'decline', code: string, channel: InboundChannel): Promise<InboundResult> {
  const now = new Date()
  const live = pruneCodes(o.prefs.codes, now)
  const h = hashCode(o.businessId, code)
  const found = live.find(c => c.h === h)
  if (!found) return { reply: 'That code is not valid or has expired. Open Aria to review it.', businessId: o.businessId, handled: 'code_rejected' }
  // One-time: burn it before acting, so a replayed text cannot act twice.
  o.prefs.codes = live.filter(c => c !== found)
  await savePrefs(o.businessId, o.prefs)

  const { data: row, error } = await supabaseAdmin.from('aria_autopilot_actions')
    .select('id, status, domain, requires_stepup, title, created_at, amount_cents, kind, action_type, expires_at').eq('id', found.ref).eq('business_id', o.businessId).maybeSingle()
  if (error || !row) return { reply: 'I could not find that decision. Open Aria to review it.', businessId: o.businessId, handled: 'code_rejected' }
  if (row.status !== 'pending' || (row.expires_at && new Date(row.expires_at as string).getTime() < now.getTime())) {
    return { reply: 'That one is no longer waiting (' + String(row.status) + ').', businessId: o.businessId, handled: 'code_rejected' }
  }
  if (verb === 'approve' && (row.domain === 'money' || row.requires_stepup === true)) {
    return { reply: 'Money decisions need you to confirm it is you — open Aria to approve this one.', businessId: o.businessId, handled: 'code_rejected' }
  }
  const after = verb === 'approve' ? 'approved' : 'rejected'
  const at = now.toISOString()
  const { data: updated, error: upErr } = await supabaseAdmin.from('aria_autopilot_actions')
    .update({ status: after, resolved_by: o.userId, resolved_at: at, ...(verb === 'approve' ? { approved_at: at } : {}), outcome_note: (verb === 'approve' ? 'Approved' : 'Declined') + ' by ' + channel + ' reply' })
    .eq('id', row.id).eq('business_id', o.businessId).eq('status', 'pending').select('id').maybeSingle()
  if (upErr || !updated) return { reply: 'That one changed before your reply arrived. Open Aria to check it.', businessId: o.businessId, handled: 'code_rejected' }
  await auditDecisionAction({ business_id: o.businessId, actor_user_id: o.userId, decision_id: row.id as string, verb, before_status: 'pending', after_status: after })
  await recordEvent({
    business_id: o.businessId, entity_type: 'decision', entity_id: row.id as string, event_type: verb === 'approve' ? 'approved' : 'declined',
    domain: (row.domain as string) ?? null, amount_cents: (row.amount_cents as number) ?? null, actor: 'owner',
    payload_summary: { kind: (row.kind as string) ?? (row.action_type as string) ?? undefined, domain: (row.domain as string) ?? null, amount_cents: (row.amount_cents as number) ?? null, decided_vs_proposed: false, latency_seconds: Math.round((now.getTime() - new Date(row.created_at as string).getTime()) / 1000) },
  })
  return { reply: (verb === 'approve' ? 'Approved: ' : 'Declined: ') + String(row.title ?? 'decision') + '.', businessId: o.businessId, handled: verb === 'approve' ? 'approved' : 'declined' }
}

/**
 * Handle one inbound owner message. `authenticated` is only meaningful for email (SPF/DKIM/DMARC verdict).
 * Returns reply = null for anything that must get no answer.
 */
export async function handleOwnerMessage(args: { channel: InboundChannel; from: string; text: string; authenticated?: boolean }): Promise<InboundResult> {
  const text = (args.text ?? '').trim()
  if (!args.from || !text) return { reply: null, handled: 'ignored' }
  const owner = await resolveOwner(args.channel, args.from, args.authenticated === true)
  if (owner === null) return { reply: null, handled: 'ignored' }
  if (owner === 'ambiguous') return { reply: null, handled: 'ambiguous' }

  const rl = await limit('owner:inbound:' + owner.businessId, { requests: 30, window: '1 h' })
  if (!rl.ok) return { reply: 'You have sent a lot of messages — give me a few minutes, or open Aria.', businessId: owner.businessId, handled: 'rate_limited' }

  const code = text.match(CODE_REPLY_RE)
  if (code) return applyCode(owner, /^(yes|y|approve|approved|ok|okay)$/i.test(code[1]) ? 'approve' : 'decline', code[2], args.channel)
  if (BARE_CONFIRM_RE.test(text)) {
    return { reply: 'To approve something by text, reply YES with the 4-digit code from my message (e.g. YES 4821). Anything else, open Aria.', businessId: owner.businessId, handled: 'code_rejected' }
  }

  const ans = await askAriaText({ businessId: owner.businessId, userId: owner.userId, message: text, conversationId: owner.prefs.threads[args.channel] ?? null })
  if (ans.conversationId && ans.conversationId !== owner.prefs.threads[args.channel]) {
    // Re-read before writing: a code may have been issued while the answer was being written.
    const { data: fresh, error: fErr } = await supabaseAdmin.from('agent_settings').select('config').eq('business_id', owner.businessId).eq('agent_type', 'owner_channels').maybeSingle()
    if (fErr) console.error('[proactive/inbound] thread save skipped:', fErr.message)
    else {
      const p = normalisePrefs(fresh?.config)
      p.threads = { ...p.threads, [args.channel]: ans.conversationId }
      await savePrefs(owner.businessId, p)
    }
  }
  let reply = ans.text
  if (ans.proposedAction) reply += '\n\nI have set that up as a proposal — open Aria to approve it. I never make changes from a text.'
  else if (ans.hadExtras) reply += '\n\nThere is more in the app: ' + (process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.ariaos.site') + '/owner/' + owner.slug
  return { reply, businessId: owner.businessId, handled: 'asked' }
}
