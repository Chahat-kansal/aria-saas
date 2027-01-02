import { createHash } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { POST as widgetChat } from '@/app/api/public/widget/chat/route'
import { markPhoneCall } from '@/lib/widget/phone-call'
import { speakableText } from '../speakable'
import { PHONE_REPLY_MAX_CHARS } from './plivo'
import { OWN_LINE_HEADER, ownLinePass } from './own-line'

/**
 * VOICE-1 PHASE 4 — WHAT ARIA SAYS ON THE PHONE comes from the EXISTING customer-facing brain.
 *
 * A caller is an unauthenticated member of the public (caller ID is spoofable), so a call is NEVER
 * answered by the owner brain (/api/aria/ask) — that would read business figures to a stranger.
 * It is answered by the website chat brain, `api/public/widget/chat`, called IN-PROCESS (the same
 * pattern api/owner/decisions uses for the hypotheses route), so every guard that route has applies
 * to the phone unchanged:
 *   - allergen / dietary questions are answered by CODE from structured fields, never by the model
 *     (RULE 6, public-chat-guard.ts);
 *   - prices and stock are rendered from catalogue values, never the model's sentence;
 *   - its per-visitor and per-business rate limits, its aria_ai_calls logging, its conversation row.
 * Speech-to-text → that route → text → Plivo <Speak>. No speech-to-speech model is in the path, so
 * nothing bypasses the rails.
 *
 * The widget is the owner's own configuration (Settings → website chat). No enabled widget → the
 * phone line says plainly that it is not set up, rather than inventing an assistant.
 */

export const PHONE_NOT_SET_UP = 'Thanks for calling. Our phone assistant is not set up yet, so please call back during opening hours or visit us in store. Goodbye.'
/** A call is a conversation, not a session that runs forever (route.ts may export only route names). */
export const MAX_PHONE_TURNS = 12

export const PHONE_TROUBLE = 'Sorry, I’m having trouble right now. Please call back a little later. Goodbye.'

/** A stable, non-reversible key for the caller — the raw number is never stored as the visitor id. */
export function callerKey(from: string | null | undefined): string {
  const digits = (from ?? '').replace(/\D/g, '')
  return 'phone:' + createHash('sha256').update('aria-voice:' + digits).digest('hex').slice(0, 16)
}

export interface PhoneTurnResult {
  reply: string
  conversationId: string | null
  /** False → say the reply and hang up. */
  keepListening: boolean
}

export async function phoneTurn(input: { businessId: string; speech: string; conversationId: string | null; from: string | null }): Promise<PhoneTurnResult> {
  const { data: config, error } = await supabaseAdmin
    .from('widget_configs')
    .select('chat_token, allowed_domain')
    .eq('business_id', input.businessId)
    .eq('enabled', true)
    .limit(1)
    .maybeSingle()
  if (error) {
    console.error('[voice/phone] widget config read failed:', error.message)
    return { reply: PHONE_TROUBLE, conversationId: input.conversationId, keepListening: false }
  }
  if (!config?.chat_token) return { reply: PHONE_NOT_SET_UP, conversationId: null, keepListening: false }

  let history: Array<{ role: 'user' | 'assistant'; content: string }> = []
  if (input.conversationId) {
    const { data: conv, error: convErr } = await supabaseAdmin
      .from('widget_conversations')
      .select('messages')
      .eq('id', input.conversationId)
      .eq('business_id', input.businessId)
      .limit(1)
      .maybeSingle()
    if (convErr) console.error('[voice/phone] conversation read failed — continuing without history:', convErr.message)
    if (Array.isArray(conv?.messages)) history = (conv.messages as typeof history).slice(-10)
  }

  const headers: Record<string, string> = { 'content-type': 'application/json', [OWN_LINE_HEADER]: ownLinePass() }
  // The widget route enforces its allowed_domain against Origin for BROWSER callers. This call is
  // server-side, in-process, after the carrier's signature was verified, so it presents the
  // configured domain as its origin.
  if (config.allowed_domain) headers.origin = 'https://' + String(config.allowed_domain)
  const res = await widgetChat(markPhoneCall(new Request('http://internal.aria/api/public/widget/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      chat_token: config.chat_token,
      message: input.speech.slice(0, 800),
      conversation_id: input.conversationId ?? undefined,
      visitor_id: callerKey(input.from),
      messages: history,
    }),
  }), input.from))
  const j = await res.json().catch(() => ({})) as { reply?: string; conversation_id?: string | null; error?: string }
  if (!res.ok || typeof j.reply !== 'string') {
    console.error('[voice/phone] widget brain did not answer:', res.status, j.error ?? '')
    return { reply: PHONE_TROUBLE, conversationId: input.conversationId, keepListening: false }
  }
  const spoken = speakableText(j.reply).slice(0, PHONE_REPLY_MAX_CHARS)
  return { reply: spoken || PHONE_TROUBLE, conversationId: j.conversation_id ?? input.conversationId, keepListening: !!spoken }
}

/** "bye", "that's all", "no thanks" → end the call politely. */
export function isGoodbye(speech: string): boolean {
  return /^\s*(ok(ay)?\s+)?(bye|goodbye|see ya|that'?s all|that is all|no thanks?|nothing else|thanks,? bye)\b/i.test(speech)
}
