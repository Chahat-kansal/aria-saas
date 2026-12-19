import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * PARITY-2A PHASE 1 — A REOPENED THREAD KEEPS ITS CHARTS AND FOLLOW-UP CHIPS.
 *
 * Driven by running the real functions against a STATEFUL database double: `upsertConversation`
 * writes the turn exactly as a lane does, then `attachTurnExtras` attaches the blocks and follow-ups,
 * and the assertions read the `messages` array the history route would hand back. Measured before:
 * 0 of 920 stored assistant messages carried either field.
 */

type Row = { id: string; business_id: string; messages: Array<Record<string, unknown>>; message_count: number }
const db: { row: Row | null; updates: number } = { row: null, updates: 0 }

vi.mock('@/lib/supabase-admin', () => {
  const builder = () => {
    const filters: Record<string, unknown> = {}
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const self: any = {}
    self.eq = (k: string, v: unknown) => { filters[k] = v; return self }
    self.select = () => self
    self.maybeSingle = async () => {
      const r = db.row
      if (!r || (filters.id && filters.id !== r.id) || (filters.business_id && filters.business_id !== r.business_id)) {
        return { data: null, error: null }
      }
      return { data: JSON.parse(JSON.stringify(r)), error: null }
    }
    self.update = (patch: Partial<Row>) => {
      const run = () => {
        if (db.row && filters.id === db.row.id && (!filters.business_id || filters.business_id === db.row.business_id)) {
          db.row = { ...db.row, ...patch } as Row
          db.updates++
        }
        return { data: null, error: null }
      }
      const chain: Record<string, unknown> = {}
      chain.eq = (k: string, v: unknown) => { filters[k] = v; return chain }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      chain.then = (res: any, rej: any) => Promise.resolve(run()).then(res, rej)
      return chain
    }
    return self
  }
  return { supabaseAdmin: { from: () => builder() } }
})
vi.mock('@/lib/ai-router', () => ({ ariaChatWithProvider: async () => ({ text: 'A title' }) }))

const { upsertConversation, attachTurnExtras, extrasOf, withTurnExtras, MAX_STORED_BLOCKS_BYTES } = await import('./turn-persistence')

const CHART = { type: 'kpi_row', items: [{ label: 'Sales today', value: '$22.50' }] }

function seedThread(messages: Array<Record<string, unknown>> = []) {
  db.row = { id: 'c1', business_id: 'b1', messages, message_count: messages.length }
  db.updates = 0
}
const live = () => (db.row?.messages ?? []).filter(m => !m.superseded_at)

describe('PARITY-2A P1 · blocks and follow-ups are stored with the answer', () => {
  beforeEach(() => seedThread([
    { role: 'user', content: 'earlier q', ts: '2026-12-01T00:00:00.000Z' },
    { role: 'assistant', content: 'earlier a', ts: '2026-12-01T00:00:01.000Z' },
  ]))

  it('a lane saves the answer, the spine attaches its chart and chips to THAT answer', async () => {
    const started = new Date(Date.now() - 5).toISOString()
    await upsertConversation('b1', 'u1', 'c1', 'how are sales', 'Sales are $22.50 today.', 'question')
    const out = await attachTurnExtras('b1', { conversationId: 'c1', blocks: [CHART] as never, followups: ['Compare to last week', 'Draft a promo'] }, started)
    expect(out).toBe('attached')
    const answer = live().at(-1)!
    expect(answer.content).toBe('Sales are $22.50 today.')
    expect(answer.blocks).toEqual([CHART])
    expect(answer.followups).toEqual(['Compare to last week', 'Draft a promo'])
    // the earlier answer is untouched
    expect(live()[1]!.blocks).toBeUndefined()
  })

  it('⚠️ a turn that stored no answer never pins its chart on the PREVIOUS answer', async () => {
    const started = new Date().toISOString()
    const out = await attachTurnExtras('b1', { conversationId: 'c1', blocks: [CHART] as never, followups: ['x'] }, started)
    expect(out).toBe('no_answer_this_turn')
    expect(db.updates).toBe(0)
    expect(live()[1]!.blocks).toBeUndefined()
  })

  it('another business cannot be written to (business_id scopes the read and the write)', async () => {
    const started = new Date(Date.now() - 5).toISOString()
    await upsertConversation('b1', 'u1', 'c1', 'q', 'a', 'question')
    const before = db.updates
    expect(await attachTurnExtras('b2', { conversationId: 'c1', blocks: [CHART] as never, followups: null }, started)).toBe('no_answer_this_turn')
    expect(db.updates).toBe(before)
  })

  it('nothing to store → no database call at all', async () => {
    expect(await attachTurnExtras('b1', { conversationId: 'c1', blocks: [], followups: [] }, new Date().toISOString())).toBe('nothing_to_store')
    expect(db.updates).toBe(0)
  })

  it('a regenerated answer gets its OWN extras; the superseded one keeps what it had', async () => {
    const t1 = new Date(Date.now() - 10).toISOString()
    await upsertConversation('b1', 'u1', 'c1', 'q', 'first', 'question')
    await attachTurnExtras('b1', { conversationId: 'c1', blocks: null, followups: ['one'] }, t1)
    const t2 = new Date().toISOString()
    await new Promise(r => setTimeout(r, 2))
    await upsertConversation('b1', 'u1', 'c1', 'q', 'second', 'question', undefined, undefined, { mode: 'regenerate' })
    await attachTurnExtras('b1', { conversationId: 'c1', blocks: null, followups: ['two'] }, t2)
    const all = db.row!.messages
    expect(all.find(m => m.content === 'first')!.followups).toEqual(['one'])
    expect(all.find(m => m.content === 'second')!.followups).toEqual(['two'])
  })
})

describe('PARITY-2A P1 · the pure pieces', () => {
  it('extrasOf drops empties, caps follow-ups and refuses an oversized block set', () => {
    expect(extrasOf({ blocks: [], followups: ['', '  '] })).toBeNull()
    expect(extrasOf({ blocks: null, followups: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })!.followups).toHaveLength(6)
    const huge = [{ type: 'text', text: 'x'.repeat(MAX_STORED_BLOCKS_BYTES) }]
    expect(extrasOf({ blocks: huge as never, followups: null })).toBeNull()
  })

  it('withTurnExtras never overwrites extras an answer already has', () => {
    const ts = '2026-12-20T00:00:00.000Z'
    const msgs = [{ role: 'assistant', content: 'a', ts, followups: ['kept'] }]
    expect(withTurnExtras(msgs, { followups: ['new'] }, ts)).toBeNull()
  })
})
