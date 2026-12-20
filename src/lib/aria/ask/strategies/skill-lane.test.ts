import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * PARITY-10 P2 — the `skill` lane's teach-a-job path, end to end at the lane: a chat's own turns become a
 * saved skill (aria_skills row, data_scope.taught), tenant-filtered reads, the 20-skill cap, and the honest
 * answer when there is nothing to learn. The DB is in memory; every filter the code asks for is applied.
 */
const db: { tables: Record<string, Array<Record<string, unknown>>>; inserts: Array<{ table: string; row: Record<string, unknown> }> } = { tables: {}, inserts: [] }

vi.mock('@/lib/supabase-admin', () => {
  function query(table: string) {
    const filters: Array<(r: Record<string, unknown>) => boolean> = []
    let lim: number | null = null
    const rows = () => { const all = (db.tables[table] ?? []).filter(r => filters.every(f => f(r))); return lim == null ? all : all.slice(0, lim) }
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return q },
      limit: (n: number) => { lim = n; return q },
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (res: (v: unknown) => unknown) => Promise.resolve({ data: rows(), error: null }).then(res),
      insert: (row: Record<string, unknown>) => {
        db.inserts.push({ table, row })
        ;(db.tables[table] ??= []).push({ id: 'new-' + db.inserts.length, ...row })
        return { select: () => ({ single: async () => ({ data: { id: 'new-' + db.inserts.length }, error: null }) }) }
      },
    }
    return q
  }
  return { supabaseAdmin: { from: (t: string) => query(t) } }
})
vi.mock('../pipeline/turn-persistence', () => ({
  upsertConversation: async (_b: string, _u: string, c: string | null) => c ?? 'conv-new',
  provenanceTail: () => [undefined, undefined, undefined, undefined],
}))
vi.mock('@vercel/functions', () => ({ waitUntil: () => {} }))

const { skillStrategy } = await import('./skill')

const BID = 'biz-a'
const ctx = (message: string, conversationId: string | null = 'conv-1') => ({
  input: { bid: BID, userId: 'u1', message, conversationId, clientMessages: [], branchIntent: { mode: 'append' } },
  understanding: {}, grounding: { kind: 'none', anchorSet: { figures: [], queries: [], emptyReason: 'x' } }, strategy: { name: 'skill', reason: 'r', firedFeatures: [] },
}) as never

beforeEach(() => {
  db.inserts = []
  db.tables = {
    aria_conversations: [
      { id: 'conv-1', business_id: BID, messages: [
        { role: 'user', content: '/order' },
        { role: 'assistant', content: '**Weekly supplier order** …' },
        { role: 'user', content: 'Drop the milk to 6 crates, we close Tuesday' },
        { role: 'user', content: 'old wording', superseded_at: '2026-12-20T00:00:00Z' },
        { role: 'user', content: 'ok' },
        { role: 'user', content: 'Add 2 boxes of 8oz cups' },
      ] },
      // Another business's chat with the same id shape — must never be read.
      { id: 'conv-2', business_id: 'biz-b', messages: [{ role: 'user', content: 'their secret job' }] },
    ],
    aria_skills: [],
  }
})

describe('PARITY-10 P2 · teach Aria a job', () => {
  it('"save this as a skill called Monday order" saves the chat\'s steps, base job and a slash', async () => {
    const r = await skillStrategy(ctx('save this as a skill called Monday order'))
    expect(r?.lane).toBe('skill')
    expect(db.inserts).toHaveLength(1)
    const row = db.inserts[0].row
    expect(row).toMatchObject({ business_id: BID, name: 'Monday order', built_in: false, kind: 'skill', enabled: true, allowed_tools: [] })
    expect((row.data_scope as { taught: unknown }).taught).toEqual({
      slash: 'monday-order', base: 'order', source_conversation_id: 'conv-1',
      steps: ['Run Weekly supplier order (/order)', 'Drop the milk to 6 crates, we close Tuesday', 'Add 2 boxes of 8oz cups'],
    })
    expect(String(row.system_prompt_addition)).toMatch(/1\. Run Weekly supplier order[\s\S]*3\. Add 2 boxes/)
    expect(r?.text).toMatch(/Run it any time with \*\*\/monday-order\*\*/)
  })

  it('reads only THIS business\'s chat — another tenant\'s conversation id teaches nothing', async () => {
    const r = await skillStrategy(ctx('save this as a skill', 'conv-2'))
    expect(db.inserts).toHaveLength(0)
    expect(r?.text).toMatch(/nothing in this chat to learn from/)
  })

  it('a second skill with the same name gets its own slash', async () => {
    await skillStrategy(ctx('save this as a skill called Monday order'))
    await skillStrategy(ctx('save this as a skill called Monday order'))
    expect((db.inserts[1].row.data_scope as { taught: { slash: string } }).taught.slash).toBe('monday-order-2')
  })

  it('the 20-custom-skill cap holds — nothing saved, the owner is told', async () => {
    db.tables.aria_skills = Array.from({ length: 20 }, (_, i) => ({ id: 's' + i, business_id: BID, built_in: false, data_scope: null }))
    const r = await skillStrategy(ctx('save this as a skill'))
    expect(db.inserts).toHaveLength(0)
    expect(r?.text).toMatch(/20 custom skills already/)
  })

  it('declines a slash it does not know, and a taught skill with no built-in base (main runs those)', async () => {
    expect(await skillStrategy(ctx('/payroll'))).toBeNull()
    db.tables.aria_skills = [{ id: 't1', business_id: BID, built_in: false, kind: 'skill', enabled: true, name: 'Bench wipe', system_prompt_addition: 'x', data_scope: { taught: { slash: 'bench-wipe', steps: ['wipe the bench'], base: null } } }]
    expect(await skillStrategy(ctx('/bench-wipe'))).toBeNull()
  })
})
