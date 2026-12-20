import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-SAFETY-1 PHASE 6 — the regex memory writer must write rows aria_business_memory accepts.
// Live schema (information_schema + pg_constraint, 20 Dec 2026):
const LIVE_COLUMNS = new Set([
  'id', 'business_id', 'kind', 'content', 'topic', 'source_type', 'source_id', 'confidence', 'importance',
  'created_at', 'last_referenced_at', 'reference_count', 'superseded_by', 'is_active', 'deleted_at', 'deleted_reason',
  // PARITY-FEAT-1 P2 — migration 20261220010934 (parity 05) added these; re-read live 20 Dec 2026. The
  // writer now sets `sensitivity` and `source_conversation_id`, which is why this list grew.
  'embedding', 'embedding_model', 'sensitivity', 'owner_edited_at', 'goal_id', 'source_conversation_id',
])
const KIND_CHECK = new Set(['preference', 'fact', 'tried', 'decision', 'concern', 'goal', 'pattern'])
const SOURCE_TYPE_CHECK = new Set(['conversation', 'action_outcome', 'signal', 'manual'])

const db: { inserts: Array<Record<string, unknown>>; insertError: { message: string } | null; readError: { message: string } | null; limited: boolean } =
  { inserts: [], insertError: null, readError: null, limited: false }

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'is', 'ilike']) q[m] = () => q
      q.limit = () => { db.limited = true; return q }
      q.maybeSingle = () => Promise.resolve({ data: null, error: db.readError })
      q.insert = (row: Record<string, unknown>) => { db.inserts.push(row); return Promise.resolve({ error: db.insertError }) }
      return q
    },
  },
}))

beforeEach(() => { db.inserts = []; db.insertError = null; db.readError = null; db.limited = false })

describe('maybeWriteMemory', () => {
  it('every trigger writes only live columns, an allowed kind and an allowed source_type', async () => {
    const { maybeWriteMemory, MEMORY_TRIGGERS } = await import('./memory-writer')
    for (const t of MEMORY_TRIGGERS) expect(KIND_CHECK.has(t.kind)).toBe(true)
    await maybeWriteMemory('biz-1', [
      'We open at 7am every day.',
      'Our busiest day is Saturday.',
      'Our main supplier is Five Senses.',
      'We sell flat whites for $4.50 each.',
      "We don't want to discount coffee.",
      "We're planning to open a second store.",
      'Our goal is 200 covers a day.',
    ].join(' '), '')
    expect(db.inserts.length).toBe(7)
    for (const row of db.inserts) {
      for (const k of Object.keys(row)) expect(LIVE_COLUMNS.has(k), `column ${k}`).toBe(true)
      expect(KIND_CHECK.has(String(row.kind))).toBe(true)
      expect(SOURCE_TYPE_CHECK.has(String(row.source_type))).toBe(true)
    }
    expect(db.limited).toBe(true)
  })

  it('a rejected insert is logged, not swallowed', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    db.insertError = { message: 'new row violates check constraint' }
    const { maybeWriteMemory } = await import('./memory-writer')
    await maybeWriteMemory('biz-1', 'We open at 7am every day.', '')
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('memory NOT written'), 'new row violates check constraint')
    spy.mockRestore()
  })

  it('a failed dedupe read writes nothing (it cannot tell a duplicate)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    db.readError = { message: 'JSON object requested, multiple rows returned' }
    const { maybeWriteMemory } = await import('./memory-writer')
    await maybeWriteMemory('biz-1', 'We open at 7am every day.', '')
    expect(db.inserts).toHaveLength(0)
    spy.mockRestore()
  })
})
