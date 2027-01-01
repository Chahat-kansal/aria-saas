import { describe, it, expect, vi, beforeEach } from 'vitest'
const h = vi.hoisted(() => ({ calls: [] as Array<Record<string, unknown>>, raw: '', limited: false, sent: [] as Array<Record<string, unknown>> }))
vi.mock('@/lib/supabase-admin', async () => { const m = await import('./test-db'); return { supabaseAdmin: { from: m.from, storage: m.storage } } })
vi.mock('@/lib/supabase-server', async () => { const m = await import('./test-db'); return { createServerSupabaseClient: () => ({ from: m.from }) } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/ai/gateway', () => ({ callModel: async (r: Record<string, unknown>) => { h.calls.push(r); return { ok: true, raw: h.raw } } }))
vi.mock('@/lib/rate-limit', () => ({ limit: async () => ({ ok: !h.limited }) }))
import { hasAllergenContent } from '@/lib/aria/language/staff-translate'
import { certain, isHowTo, NOT_WRITTEN, pointed, quote, rank, type Source } from './how-to'
import { askManager, questionDone, waitingQuestions } from './how-to-store'
import { askMe } from './ask-me-store'
import type { PortalIdentity } from './portal'
import { B, db, seed } from './test-db'

const src = (title: string, lines: string[], also = '', kind: Source['kind'] = 'handbook'): Source => ({ key: title, kind, title, lines, also, href: '/x' })
const latte = src('Iced latte', ['200 ml milk', 'Ice to the line', 'Contains dairy, not for anyone with an allergy'], 'Coffee', 'recipe'), close = src('Lock-up', ['Mop the floor', 'Empty the till', 'Lock the back door'], 'close closing finish end night lock', 'list'), phones = src('Phones', ['Phones stay in your locker'])
const ALL = [latte, close, phones]
describe('M217 finding the page, with no model', () => {
  it('knows a how-to from a question about themselves', () => {
    for (const q of ['How do we make the iced latte?', 'what do I do at close', 'whats in a mocha', 'how long do I steep the tea', 'how much milk do we put in a latte']) expect(isHowTo(q), q).toBe(true)
    for (const q of ['What am I paid on Sunday?', 'When do I work next?', 'how much is a latte', 'who am I on with']) expect(isHowTo(q), q).toBe(false)
  })
  it('the iced latte and the closing list are plain', () => { expect(certain(rank('How do we make the iced latte?', ALL), 'How do we make the iced latte?')).toBe(latte); expect(certain(rank('what do I do at close', ALL), 'what do I do at close')).toBe(close) })
  it('close and Closing are one word', () => { const c = src('Closing the shop', ['Mop']); expect(certain(rank('How do we close the shop?', [c, phones]), 'How do we close the shop?')).toBe(c) })
  it('two that fit, or none, are not guessed at', () => {
    const q = 'how do I make a latte'; expect(certain(rank(q, [latte, src('Hot latte', ['x'])]), q)).toBeNull(); expect(rank('how do I fix the dishwasher', ALL)).toEqual([])
  })
  it('the shop’s own words, its page, and never a line about allergens', () => {
    const a = quote(latte, hasAllergenContent); expect(a.steps).toEqual(['200 ml milk', 'Ice to the line']); expect(a.text).toMatch(/left out/); expect(a.from).toEqual({ title: 'Iced latte', kind: 'Recipe' })
  })
  it('the model may only point at what is there', () => {
    expect(pointed('{"page":2,"lines":[2,9,"1",2],"answer":"Burn it"}', ALL)).toEqual({ page: close, lines: ['Empty the till'] })
    for (const r of ['{"page":9,"lines":[1]}', '{"page":null,"lines":[]}', 'Mop first', '{"page":"2"}']) expect(pointed(r, ALL)).toBeNull()
  })
})
const me: PortalIdentity = { staff_member_id: 's1', business_id: B, first_name: 'Sam', last_name: 'Lee', preferred_name: null, position: 'Barista', employment_type: 'casual', color: '#000', pay_type: 'hourly', portal_enabled: true } as unknown as PortalIdentity
const NOW = new Date('2026-12-23T03:00:00Z')
describe('M217 through Ask', () => {
  beforeEach(() => {
    seed(); Object.assign(h, { calls: [], raw: '{"page":null,"lines":[]}', limited: false })
    Object.assign(db.t, { training_enrolments: [], training_lessons: [], recipe_training_assets: [], recipe_ingredients: [{ id: 'i1', business_id: B, recipe_id: 'r1', ingredient_name: 'Milk', quantity: 200, unit: 'ml', notes: null }], staff_recipe_training: [], recipes: [{ id: 'r1', business_id: B, name: 'Iced latte', category: 'Coffee', serves: 1, prep_time_minutes: 2, notes: 'Pour over ice.\nServe with a straw.', is_active: true, deleted_at: null }], agent_settings: [{ business_id: B, agent_type: 'team_papers', config: { recipes_on: true } }, { business_id: B, agent_type: 'team_handbook', config: { pages: [{ id: 'p1', title: 'Broken glass', body: 'Sweep it.\nWrap it in newspaper.\nTell the manager.', v: 1, on: true, must_read: false, updated_at: 'T' }] } }], staff_messages: [] })
  })
  it('a recipe asked by name costs nothing and is word for word', async () => {
    const a = await askMe(me, 'How do we make the iced latte?', NOW); expect(a.steps).toEqual(['200 ml Milk', 'Pour over ice.', 'Serve with a straw.']); expect(a.from?.title).toBe('Iced latte'); expect(h.calls).toEqual([])
  })
  it('asked another way, the model points and the page speaks', async () => {
    h.raw = '{"page":1,"lines":[2],"words":"Use your hands"}'; const a = await askMe(me, 'what do I do when a glass smashes', NOW)
    expect(a.steps).toEqual(['Wrap it in newspaper.']); expect(h.calls[0]).toMatchObject({ businessId: B, model: 'haiku', requestSummary: 'staff_how_to' })
  })
  it('not written: said so, and one tap asks', async () => {
    const q = 'how do I fix the dishwasher', a = await askMe(me, q, NOW); expect(a).toMatchObject({ text: NOT_WRITTEN, ask: true, steps: [] })
    expect(await askManager(me, q, NOW)).toBeNull(); await askManager(me, q, NOW); const w = await waitingQuestions(B); expect(w).toMatchObject([{ q, name: 'Sam' }])
    await questionDone(B, w[0].id, NOW); expect(await waitingQuestions(B)).toEqual([])
  })
  it('recipes the owner has not opened are not read out', async () => {
    db.t.agent_settings = []; const a = await askMe(me, 'How do we make the iced latte?', NOW); expect(a.steps).toEqual([]); expect(a.text).toMatch(/not opened its recipes/)
  })
  it('allergens, prices and stock never reach a page or a model', async () => {
    for (const q of ['How do I make the iced latte gluten free?', 'How much is the iced latte?', 'How many iced lattes are left?']) { const a = await askMe(me, q, NOW); expect(a.steps, q).toBeUndefined(); expect(a.text, q).toMatch(/never/) }
    expect(h.calls).toEqual([])
  })
})
