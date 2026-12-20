import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ensureActiveToken } from './tokens'

/**
 * FIX-ROUND-6 P4 (RULE 7) — ensureActiveToken checks its read error.
 * Before: `const { data } = …maybeSingle()` discarded the error, so a failed read looked like "no live
 * token" and minted another one — an extra live token per failure, never the existing one.
 */
function fakeDb(read: { data: unknown; error: { message: string } | null }, insertError: { message: string } | null = null) {
  const inserts: unknown[] = []
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'gt', 'order', 'limit']) q[m] = () => q
  q.maybeSingle = async () => read
  const db = {
    from: () => ({ ...q, insert: async (row: unknown) => { inserts.push(row); return { error: insertError } } }),
  } as unknown as SupabaseClient
  return { db, inserts }
}

describe('ensureActiveToken', () => {
  it('a failed read returns null and mints NOTHING', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { db, inserts } = fakeDb({ data: null, error: { message: 'connection reset' } })
    expect(await ensureActiveToken(db, 'b1')).toBeNull()
    expect(inserts).toHaveLength(0)
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })

  it('an existing live token is returned, nothing minted', async () => {
    const { db, inserts } = fakeDb({ data: { token: 'tok-live', expires_at: '2099-01-01' }, error: null })
    expect(await ensureActiveToken(db, 'b1')).toBe('tok-live')
    expect(inserts).toHaveLength(0)
  })

  it('no live token (clean read) mints exactly one', async () => {
    const { db, inserts } = fakeDb({ data: null, error: null })
    const t = await ensureActiveToken(db, 'b1')
    expect(t).toMatch(/^[A-Za-z0-9_-]{32}$/)
    expect(inserts).toHaveLength(1)
  })

  it('a failed mint still returns null (unchanged)', async () => {
    const { db } = fakeDb({ data: null, error: null }, { message: 'rls' })
    expect(await ensureActiveToken(db, 'b1')).toBeNull()
  })
})
