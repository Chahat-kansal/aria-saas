import { describe, it, expect, vi, beforeEach } from 'vitest'

// INBOX-1 P4 — a marketing proposal stays MARKETING when a person taps Send (consent rail), and a
// person's reply takes the thread over (mode human, auto count reset).

const sent: Array<{ category: string }> = []
const patches: Array<Record<string, unknown>> = []
const row = { id: 't1', visitor_id: 'sms:+61412345678', messages: [
  { id: '11111111-1111-1111-1111-111111111111', role: 'assistant', content: 'Thanks Jess', timestamp: 'x', status: 'proposed', category: 'marketing' },
  { id: '22222222-2222-2222-2222-222222222222', role: 'assistant', content: 'Sure!', timestamp: 'x', status: 'proposed', category: 'transactional' },
] }
vi.mock('./store', () => ({
  getThread: async () => row, loadSettings: async () => ({}), loadStateDoc: async () => ({ threads: {} }),
  appendMessages: async () => row, updateMessage: async () => row,
  patchThreadState: async (_b: string, _t: string, fn: () => Record<string, unknown>) => { const p = fn(); patches.push(p); return p },
}))
vi.mock('./channels', () => ({ sendOnChannel: async (a: { category: string }) => { sent.push(a); return { status: 'sent', error: null } }, pingInbox: async () => {}, channelOf: () => 'sms' }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({ select: () => ({ eq: () => ({ limit: () => ({ maybeSingle: async () => ({ data: { name: 'Sip' }, error: null }) }) }) }) }) } }))

import { replyAsPerson } from './service'

beforeEach(() => { sent.length = 0; patches.length = 0 })

describe('sending a proposal', () => {
  it('marketing stays marketing', async () => {
    await replyAsPerson({ businessId: 'b', threadId: 't1', text: 'Thanks Jess', by: 'owner', proposalId: '11111111-1111-1111-1111-111111111111' })
    expect(sent[0].category).toBe('marketing')
  })
  it('a reply is transactional and takes the thread over', async () => {
    await replyAsPerson({ businessId: 'b', threadId: 't1', text: 'Sure!', by: 'owner', proposalId: '22222222-2222-2222-2222-222222222222' })
    expect(sent[0].category).toBe('transactional')
    expect(patches.some(p => p.mode === 'human' && p.auto_count === 0)).toBe(true)
  })
})
