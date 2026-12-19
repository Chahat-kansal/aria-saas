import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { settleConfirmedAction } from './settle-confirmed-action'

// M20 phase 2 — the Approve card reads only `res.ok` and a top-level `error`
// (src/components/ask-aria-ax/ProposalCard.tsx). An action that did not run MUST therefore carry a
// top-level `error`, or the card shows "approved" for a change that never happened.
//
// MUTATION CHECK: remove `error:` from the `!result.ok` branch of settleConfirmedAction and
// "a failed action carries a top-level error" goes red.

type Update = { table: string; payload: Record<string, unknown>; eq: [string, unknown][] }

function fakeSupabase(updates: Update[]) {
  return {
    from: (table: string) => ({
      update: (payload: Record<string, unknown>) => {
        const u: Update = { table, payload, eq: [] }
        updates.push(u)
        const chain = {
          eq: (col: string, val: unknown) => { u.eq.push([col, val]); return chain },
          then: (res: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(res),
        }
        return chain
      },
    }),
  } as never
}

const pending = {
  type: 'bulk_price_update', title: 't', description: 'd', preview: [], affected_count: 0,
  payload: { price_change_type: 'increase_pct', price_change_value: 5 },
  estimated_impact: '', reversible: true, risk: 'low', requires_confirmation: true,
} as never

describe('settleConfirmedAction', () => {
  it('an executed action is reported as executed, with no error, and the pending action is cleared', async () => {
    const updates: Update[] = []
    const body = await settleConfirmedAction(fakeSupabase(updates), 'conv-1', pending, { ok: true, affected_count: 3, rollback_available: true })
    expect(body.status).toBe('executed')
    expect('error' in body).toBe(false)
    expect(updates).toHaveLength(1)
    expect(updates[0].payload.pending_action).toBeNull()
    expect(updates[0].eq).toEqual([['id', 'conv-1']])
  })

  it('ASK-QUALITY-2 P6 — given the business id, the clear and the mass re-stage are scoped to it', async () => {
    const updates: Update[] = []
    await settleConfirmedAction(fakeSupabase(updates), 'conv-1', pending, { ok: true, affected_count: 3, rollback_available: true }, 'biz-1')
    await settleConfirmedAction(fakeSupabase(updates), 'conv-1', pending, { ok: false, affected_count: 0, requires_mass_confirm: true, rollback_available: false } as never, 'biz-1')
    expect(updates.map(u => u.eq)).toEqual([[['id', 'conv-1'], ['business_id', 'biz-1']], [['id', 'conv-1'], ['business_id', 'biz-1']]])
  })

  it('a failed action carries a top-level error, so the card cannot show "approved"', async () => {
    const updates: Update[] = []
    const body = await settleConfirmedAction(fakeSupabase(updates), 'conv-1', pending,
      { ok: false, affected_count: 0, error: 'No product was named, so nothing was changed.', rollback_available: false })
    expect(body.status).toBe('failed')
    expect(body.error).toBe('No product was named, so nothing was changed.')
    expect(body.execution_result.ok).toBe(false)
    expect(updates[0].payload.pending_action).toBeNull()
  })

  it('a failure with no message still carries an error', async () => {
    const body = await settleConfirmedAction(fakeSupabase([]), 'conv-1', pending, { ok: false, affected_count: 0, rollback_available: false })
    expect(typeof body.error).toBe('string')
    expect(body.error).toContain('nothing has changed')
  })

  it('a refusal pending confirmation KEEPS the action staged, with confirm_mass set', async () => {
    const updates: Update[] = []
    const body = await settleConfirmedAction(fakeSupabase(updates), 'conv-1', pending, {
      ok: false, affected_count: 0, requires_mass_confirm: true, affected_preview: 12, rollback_available: false,
      error: 'No category, brand or product was named, so this would change ALL 12 products — reply "confirm" to proceed.',
    })
    expect(body.needs_confirm).toBe(true)
    expect(body.error).toContain('ALL 12 products')
    const staged = updates[0].payload.pending_action as { payload: Record<string, unknown>; type: string }
    expect(staged).not.toBeNull()
    expect(staged.type).toBe('bulk_price_update')
    expect(staged.payload.confirm_mass).toBe(true)
    expect(staged.payload.price_change_value).toBe(5)
    expect(Date.parse(String(updates[0].payload.pending_action_expires_at))).toBeGreaterThan(Date.now())
  })

  it('the route uses it, and the card still reads the field it sets', () => {
    const root = path.resolve(__dirname, '../../../..')
    const route = fs.readFileSync(path.join(root, 'src/app/api/aria/ask/action/route.ts'), 'utf8')
    // ASK-QUALITY-2 P6 — the route now passes the business id so the clear is scoped in the query.
    expect(route).toContain('settleConfirmedAction(supabase, conversationId, parsedPending, result, bid)')
    const card = fs.readFileSync(path.join(root, 'src/components/ask-aria-ax/ProposalCard.tsx'), 'utf8')
    expect(card).toContain('data.error')
  })
})
