import { createHash, randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { whyHeld } from './hold'
import { pointReward, type RewardRuleRow } from '@/lib/loyalty/point-rewards'

/**
 * TILL-FIX-1 P2 — take points (or stamps) for a reward, once per sale.
 *
 * ONCE: the ledger row's primary key is derived from the sale, so a second request for the same sale
 * cannot insert it. The row is written before the balance moves: if the server dies in between, the
 * customer keeps the points — never the other way round.
 * NEVER SHORT: the balance is changed only if it still holds the value that was just checked.
 */
export type TakeResult =
  | { ok: true; already: boolean; points: number; stamps: number; pointsTaken: number }
  | { ok: false; status: number; error: string }

export function redeemRowId(saleId: string): string {
  const h = createHash('sha256').update('loyalty-redeem:' + saleId).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`
}

export async function takeReward(p: {
  businessId: string; customerId: string; saleId: string | null; ruleId: string | null
  points: number; stamps: number; label: string | null
}): Promise<TakeResult> {
  let points = Math.max(0, Math.round(p.points)), stamps = Math.max(0, Math.round(p.stamps)), label = p.label

  if (p.ruleId) {
    // The price is the rule's, read here. What the till sent is not used.
    const { data: rule, error } = await supabaseAdmin.from('loyalty_reward_rules')
      .select('id, rule_type, threshold_value, config').eq('id', p.ruleId).eq('business_id', p.businessId).eq('is_active', true).maybeSingle()
    if (error) return { ok: false, status: 500, error: error.message }
    const reward = rule ? pointReward(rule as RewardRuleRow) : null
    if (!reward) return { ok: false, status: 400, error: 'That reward is not available.' }
    points = reward.cost; stamps = 0; label = reward.label
  }
  if (points === 0 && stamps === 0) return { ok: false, status: 400, error: 'This reward has no price in points or stamps.' }

  // On hold for the owner to look at (hold.ts). A sale already made has given the reward, so its points are still taken.
  if (!p.saleId) { const held = await whyHeld(p.businessId, p.customerId); if (held) return { ok: false, ...held } }

  const readCustomer = () => supabaseAdmin.from('pos_customers').select('points_balance, stamps_count').eq('id', p.customerId).eq('business_id', p.businessId).maybeSingle()
  const first = await readCustomer()
  if (first.error) return { ok: false, status: 500, error: first.error.message }
  if (!first.data) return { ok: false, status: 404, error: 'Customer not found' }

  const id = p.saleId ? redeemRowId(p.saleId) : randomUUID()
  if (p.saleId) {
    // Rows written before this change have a random id: look by sale as well.
    const { data: done, error } = await supabaseAdmin.from('pos_loyalty_transactions')
      .select('id').eq('business_id', p.businessId).eq('sale_id', p.saleId).eq('type', 'redeem').limit(1)
    if (error) return { ok: false, status: 500, error: error.message }
    if (done?.length) return { ok: true, already: true, points: Number(first.data.points_balance ?? 0), stamps: Number(first.data.stamps_count ?? 0), pointsTaken: 0 }
  }
  const short = (c: { points_balance: unknown; stamps_count: unknown }) =>
    Number(c.points_balance ?? 0) < points ? `Customer only has ${Number(c.points_balance ?? 0)} points; this needs ${points}.`
      : Number(c.stamps_count ?? 0) < stamps ? 'Not enough stamps for reward' : null
  const no = short(first.data)
  if (no) return { ok: false, status: 400, error: no }

  const { error: rowErr } = await supabaseAdmin.from('pos_loyalty_transactions').insert({
    id, business_id: p.businessId, customer_id: p.customerId, sale_id: p.saleId, type: 'redeem',
    points_delta: -points, stamps_delta: -stamps, reward_redeemed: label, created_at: new Date().toISOString(),
  })
  if (rowErr) {
    if (rowErr.code === '23505') return { ok: true, already: true, points: Number(first.data.points_balance ?? 0), stamps: Number(first.data.stamps_count ?? 0), pointsTaken: 0 }
    return { ok: false, status: 500, error: rowErr.message }
  }

  let failure = 'The balance kept changing. Try again.'
  for (let i = 0; i < 5; i++) {
    const cur = i === 0 ? first : await readCustomer()
    if (cur.error || !cur.data) { failure = cur.error?.message ?? 'Customer not found'; break }
    const nowShort = short(cur.data)
    if (nowShort) { failure = nowShort; break }
    const newPoints = Number(cur.data.points_balance ?? 0) - points, newStamps = Number(cur.data.stamps_count ?? 0) - stamps
    let q = supabaseAdmin.from('pos_customers')
      .update({ points_balance: newPoints, stamps_count: newStamps, loyalty_points: newPoints, updated_at: new Date().toISOString() })
      .eq('id', p.customerId).eq('business_id', p.businessId)
    q = cur.data.points_balance == null ? q.is('points_balance', null) : q.eq('points_balance', cur.data.points_balance)
    q = cur.data.stamps_count == null ? q.is('stamps_count', null) : q.eq('stamps_count', cur.data.stamps_count)
    const { data: moved, error } = await q.select('id')
    if (error) { failure = error.message; break }
    if (moved?.length) return { ok: true, already: false, points: newPoints, stamps: newStamps, pointsTaken: points }
  }
  // Nothing was taken, so nothing may say it was: remove the row this call wrote a moment ago.
  const { error: undoErr } = await supabaseAdmin.from('pos_loyalty_transactions').delete().eq('id', id).eq('business_id', p.businessId)
  if (undoErr) console.error('[take-reward] ledger row left without a balance change:', id, undoErr.message)
  return { ok: false, status: 400, error: failure }
}
