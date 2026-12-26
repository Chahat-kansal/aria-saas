/**
 * TEAM-8 — the staff app's one inbox: conversations, notices and must-reads together, each once. They were four lists on two pages: a message to everyone was in
 * "Messages" and in the chat, an announcement was a notice and an announcement, and the badge, Home and the page each counted something different.
 * The badge, Home and the page now all use `inboxNew`. Everything is this person's own, worked out from their login. Server only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { toRead, type Handbook } from './handbook'
import { loadHandbook } from './handbook-store'
import { chatHome, chatNew, type Actor, type ChatHome, type MustRead, type ThreadRow } from './chat'
import type { NoticeKind } from './notices'
import { listNotices, type NoticeView } from './notices-store'

export type InboxItem =
  | { what: 'thread'; id: string; at: string | null; new: number; thread: ThreadRow }
  | { what: 'notice'; id: string; at: string; new: number; kind: NoticeKind; title: string; body: string; /** Where it leads. null = it is all here. */ url: string | null; urgent: boolean; /** The notice to mark read. null = there is none to mark. */ mark: string | null }
/** Something to read and confirm: a must-read from the chat, or a handbook page. A page carries what the handbook asks for when it is marked read. */
export interface InboxMust extends Omit<MustRead, 'from'> { from: string | null; page?: { v: number; hash: string | null } }
export interface InboxView extends Omit<ChatHome, 'threads' | 'musts'> { must: InboxMust[]; items: InboxItem[]; new: number }
interface Announcement { id: string; title: string; body: string; priority: string | null; expires_at: string | null; created_at: string }

/** Read by the server and checked: with the older helper a failed read was "no announcements". */
async function announcements(businessId: string, now: Date): Promise<Announcement[]> {
  const { data, error } = await supabaseAdmin.from('staff_announcements').select('id,title,body,priority,expires_at,created_at').eq('business_id', businessId).order('created_at', { ascending: false }).limit(20)
  if (error) throw new Error('staff_announcements read failed: ' + error.message)
  return ((data ?? []) as Announcement[]).filter(a => !a.expires_at || Date.parse(a.expires_at) > now.getTime())
}

export const mustPages = (h: Handbook, staffId: string): InboxMust[] => toRead(h, staffId).map(p => ({ id: p.id, title: p.title, body: p.body, from: null, at: p.updated_at, page: { v: p.v, hash: p.hash } }))
/** "Please read this page" is a must-read, above, with the page itself. Its notice would be the same thing again. */
export const ownNotices = (notices: NoticeView[]) => notices.filter(n => !(n.kind === 'todo' && n.about.startsWith('page|')))
/** An announcement and the notice about it are one thing: the announcement's own words, and the notice's "read". */
export function noticeItems(notices: NoticeView[], news: Announcement[]): InboxItem[] {
  const about = new Map(news.map(a => [a.id, a])), told = new Set(notices.filter(n => n.kind === 'news').map(n => n.about))
  return [
    ...notices.map((n): InboxItem => { const a = n.kind === 'news' ? about.get(n.about) : undefined; return { what: 'notice', id: n.id, at: n.at, new: n.read ? 0 : 1, kind: n.kind, title: a?.title ?? n.title, body: a?.body ?? n.body, url: n.kind === 'news' ? null : n.url, urgent: n.urgent || a?.priority === 'urgent', mark: n.id } }),
    ...news.filter(a => !told.has(a.id)).map((a): InboxItem => ({ what: 'notice', id: 'news-' + a.id, at: a.created_at, new: 0, kind: 'news', title: a.title, body: a.body, url: null, urgent: a.priority === 'urgent', mark: null })),
  ]
}

export async function loadInbox(a: Actor, now = new Date()): Promise<InboxView> {
  const [{ threads, musts = [], ...chat }, notices, news, handbook] = await Promise.all([chatHome(a, now, true), listNotices(a.business_id, a.me), announcements(a.business_id, now), loadHandbook(a.business_id)])
  const items = [...threads.map((t): InboxItem => ({ what: 'thread', id: t.key, at: t.at, new: t.unread, thread: t })), ...noticeItems(ownNotices(notices), news)].sort((x, y) => String(y.at ?? '').localeCompare(String(x.at ?? '')))
  const must = [...musts, ...mustPages(handbook, a.me)].sort((x, y) => y.at.localeCompare(x.at))
  return { ...chat, must, items, new: items.reduce((n, i) => n + i.new, 0) + must.length }
}
/** The same number, without the rest: for the badge and for Home. */
export async function inboxNew(a: Actor, now = new Date()): Promise<{ chat: number; notices: number }> {
  const [chat, notices, handbook] = await Promise.all([chatNew(a, now), listNotices(a.business_id, a.me), loadHandbook(a.business_id)])
  return { chat, notices: ownNotices(notices).filter(n => !n.read).length + mustPages(handbook, a.me).length }
}
