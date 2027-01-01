import { supabaseAdmin } from '@/lib/supabase-admin'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NOTICE_THREADS } from './notices'

/** TEAM-2 — notices (roster out, leave answered) share this table and are told apart by thread_id. They are not messages. */
const notNotice = `thread_id.is.null,thread_id.not.in.(${NOTICE_THREADS.join(',')})`

/** TEAM-2 — the start of the subject of an owner's must-read. Each person confirms it; the owner sees who has. */
export const MUST_READ = 'Must read'
/** The subject a shift handover note is stored under. */
export const HANDOVER = 'Handover'

/** TEAM-2 — a removed message is hidden, never deleted: the row stays with who removed it and when. */
export const REMOVED = 'removed'

export async function sendStaffMessage(opts: {
  businessId: string
  senderId: string
  recipientId: string | null
  subject: string
  body: string
  isBroadcast: boolean
  /** Made by the phone, so the same message sent twice is one message. */
  id?: string
}): Promise<string | null> {
  const { data, error } = await supabaseAdmin.from('staff_messages').insert({
    ...(opts.id ? { id: opts.id } : {}),
    business_id: opts.businessId,
    sender_id: opts.senderId,
    recipient_id: opts.recipientId,
    subject: opts.subject,
    body: opts.body,
    is_broadcast: opts.isBroadcast,
  }).select('id').single()
  if (error) return null
  return (data as { id: string } | null)?.id ?? null
}

export async function getMessagesForBusiness(
  businessId: string,
  limit = 50,
): Promise<unknown[]> {
  const supabase = createServerSupabaseClient()
  const { data, error } = await supabase.from('staff_messages')
    .select(`
      id, subject, body, is_broadcast, recipient_id, sender_id, held_reason, read_at, created_at,
      sender:sender_id(first_name, last_name, color),
      recipient:recipient_id(first_name, last_name)
    `)
    .eq('business_id', businessId)
    .or(notNotice)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error('staff_messages read failed: ' + error.message)
  // TEAM-2 — staff can now write to each other. Those are between them: the owner's screens list messages to everyone and to or from the owner.
  // Without these two answers we cannot tell the owner's messages from private ones, so say it failed rather than show a short list.
  const { data: biz, error: bizError } = await supabase.from('businesses').select('user_id').eq('id', businessId).maybeSingle()
  if (bizError) throw new Error(bizError.message)
  const { data: own, error: ownError } = await supabase.from('staff_members').select('id').eq('business_id', businessId).eq('user_id', (biz as { user_id?: string } | null)?.user_id ?? '')
  if (ownError) throw new Error(ownError.message)
  const mine = new Set(((own ?? []) as Array<{ id: string }>).map(m => m.id))
  return ((data ?? []) as unknown as Array<{ is_broadcast: boolean; sender_id: string; recipient_id: string | null; held_reason: string | null }>)
    .filter(m => m.held_reason !== REMOVED && (m.is_broadcast || mine.has(m.sender_id) || (m.recipient_id !== null && mine.has(m.recipient_id))))
}

export async function getActiveAnnouncements(businessId: string): Promise<unknown[]> {
  const supabase = createServerSupabaseClient()
  const { data, error } = await supabase.from('staff_announcements')
    .select('id, title, body, priority, expires_at, created_at')
    .eq('business_id', businessId)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    .order('created_at', { ascending: false })
    .limit(20)
  if (error) throw new Error('staff_announcements read failed: ' + error.message)
  return data ?? []
}

export interface InboxMessage { id: string; subject: string | null; body: string; is_broadcast: boolean; recipient_id: string | null; read_at: string | null; created_at: string; sender: { first_name: string; last_name: string; color: string | null } | null }

/**
 * TEAM-1 — one person's inbox: sent to them, or to everyone. `staff_messages.read_at` is one flag for the whole message, so a
 * team message opened by one person showed as read for all; each person's own read is in staff_message_reads.
 * Read by the server for them: with their own login the sender's name came back empty (staff cannot read each other's records).
 */
export async function getInbox(businessId: string, staffId: string, limit = 50): Promise<InboxMessage[]> {
  const { data, error } = await supabaseAdmin.from('staff_messages')
    .select('id, subject, body, is_broadcast, recipient_id, sender_id, held_reason, read_at, created_at, sender:sender_id(first_name, last_name, color)')
    // A notice is never a broadcast, so only the "sent to me" half needs the check. Written as one filter.
    .eq('business_id', businessId).or(`and(recipient_id.eq.${staffId},or(${notNotice})),is_broadcast.eq.true`)
    .order('created_at', { ascending: false }).limit(limit)
  if (error) throw new Error('staff_messages read failed: ' + error.message)
  const rows = ((data ?? []) as unknown as Array<InboxMessage & { sender_id: string; held_reason: string | null }>).filter(m => m.held_reason !== REMOVED)
  const team = rows.filter(m => m.is_broadcast).map(m => m.id)
  const mine = new Map<string, string>()
  if (team.length) {
    const { data: reads, error: readErr } = await supabaseAdmin.from('staff_message_reads').select('message_id, read_at').eq('staff_member_id', staffId).in('message_id', team)
    if (readErr) throw new Error('staff_message_reads read failed: ' + readErr.message)
    for (const r of (reads ?? []) as Array<{ message_id: string; read_at: string }>) mine.set(r.message_id, r.read_at)
  }
  return rows.map(({ sender_id, held_reason: _held, ...m }) => ({ ...m, read_at: m.is_broadcast ? (sender_id === staffId ? m.created_at : mine.get(m.id) ?? null) : m.read_at }))
}

/**
 * TEAM-8 S2 — the message this person may answer: sent to them, or to everyone, and still there. null for anything else, so the answer never says
 * whether a private message between other people exists. A notice is not a message and has nobody to answer.
 */
export async function messageToAnswer(businessId: string, staffId: string, messageId: string): Promise<{ sender_id: string | null; subject: string | null } | null> {
  const { data, error } = await supabaseAdmin.from('staff_messages').select('id, sender_id, recipient_id, is_broadcast, subject, thread_id, held_reason').eq('id', messageId).eq('business_id', businessId).maybeSingle()
  if (error) throw new Error('staff_messages read failed: ' + error.message)
  const m = data as { sender_id: string | null; recipient_id: string | null; is_broadcast: boolean; subject: string | null; thread_id: string | null; held_reason: string | null } | null
  return m && (m.is_broadcast || m.recipient_id === staffId) && m.held_reason !== REMOVED && !(NOTICE_THREADS as readonly string[]).includes(m.thread_id ?? '') ? { sender_id: m.sender_id, subject: m.subject } : null
}

export async function markRead(businessId: string, staffId: string, messageId: string): Promise<{ error?: string; status?: number }> {
  const { data, error } = await supabaseAdmin.from('staff_messages').select('id, is_broadcast, subject').eq('id', messageId).eq('business_id', businessId).or(`recipient_id.eq.${staffId},is_broadcast.eq.true`).maybeSingle()
  if (error) return { error: error.message, status: 500 }
  if (!data) return { error: 'Message not found', status: 404 }
  // TEAM-2 — opening a must-read is not confirming it. The confirm button is in the chat.
  if (String((data as { subject?: string | null }).subject ?? '').startsWith(MUST_READ)) return {}
  const at = new Date().toISOString()
  const { error: e } = (data as { is_broadcast: boolean }).is_broadcast
    ? await supabaseAdmin.from('staff_message_reads').upsert({ business_id: businessId, message_id: messageId, staff_member_id: staffId, read_at: at }, { onConflict: 'message_id,staff_member_id', ignoreDuplicates: true })
    : await supabaseAdmin.from('staff_messages').update({ read_at: at }).eq('id', messageId).eq('business_id', businessId).is('read_at', null)
  return e ? { error: e.message, status: 500 } : {}
}
