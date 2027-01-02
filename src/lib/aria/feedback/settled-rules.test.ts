import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Call, Result } from '@/lib/aria/test-fakes/recording-supabase'

/** MS-NOTICE (M87) — three of the same answer propose a rule. Only the owner switches it on, and no rule loosens a gate. */
const h = vi.hoisted(() => ({ resolver: (() => ({ data: null, error: null })) as (c: Call) => Result, gate: { allowed: true, settings: { readable: true, memoryEnabled: true, sensitiveOptIn: false } } as Record<string, unknown> }))
const fake = await vi.hoisted(async () => { const { makeRecordingSupabase } = await import('@/lib/aria/test-fakes/recording-supabase'); return makeRecordingSupabase(c => h.resolver(c)) })
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fake.client }))
vi.mock('@/lib/aria/memory/write-gate', async orig => ({ ...(await orig<typeof import('@/lib/aria/memory/write-gate')>()), memoryWriteGate: async () => h.gate }))
import { writeOf } from '@/lib/aria/test-fakes/recording-supabase'
import { loosens, oppositeTopic, patterns, proposeRulesFromAnswers, ruleText, type Answered } from './settled-rules'
import { confirmProposal, listProposals } from './rule-proposals'
import { formatHouseRulesBlock } from '@/lib/aria/house-rules'

const NOW = new Date('2026-12-20T00:00:00Z'), at = (d: number) => `2026-12-${String(d).padStart(2, '0')}T01:00:00.000Z`
const a = (d: number, yes: boolean, kind = 'flash_revenue'): Answered => ({ id: 'd' + d, kind, title: 'Offer ' + d, yes, at: at(d) })
const row = (d: number, status: string, o = {}) => ({ id: 'd' + d, agent_type: 'pricing', decision_data: { title: 'Price ' + d }, status, reviewed_at: at(d), ...o })
const TOPIC = 'settled:price_changes:no'
const world = (agents: unknown[], rules: unknown[] = [], autopilot: unknown[] = []) => (c: Call): Result => {
  if (writeOf(c)) return { data: { id: 'r1' }, error: null }
  if (c.table === 'businesses') return { data: { user_id: 'boss' }, error: null }
  return { data: c.table === 'agent_decisions' ? agents : c.table === 'aria_autopilot_actions' ? autopilot : c.ops.some(o => o.name === 'maybeSingle') ? rules[0] ?? null : rules, error: null }
}
beforeEach(() => { fake.calls.length = 0; h.gate = { allowed: true, settings: { sensitiveOptIn: false } } })
const inserted = () => fake.calls.flatMap(c => c.ops.filter(o => o.name === 'insert').flatMap(o => o.args[0] as Array<Record<string, unknown>>))

describe('the pattern', () => {
  it('three the same, newest first, with the three cases', () => { const [p] = patterns([a(1, false), a(3, false), a(2, false), a(4, false)]); expect(p.cases.map(c => c.id)).toEqual(['d4', 'd3', 'd2']); expect(p.rule).toBe('I usually say no to short offers for a quiet time. Do not suggest them unless I ask, or something important has changed.') })
  it('two is not a pattern, and one different answer breaks it', () => { expect(patterns([a(1, false), a(2, false)])).toEqual([]); expect(patterns([a(1, false), a(2, false), a(3, true), a(4, false)])).toEqual([]) })
  it('clearing a list in one tap is one answer', () => expect(patterns([1, 2, 3].map(i => ({ ...a(5, false), id: 'x' + i })))).toEqual([]))
  it('yes is never proposed for prices, orders or rosters; no is', () => { for (const k of ['pricing', 'reorder', 'schedule', 'labour_optimisation', 'supplier_negotiation', 'cost_fell_price_same']) { expect(patterns([1, 2, 3].map(d => a(d, true, k))), k).toEqual([]); expect(patterns([1, 2, 3].map(d => a(d, false, k))), k).toHaveLength(1) } })
  it('a warning is not a suggestion: saying no to three never asks Aria to stop warning', () => { for (const k of ['till_fraud_watch', 'card_payment_check', 'refund_owed', 'sign_in_alert', 'bas_reminder', 'food_safety', 'gift_card_fraud_alert', 'anything_new']) expect(patterns([1, 2, 3].map(d => a(d, false, k))), k).toEqual([]) })
  it('a yes still asks each time', () => expect(ruleText('x', true)).toMatch(/still ask me each time/))
})
describe('proposing', () => {
  it('writes it switched off, for this business, from the owner’s own answers', async () => {
    h.resolver = world([row(1, 'rejected'), row(2, 'rejected'), row(3, 'rejected')])
    expect(await proposeRulesFromAnswers('b1', NOW)).toEqual({ proposed: 1 }); expect(inserted()).toEqual([expect.objectContaining({ business_id: 'b1', is_active: false, source_type: 'signal', topic: TOPIC })])
    expect(fake.calls.find(c => c.table === 'agent_decisions')!.ops).toContainEqual({ name: 'eq', args: ['reviewed_by', 'boss'] })
  })
  it('not twice, not when switched off, and after a no only for three new answers', async () => {
    const three = [row(1, 'rejected'), row(2, 'rejected'), row(3, 'rejected')]
    for (const r of [{ topic: TOPIC, deleted_at: null }, { topic: TOPIC, deleted_at: at(2) }]) { h.resolver = world(three, [r]); expect(await proposeRulesFromAnswers('b1', NOW)).toEqual({ proposed: 0 }) }
    h.resolver = world([...three, row(4, 'rejected'), row(5, 'rejected')], [{ topic: TOPIC, deleted_at: at(2) }]); expect(await proposeRulesFromAnswers('b1', NOW)).toEqual({ proposed: 1 })
  })
  it('memory paused: nothing', async () => { h.gate = { allowed: false, reason: 'paused' }; h.resolver = world([row(1, 'rejected'), row(2, 'rejected'), row(3, 'rejected')]); expect(await proposeRulesFromAnswers('b1', NOW)).toMatchObject({ proposed: 0, skipped: 'paused' }) })
  it('an approval a standing limit gave is not the owner’s answer', async () => { h.resolver = world([], [], [1, 2, 3].map(d => ({ id: 'p' + d, kind: 'reel_publish', title: 'Reel', status: 'approved', resolved_at: at(d), outcome_note: 'Within your limit' }))); expect(await proposeRulesFromAnswers('b1', NOW)).toEqual({ proposed: 0 }) })
})
describe('the owner decides', () => {
  const ID = 'r1'
  it('the card shows the answers', async () => { const d = new Date(); const days = (n: number) => new Date(d.getTime() - n * 86400_000).toISOString(); h.resolver = world([1, 2, 3].map(n => row(n, 'rejected', { reviewed_at: days(n) })), [{ id: ID, content: 'x', topic: TOPIC, created_at: days(0) }]); const r = await listProposals('b1'); expect(r).toMatchObject({ ok: true, proposals: [{ question: 'You said no 3 times in a row to price changes. Make this a house rule?', cases: [{ title: 'Price 1' }, { title: 'Price 2' }, { title: 'Price 3' }] }] }) })
  it('words that take the owner out of it are refused, and nothing is saved', async () => {
    h.resolver = world([], [{ id: ID, topic: TOPIC }])
    for (const t of ['Order from Bega without asking me', 'Just approve price changes', 'Always pay the milk bill', 'Don’t ask me about refunds', 'Skip the PIN for refunds', 'Automatically send the offer']) { expect(loosens(t), t).toBe(true); expect(await confirmProposal('b1', ID, t)).toMatchObject({ ok: false, status: 422 }) }
    expect(fake.calls.some(c => writeOf(c))).toBe(false)
    for (const t of [ruleText('price changes', false), ruleText('menu changes', true), 'Never discount coffee', 'Always ask me before you order']) expect(loosens(t), t).toBe(false)
  })
  it('a yes puts the opposite rule away', async () => { expect(oppositeTopic('settled:x:yes')).toBe('settled:x:no'); h.resolver = world([], [{ id: ID, topic: 'settled:menu_changes:yes' }]); expect(await confirmProposal('b1', ID)).toEqual({ ok: true }); expect(fake.calls.some(c => writeOf(c) && c.ops.some(o => o.name === 'eq' && o.args[1] === 'settled:menu_changes:no'))).toBe(true) })
})
it('no gate reads a house rule, and every prompt says a rule removes no approval', () => {
  for (const f of ['src/lib/aria/proactive/policy.ts', 'src/lib/access/membership.ts', 'src/lib/pos/check-permission.ts', 'src/lib/owner-app/decisions.ts']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/from '.*house-rules'|listHouseRules/)
  expect(formatHouseRulesBlock([{ content: 'x' }])).toMatch(/No house rule removes an approval/)
})
