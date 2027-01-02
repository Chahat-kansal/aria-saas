/**
 * INBOX-1 P1 — the website chat as an inbox channel.
 *
 * The public widget used to save `[...history the BROWSER sent, user, assistant]` over the stored row,
 * and updated it by the browser-supplied conversation id alone. Two consequences fixed here:
 *   1 · a reply a person sent from the inbox (or an internal note) was wiped by the visitor's next
 *       message, because the browser's copy never had it. Now the STORED thread is appended to.
 *   2 · the update was not scoped to the business, so a guessed conversation id from another
 *       business's widget would have been overwritten. Now every read/write carries business_id, and
 *       an id that is not this business's starts a new conversation instead.
 * Plus: when a person has taken the conversation over (mode = human), the widget does not answer with
 * AI — it records the message, tells the visitor a team member has it, and pings the inbox.
 */
import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { appendMessages, getThread, loadStateDoc, patchThreadState } from './store'
import { pingInbox } from './channels'
import { modelHistory, wantsHuman } from './pure'
import type { InboxMessage } from './types'

export const HUMAN_HOLDING_REPLY = 'Thanks — a team member has this conversation and will reply here shortly.'

/** The conversation id only if it is THIS business's thread; otherwise null (start a new one). */
export async function ownConversation(businessId: string, conversationId: string | null | undefined): Promise<string | null> {
  if (!conversationId || !/^[0-9a-f-]{36}$/i.test(conversationId)) return null
  const row = await getThread(businessId, conversationId)
  return row ? row.id : null
}

export async function widgetMode(businessId: string, conversationId: string | null): Promise<'ai' | 'human'> {
  if (!conversationId) return 'ai'
  const doc = await loadStateDoc(businessId)
  return doc.threads[conversationId]?.mode === 'human' ? 'human' : 'ai'
}

/**
 * Save one widget turn onto the stored thread. `legacyHistory` (what the browser sent) seeds a thread
 * only when nothing is stored yet, so a conversation started before this change keeps its context.
 */
export async function saveWidgetTurn(args: {
  businessId: string
  conversationId: string | null
  visitorId: string | null | undefined
  turn: Array<{ role: 'user' | 'assistant'; content: string; by?: InboxMessage['by']; booking?: InboxMessage['booking'] }>
  legacyHistory?: Array<{ role: string; content: string }>
  contact?: { visitor_name?: string | null; visitor_phone?: string | null; visitor_email?: string | null; booking_id?: string | null }
}): Promise<string | null> {
  const now = new Date().toISOString()
  const msgs: InboxMessage[] = args.turn.map(t => ({ id: randomUUID(), role: t.role, content: t.content, timestamp: now, channel: 'web', by: t.by ?? (t.role === 'user' ? 'customer' : 'aria'), ...(t.booking !== undefined ? { booking: t.booking } : {}) }))
  let convId = args.conversationId
  if (!convId) {
    const seed = (args.legacyHistory ?? []).filter(m => m.role === 'user' || m.role === 'assistant').slice(-20)
      .map(m => ({ id: randomUUID(), role: m.role as 'user' | 'assistant', content: String(m.content ?? ''), timestamp: now, channel: 'web' as const }))
    const { data, error } = await supabaseAdmin.from('widget_conversations').insert({
      business_id: args.businessId, visitor_id: args.visitorId ?? 'anonymous', messages: [...seed, ...msgs], updated_at: now,
      ...(args.contact?.booking_id ? { booking_id: args.contact.booking_id } : {}),
      ...(args.contact?.visitor_name ? { visitor_name: args.contact.visitor_name } : {}),
      ...(args.contact?.visitor_phone ? { visitor_phone: args.contact.visitor_phone } : {}),
      ...(args.contact?.visitor_email ? { visitor_email: args.contact.visitor_email } : {}),
    }).select('id').maybeSingle()
    if (error) { console.error('[widget] conversation save failed:', error.message); return null }
    convId = (data?.id as string | undefined) ?? null
  } else {
    try {
      await appendMessages(args.businessId, convId, cur => [...cur, ...msgs], { name: args.contact?.visitor_name, phone: args.contact?.visitor_phone, email: args.contact?.visitor_email })
      if (args.contact?.booking_id) {
        const { error } = await supabaseAdmin.from('widget_conversations').update({ booking_id: args.contact.booking_id }).eq('id', convId).eq('business_id', args.businessId)
        if (error) console.error('[widget] booking link failed:', error.message)
      }
    } catch (e) { console.error('[widget] conversation save failed:', (e as Error).message) }
  }
  if (convId) {
    const userText = args.turn.find(t => t.role === 'user')?.content ?? ''
    if (wantsHuman(userText)) {
      await patchThreadState(args.businessId, convId, s => (s.mode === 'human' ? {} : { mode: 'human', handoff_note: 'The visitor asked for a person.' }))
        .catch(e => console.error('[widget] handoff failed:', (e as Error).message))
    }
    await pingInbox(args.businessId, convId)
  }
  return convId
}

/** V8 — the stored thread itself, for what was agreed so far in a booking. */
export async function storedThread(businessId: string, conversationId: string | null): Promise<InboxMessage[]> {
  return conversationId ? (await getThread(businessId, conversationId))?.messages ?? [] : []
}

/** The model's history for a stored thread: what the visitor actually saw (staff replies included, notes never). */
export async function storedModelHistory(businessId: string, conversationId: string | null): Promise<Array<{ role: 'user' | 'assistant'; content: string }> | null> {
  if (!conversationId) return null
  const row = await getThread(businessId, conversationId)
  if (!row || !row.messages.length) return null
  return modelHistory(row.messages, 10)
}
