/**
 * INBOX-1 — what the owner's inbox routes do, kept out of the route files so the eval and tests can
 * call it: list threads with their state, send a person's reply, add an internal note, act on a
 * proposal (send it / discard it).
 */
import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { appendMessages, getThread, loadSettings, loadStateDoc, patchThreadState, updateMessage, type ThreadRow } from './store'
import { channelOf, pingInbox, sendOnChannel } from './channels'
import { newThreadState, awaitingReply } from './pure'
import type { InboxMessage, ThreadState, ThreadStateDoc, ThreadSummary } from './types'

export function summarise(rows: ThreadRow[], doc: ThreadStateDoc, now = new Date()): ThreadSummary[] {
  return rows.filter(r => r.messages.length > 0).map(r => {
    const state = doc.threads[r.id] ?? newThreadState(new Date(r.created_at ?? now.toISOString()))
    const last = [...r.messages].reverse().find(m => m.role !== 'note' && m.status !== 'discarded') ?? r.messages[r.messages.length - 1]
    const lastCustomer = [...r.messages].reverse().find(m => m.role === 'user')
    const unread = !!lastCustomer && (!state.last_read_at || Date.parse(lastCustomer.timestamp) > Date.parse(state.last_read_at))
    return {
      id: r.id,
      channel: channelOf(r),
      visitor_id: r.visitor_id,
      name: r.visitor_name,
      phone: r.visitor_phone,
      email: r.visitor_email,
      preview: String(last?.content ?? '').slice(0, 140),
      last_at: last?.timestamp ?? r.updated_at ?? r.created_at ?? now.toISOString(),
      unread,
      proposals: r.messages.filter(m => m.status === 'proposed').length,
      state,
    }
  })
}

export type ThreadFilter = 'all' | 'open' | 'unassigned' | 'waiting' | 'proposals' | 'closed' | `staff:${string}`

export function applyFilter(list: ThreadSummary[], filter: string, rows?: Map<string, ThreadRow>): ThreadSummary[] {
  switch (filter) {
    case 'open': return list.filter(t => t.state.status !== 'closed')
    case 'unassigned': return list.filter(t => !t.state.assignee && t.state.status !== 'closed')
    case 'waiting': return list.filter(t => t.state.status !== 'closed' && (rows ? awaitingReply(rows.get(t.id)?.messages ?? []) : t.unread))
    case 'proposals': return list.filter(t => t.proposals > 0)
    case 'closed': return list.filter(t => t.state.status === 'closed')
    default:
      if (filter.startsWith('staff:')) return list.filter(t => t.state.assignee === filter.slice(6))
      return list
  }
}

export async function businessName(businessId: string): Promise<string> {
  const { data, error } = await supabaseAdmin.from('businesses').select('name').eq('id', businessId).limit(1).maybeSingle()
  if (error) throw new Error('business read failed: ' + error.message)
  return (data?.name as string | null) ?? 'us'
}

export async function threadStateOf(businessId: string, threadId: string): Promise<ThreadState> {
  const doc = await loadStateDoc(businessId)
  return doc.threads[threadId] ?? newThreadState(new Date())
}

/**
 * A PERSON (owner or staff) replies. Sends on the thread's channel, stores the outcome on the message
 * (a failed or skipped send is shown, never hidden), and takes the thread over: mode → human, the
 * auto-reply count resets. Returns the updated thread.
 */
export async function replyAsPerson(args: {
  businessId: string; threadId: string; text: string
  by: 'owner' | 'staff'; staffId?: string | null; staffName?: string | null
  /** When sending an existing proposal, the message id to replace instead of appending. */
  proposalId?: string | null
}): Promise<{ row: ThreadRow; outcome: { status: string; error: string | null } }> {
  const row = await getThread(args.businessId, args.threadId)
  if (!row) throw Object.assign(new Error('Conversation not found'), { status: 404 })
  const [settings, name, state] = await Promise.all([loadSettings(args.businessId), businessName(args.businessId), threadStateOf(args.businessId, args.threadId)])
  // A proposal keeps the category it was made with: an automation's marketing message stays marketing
  // (consent + opt-out checked) even when a person is the one who taps Send.
  const proposal = args.proposalId ? row.messages.find(m => m.id === args.proposalId) : null
  const category = proposal?.category === 'marketing' ? 'marketing' : 'transactional'
  const outcome = await sendOnChannel({ businessId: args.businessId, businessName: name, row, text: args.text, settings, category, customerId: state.customer_id })
  const msg: Partial<InboxMessage> = {
    role: 'assistant', content: args.text.trim(), by: args.by, channel: channelOf(row), staff_id: args.staffId ?? null, staff_name: args.staffName ?? null,
    status: outcome.status, error: outcome.error, timestamp: new Date().toISOString(),
  }
  const updated = args.proposalId
    ? await updateMessage(args.businessId, args.threadId, args.proposalId, msg)
    : await appendMessages(args.businessId, args.threadId, [{ id: randomUUID(), ...(msg as InboxMessage) }])
  if (outcome.status === 'sent' && category === 'transactional') {
    await patchThreadState(args.businessId, args.threadId, () => ({ mode: 'human', auto_count: 0, status: 'pending', last_read_at: new Date().toISOString() }))
  }
  await pingInbox(args.businessId, args.threadId)
  return { row: updated, outcome }
}

export async function addNote(businessId: string, threadId: string, text: string, by: { staffName?: string | null }): Promise<ThreadRow> {
  const row = await appendMessages(businessId, threadId, [{ id: randomUUID(), role: 'note', by: 'owner', content: text.trim().slice(0, 4_000), timestamp: new Date().toISOString(), staff_name: by.staffName ?? null }])
  await pingInbox(businessId, threadId)
  return row
}

export async function discardProposal(businessId: string, threadId: string, messageId: string): Promise<ThreadRow> {
  return updateMessage(businessId, threadId, messageId, { status: 'discarded' })
}
