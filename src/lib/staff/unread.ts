/** TEAM-8 — how many new things a person has, worked out once. Home, the Inbox tab and the Inbox itself each counted their own way: Home said 7, the badge 3. Server only. */
import { getInbox, type InboxMessage } from './messages'
import { listNotices } from './notices-store'

export interface NewCount { messages: number; notices: number; total: number }
export async function countNew(businessId: string, staffId: string, inbox?: InboxMessage[]): Promise<NewCount> {
  const [mail, notes] = await Promise.all([inbox ?? getInbox(businessId, staffId), listNotices(businessId, staffId)])
  const messages = mail.filter(m => !m.read_at).length, notices = notes.filter(n => !n.read).length
  return { messages, notices, total: messages + notices }
}
