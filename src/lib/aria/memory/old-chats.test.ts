import { beforeEach, describe, expect, it, vi } from 'vitest'
/** FEAT-186 (H5) — "what did we decide about…" finds chats that were never summarised, and only the ones it may use. */
const h = vi.hoisted(() => ({ chats: [] as Array<Record<string, unknown>>, off: [] as string[], asked: [] as string[], eqs: [] as string[], fail: false, memory: true, summaries: [] as unknown[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  let rows = t === 'aria_conversations' ? h.chats.slice() : h.summaries.slice() as Array<Record<string, unknown>>
  const q: Record<string, unknown> = {
    select: () => q, gte: () => q, order: () => q, limit: () => q,
    eq: (k: string, v: unknown) => { h.eqs.push(t + '.' + k + '=' + v); if (t === 'aria_conversations') rows = rows.filter(r => r[k] === v); return q },
    is: (k: string, v: unknown) => { rows = rows.filter(r => (r[k] ?? null) === v); return q },
    textSearch: (_c: string, w: string) => { h.asked.push(w); return q },
    then: (f: (v: unknown) => void) => f({ data: h.fail && t === 'aria_conversations' ? null : rows, error: h.fail && t === 'aria_conversations' ? { message: 'down' } : null }),
  }
  return q
} } }))
vi.mock('@/lib/aria/privacy/settings', () => ({ readPrivacySettings: async () => ({ readable: true, memoryEnabled: h.memory }) }))
vi.mock('@/lib/aria/privacy/chat-marks', () => ({ loadChatMarks: async () => ({ off: h.off, tags: {} }) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
import { pastChatsBlock, searchOldChats } from './past-chats'

const id = (n: number) => `${n}${'1'.repeat(7)}-1111-4111-8111-111111111111`
const chat = (n: number, q: string, a: string, o: object = {}) => ({ id: id(n), business_id: 'b', deleted_at: null, is_incognito: false, last_message_at: '2026-12-22T20:10:00Z', messages: [{ role: 'user', content: q }, { role: 'assistant', content: a }], ...o })
beforeEach(() => { Object.assign(h, { off: [], asked: [], eqs: [], fail: false, memory: true, summaries: [], chats: [
  chat(1, 'Should we change milk supplier?', '**Yes.** Riverina is cheaper by the crate. [DELIVERABLE:x]'), chat(2, 'How is the weather', 'Sunny'),
  chat(3, 'private milk supplier', 'x', { is_incognito: true }), chat(4, 'deleted milk supplier', 'x', { deleted_at: '2026-12-01' }), chat(5, 'other shop milk supplier', 'x', { business_id: 'z' }),
] }) })
const Q = 'what did we decide about the milk supplier?'

describe('earlier chats, by their own words', () => {
  it('finds the short chat, dates it on the venue’s calendar, links it, and quotes both sides plainly', async () => {
    const b = await pastChatsBlock('b', Q, null)
    expect(b).toContain('23/12/2026 [open that chat](/dashboard/ask-aria?c=' + id(1) + ')') // 20:10 UTC is the 23rd in Melbourne
    expect(b).toContain('“Should we change milk supplier?”'); expect(b).toContain('Yes. Riverina is cheaper'); expect(b).not.toMatch(/DELIVERABLE|\*\*/)
    for (const n of [2, 3, 4, 5]) expect(b).not.toContain(id(n))
    expect(h.eqs).toContain('aria_conversations.business_id=b')
  })
  it('a chat with memory off, and the chat we are in, are never quoted', async () => {
    h.off = [id(1)]; expect(await searchOldChats('b', Q, [])).toEqual([])
    h.off = []; expect(await searchOldChats('b', Q, [id(1)])).toEqual([])
  })
  it('is not searched for an ordinary question, or when memory is off', async () => {
    await pastChatsBlock('b', 'which milk supplier is cheaper', null); expect(h.asked).toEqual([])
    h.memory = false; expect(await pastChatsBlock('b', Q, null)).toBe(''); expect(h.asked).toEqual([])
  })
  it('a failed search says nothing was found instead of inventing it', async () => { h.fail = true; expect(await pastChatsBlock('b', Q, null)).toContain('did not find it') })
})
