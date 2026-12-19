import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-SAFETY-1 PHASE 7 — kiosk recipe cards: no model answer to a dietary request, and no
// model-made dietary claim shown to a customer.

const state: { calls: number; modelText: string } = { calls: 0, modelText: '' }
function chain(result: unknown): unknown {
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'limit', 'insert']) q[m] = () => q
  q.maybeSingle = () => Promise.resolve({ data: { recipe_suggestions: true, enabled: true }, error: null })
  q.then = (res: (v: unknown) => unknown) => Promise.resolve(result).then(res)
  return q
}
vi.mock('@/lib/kiosk/cookie', () => ({ hasValidKioskSession: () => true }))
vi.mock('@/lib/aria/ai-telemetry', () => ({ trackAICall: async (_m: unknown, fn: () => Promise<unknown>) => fn() }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: () => chain({ data: [{ id: 'p1', name: 'Rice', price: 3, stock_quantity: 5, track_stock: true }, { id: 'p2', name: 'Soy Sauce', price: 4, stock_quantity: 5, track_stock: true }], error: null }) },
}))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class { messages = { create: async () => { state.calls++; return { content: [{ type: 'text', text: state.modelText }] } } } },
}))

async function ask(query: string) {
  const { POST } = await import('./route')
  const res = await POST(new Request('http://x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ business_id: 'biz-1', query }) }))
  return res.json() as Promise<{ recipe: null | { recipe_name: string }; reason?: string }>
}

beforeEach(() => { state.calls = 0; state.modelText = '' })

describe('POST /api/public/instore/recipe — RULE 6', () => {
  it('a dietary request makes no model call and returns no recipe', async () => {
    const out = await ask('any gluten free dinner ideas?')
    expect(state.calls).toBe(0)
    expect(out).toEqual({ recipe: null, reason: 'dietary_question_ask_staff' })
  })
  it('a generated recipe claiming "vegan" is withheld', async () => {
    state.modelText = JSON.stringify({ recipe_name: 'Vegan Fried Rice', ingredients: ['rice', 'soy sauce'], matched_ingredient_names: ['Rice'] })
    const out = await ask('what can I cook with rice?')
    expect(out.recipe).toBeNull()
  })
  it('an ordinary recipe that only names ingredients is still shown', async () => {
    state.modelText = JSON.stringify({ recipe_name: 'Egg Fried Rice', ingredients: ['rice', 'soy sauce', 'egg'], matched_ingredient_names: ['Rice', 'Soy Sauce'] })
    const out = await ask('what can I cook with rice?')
    expect(out.recipe?.recipe_name).toBe('Egg Fried Rice')
  })
})
