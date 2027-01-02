import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Shown } from './rule-drafts'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, days: [] as unknown[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({ getRevenueByDay: async () => h.days }))
const { draftRules } = await import('./rule-drafts')
const { answerRuleDraft, readRuleDrafts } = await import('./rule-drafts-load')
const { correctIntoRule } = await import('./house-rules')
const { originsOf } = await import('./rule-origin')

const days = (weeks: number, shut: number[] = [1]) => Array.from({ length: weeks * 7 }, (_, i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10)).filter(d => !shut.includes(new Date(d).getUTCDay()))
  .map((date): Shown['days'][number] => { const sat = new Date(date).getUTCDay() === 6; return { date, revenue: sat ? 2000 : 1000, transaction_count: 50, by_hour: sat ? { 8: 100, 9: 600, 10: 700, 11: 500, 12: 100 } : { 9: 1000 } } })
const none = { days: [], prices: [], lines: [] }, NOW = new Date('2027-01-05T01:00:00Z')

describe('S3-2 rules drafted from the till', () => {
  it('the busiest time and the day it is shut, with what was counted', () => {
    expect(draftRules({ ...none, days: days(8) }, new Set()).map(d => d.content)).toEqual(['Saturday 9 am to 12 pm is our busiest time.', 'We are closed on Mondays.'])
    expect(draftRules({ ...none, days: days(8) }, new Set(['peak']))[0].saw).toBe('Not one sale on that day in 8 weeks.')
  })
  it('three weeks is the least it will speak from; a flat week has no busiest day', () => {
    expect(draftRules({ ...none, days: days(2) }, new Set())).toEqual([]); expect(draftRules({ ...none, days: days(8, []).map(d => ({ ...d, revenue: 1000 })) }, new Set())).toEqual([])
  })
  it('how prices end: the biggest step that nine in ten keep to', () => {
    const r = (prices: number[]) => draftRules({ ...none, prices }, new Set()).map(d => d.content)
    expect(r(Array.from({ length: 20 }, (_, i) => 4 + i * .5))).toEqual(['We round prices to $0.50.']); expect(r(Array.from({ length: 20 }, (_, i) => i + .95))).toEqual(['Our prices end in 95 or 99 cents.'])
    expect(r([4.13, 5.27, 6.91, ...Array.from({ length: 13 }, (_, i) => i + 1)])).toEqual([]); expect(r([4, 5])).toEqual([])
  })
  it('never discounted, only in a shop that does discount', () => {
    const lines = [...Array.from({ length: 120 }, () => ({ category: 'Coffee', odd: false })), ...Array.from({ length: 25 }, () => ({ category: 'Cake', odd: true }))]
    expect(draftRules({ ...none, lines }, new Set()).map(d => d.content)).toEqual(['We never discount coffee.']); expect(draftRules({ ...none, lines: lines.slice(0, 120) }, new Set())).toEqual([])
  })
})
describe('answering', () => {
  beforeEach(() => { h.days = days(8, []); h.db = schemaDb({ agent_settings: [], pos_products: [], pos_sale_items: [], aria_business_memory: [], aria_conversations: [] }) })
  it('nothing is a rule before the yes; the owner’s words win; either answer is asked once', async () => {
    expect((await readRuleDrafts('a', NOW)).map(d => d.key)).toEqual(['peak']); expect(h.db.tables.aria_business_memory).toHaveLength(0)
    expect((await answerRuleDraft('a', 'peak', true, 'Saturday mornings are mad', NOW)).ok).toBe(true)
    expect(h.db.tables.aria_business_memory[0]).toMatchObject({ kind: 'house_rule', content: 'Saturday mornings are mad', source_type: 'owner_stated' }); expect(await readRuleDrafts('a', NOW)).toEqual([])
    h.db.tables.agent_settings = []; h.db.tables.aria_business_memory = []; await answerRuleDraft('a', 'peak', false, null, NOW)
    expect(h.db.tables.aria_business_memory).toHaveLength(0); expect((await answerRuleDraft('a', 'peak', true, null, NOW)).status).toBe(409)
  })
})
describe('S8a a correction becomes the rule', () => {
  const mem = { id: 'm1', business_id: 'a', kind: 'fact', content: 'Milk comes on Monday', topic: 'suppliers', source_type: 'conversation', source_conversation_id: 'c1', created_at: '2026-12-01T00:00:00Z', is_active: true, deleted_at: null }
  beforeEach(() => { h.db = schemaDb({ aria_business_memory: [mem, { ...mem, id: 'm2', source_type: 'signal', source_conversation_id: null }, { ...mem, id: 'm3', source_type: 'action_outcome', source_conversation_id: null }], aria_conversations: [{ id: 'c1', business_id: 'a', title: 'Milk', user_id: 'o', deleted_at: null }] }) })
  it('the new words are a rule from the same chat; the old are put away and point at it', async () => {
    const r = await correctIntoRule({ businessId: 'a', memoryId: 'm1', content: 'Milk comes on Tuesday' }), id = r.ok ? r.id : ''
    expect(h.db.tables.aria_business_memory.find(m => m.id === id)).toMatchObject({ kind: 'house_rule', content: 'Milk comes on Tuesday', topic: 'suppliers', is_active: true })
    expect(h.db.tables.aria_business_memory[0]).toMatchObject({ is_active: false, superseded_by: id, content: 'Milk comes on Monday' })
    expect((await originsOf('a', [id]))[id]).toMatchObject({ kind: 'chat', title: 'Milk' })
  })
  it('another shop’s memory is not touched; if the old cannot be put away, there is no new rule', async () => {
    expect((await correctIntoRule({ businessId: 'b', memoryId: 'm1', content: 'x y z' })).ok).toBe(false)
  })
  it('every memory says where it came from', async () => { const o = await originsOf('a', ['m1', 'm2', 'm3']); expect([o.m1.kind, o.m2.kind, o.m3.kind]).toEqual(['chat', 'records', 'result']) })
})
