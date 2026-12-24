import { supabaseAdmin } from '@/lib/supabase-admin'
import { readPrivacySettings } from '@/lib/aria/privacy/settings'
import { keywords } from '@/lib/aria/goals/goal-files'
import { loadChatMarks } from '@/lib/aria/privacy/chat-marks'
import { renderPath, type ThreadMessage } from '@/lib/aria/conversation-branch'
import { bestMatchingMessage } from '@/lib/aria/search-match'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { toAESTWallClock } from '@/lib/date-au'

/**
 * GAPS-1 (H5) — ONE SUMMARY PER CHAT, AND THE RIGHT ONES FOUND AGAIN.
 *
 * The table's key is (business_id, conversation_date, mode), and `mode` was always 'ask_aria': every chat
 * on a day overwrote the one before it. `mode` is free text, so it now names the chat, which gives each its
 * own row with no schema change and lets an answer link back to it. Old 'ask_aria' rows still read.
 */
const PREFIX = 'ask_aria:'
export const summaryMode = (conversationId: string) => PREFIX + conversationId
export const chatOfMode = (mode: string | null | undefined): string | null =>
  mode?.startsWith(PREFIX) && /^[0-9a-f-]{36}$/i.test(mode.slice(PREFIX.length)) ? mode.slice(PREFIX.length) : null

export interface PastChat { conversation_date: string; mode: string; summary: string | null; key_decisions: string[] | null; followup_promised: string[] | null }

/** The owner is asking about an earlier chat, not just a topic one happened to touch. */
export const ASKS_ABOUT_PAST = /\b(last time|earlier chat|previous(ly)? (chat|conversation|discuss)|(did|have) (we|i|you) (decide|decided|agree|agreed|say|said|talk|talked|discuss|discussed)|we (decided|agreed|talked|discussed)|what did (we|i) (decide|agree|say)|you (said|told me|promised)|remember when)\b/i

/** The newest row of each chat, best match first. A passing word in common is not a match. Pure. */
export function pickPastChats(rows: PastChat[], question: string, currentId: string | null, max = 3): PastChat[] {
  const words = keywords(question), asks = ASKS_ABOUT_PAST.test(question), seen = new Set<string>()
  return rows
    .filter(r => { const id = chatOfMode(r.mode) ?? r.conversation_date; if (!r.summary || (currentId && id === currentId) || seen.has(id)) return false; seen.add(id); return true })
    .map(r => {
      const text = [r.summary, ...(r.key_decisions ?? []), ...(r.followup_promised ?? [])].join(' ').toLowerCase()
      return { r, score: words.filter(w => text.includes(w)).length }
    })
    .filter(x => x.score >= (asks ? 1 : 2))
    .sort((a, b) => b.score - a.score || b.r.conversation_date.localeCompare(a.r.conversation_date))
    .slice(0, max).map(x => x.r)
}

export function pastChatsFact(chats: PastChat[], asked: boolean): string {
  if (chats.length === 0) return asked ? '\n\n[The owner may be asking about an earlier chat. No saved chat summary matches. Say you did not find it; do not reconstruct it.]' : ''
  return '\n\n[EARLIER CHATS WITH THIS OWNER THAT TOUCH THIS QUESTION. Figures in them were true then, not now: read current ones with your tools. When one matters, say the date and link it with its markdown link.]\n'
    + chats.map(c => {
      const id = chatOfMode(c.mode), date = c.conversation_date.split('-').reverse().join('/')
      return '- ' + date + (id ? ' [open that chat](/dashboard/ask-aria?c=' + id + ')' : '') + ': ' + c.summary
        + (c.key_decisions?.length ? ' The owner decided: ' + c.key_decisions.join('; ') + '.' : '')
        + (c.followup_promised?.length ? ' To follow up: ' + c.followup_promised.join('; ') + '.' : '')
    }).join('\n')
}

/** '' when memory is off, nothing matches, or the read fails (logged). No model call. */
export async function pastChatsBlock(businessId: string, question: string, currentId: string | null): Promise<string> {
  const privacy = await readPrivacySettings(businessId)
  if (!privacy.readable || !privacy.memoryEnabled) return ''
  const since = new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10)
  const { data, error } = await supabaseAdmin.from('aria_conversation_summaries')
    .select('conversation_date, mode, summary, key_decisions, followup_promised')
    .eq('business_id', businessId).gte('conversation_date', since)
    .order('conversation_date', { ascending: false }).order('created_at', { ascending: false }).limit(200)
  if (error) { console.error('[past-chats] read failed; answering without them:', error.message); return '' }
  const asked = ASKS_ABOUT_PAST.test(question), found = pickPastChats((data ?? []) as PastChat[], question, currentId)
  // Most chats are one question and its answer, too short to be summarised, and 860 were had before summaries were kept
  // one per chat. Asked about the past, those are searched as they were written (the same index the owner's search uses).
  const words = asked ? await searchOldChats(businessId, question, [currentId, ...found.map(c => chatOfMode(c.mode))]) : []
  return pastChatsFact([...found, ...words].slice(0, 5), asked)
}

const flat = (s: string, n: number) => { const t = s.replace(/\[DELIVERABLE:[^\]]*\]|<json_blocks>[\s\S]*/g, ' ').replace(/[*#`>|]+/g, ' ').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t }

/** FEAT-186 (H5) — earlier chats by their own words. Never a private chat, one with memory off, or one deleted. No model call. */
export async function searchOldChats(businessId: string, question: string, skip: Array<string | null>, max = 3): Promise<PastChat[]> {
  const words = keywords(question.replace(ASKS_ABOUT_PAST, ' ')).slice(0, 8)
  if (words.length === 0) return []
  try {
    const [tz, marks, { data, error }] = await Promise.all([
      resolveBusinessTimezone(businessId), loadChatMarks(businessId),
      supabaseAdmin.from('aria_conversations').select('id, messages, last_message_at')
        .eq('business_id', businessId).is('deleted_at', null).eq('is_incognito', false)
        .textSearch('search_tsv', words.map(w => '"' + w.replace(/"/g, '') + '"').join(' OR '), { type: 'websearch', config: 'english' })
        .order('last_message_at', { ascending: false }).limit(40),
    ])
    if (error) throw new Error(error.message)
    const need = Math.min(2, words.length)
    return ((data ?? []) as Array<{ id: string; messages: unknown; last_message_at: string }>)
      .filter(c => !skip.includes(c.id) && !marks.off.includes(c.id))
      .map(c => {
        const live = renderPath((Array.isArray(c.messages) ? c.messages : []) as ThreadMessage[]), text = live.map(m => String(m.content ?? '')).join(' ').toLowerCase()
        return { c, live, score: words.filter(w => text.includes(w)).length }
      })
      .filter(x => x.score >= need)
      .sort((a, b) => b.score - a.score || b.c.last_message_at.localeCompare(a.c.last_message_at)).slice(0, max)
      .map(({ c, live }) => {
        const hit = Math.max(0, bestMatchingMessage(live, words.join(' ')).index), at = live[hit]?.role === 'user' ? hit : Math.max(0, hit - 1)
        const said = live[at], reply = live[at + 1]
        return { conversation_date: toAESTWallClock(c.last_message_at, tz).toISOString().slice(0, 10), mode: summaryMode(c.id), key_decisions: null, followup_promised: null,
          summary: (said?.role === 'user' ? 'the owner said “' + flat(String(said.content ?? ''), 200) + '”' : '') + (reply && reply.role !== 'user' ? ' and you answered “' + flat(String(reply.content ?? ''), 300) + '”' : '') }
      })
      .filter(c => c.summary.length > 0)
  } catch (e) { console.error('[past-chats] search failed; answering without them:', (e as Error).message); return [] }
}
