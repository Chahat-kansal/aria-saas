/** CX-APP-2 — reading and claiming the visit card. Nothing here runs during a sale: it is worked out from sales already made. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRowsFor, allRows } from '@/lib/pos/read-all'
import { businessToday } from '@/lib/date-au'
import { awardPointsViaLedger } from '@/lib/loyalty/award-ledger'
import type { RewardRuleRow } from '@/lib/loyalty/point-rewards'
import { loadApp } from './app-settings'
import { cardNow, cardRewards, fillingSale, rewardFor, visitsOf, type VisitSale } from './visit-card'

export const SCRATCH_RULE = 'scratch'
export interface CardSlot { name: string; image_url: string | null }
export interface CardView { every: number; number: number; waiting: number; slots: CardSlot[]; reward_image: string | null }

/** The row the claims hang on. It gives no points by itself: reward-rules.ts only acts on the types it knows. */
export async function ensureScratchRule(businessId: string, every: number, on: boolean): Promise<string> {
  const { data, error } = await supabaseAdmin.from('loyalty_reward_rules').select('id').eq('business_id', businessId).eq('rule_type', SCRATCH_RULE).order('created_at').limit(1).maybeSingle()
  if (error) throw new Error(error.message)
  const fields = { is_active: on, threshold_value: every, points_value: 0 }
  if (data) {
    const { error: e } = await supabaseAdmin.from('loyalty_reward_rules').update(fields).eq('id', data.id).eq('business_id', businessId)
    if (e) throw new Error(e.message)
    return data.id as string
  }
  const { data: made, error: e } = await supabaseAdmin.from('loyalty_reward_rules').insert({ business_id: businessId, rule_type: SCRATCH_RULE, config: { name: 'Visit card' }, ...fields }).select('id').single()
  if (e) throw new Error(e.message)
  return made.id as string
}

async function state(businessId: string, customerId: string) {
  const app = await loadApp(businessId)
  if (!app.card.on || !app.card.since) return null
  const [rules, sales, biz, cfg] = await Promise.all([
    supabaseAdmin.from('loyalty_reward_rules').select('id, rule_type, threshold_value, config').eq('business_id', businessId).eq('is_active', true),
    allRows(supabaseAdmin.from('pos_sales').select('id, created_at').eq('business_id', businessId).eq('customer_id', customerId).eq('status', 'completed').gt('total_amount', 0).gte('created_at', app.card.since).order('created_at').order('id')),
    supabaseAdmin.from('businesses').select('timezone').eq('id', businessId).maybeSingle(),
    supabaseAdmin.from('pos_loyalty_config').select('program_enabled').eq('business_id', businessId).maybeSingle(),
  ])
  const failed = rules.error ?? sales.error ?? biz.error ?? cfg.error
  if (failed) throw new Error(failed.message)
  if (cfg.data?.program_enabled === false) return null
  const all = (rules.data ?? []) as RewardRuleRow[], rule = all.find(r => r.rule_type === SCRATCH_RULE), rewards = cardRewards(app.card.rewards, all)
  if (!rule || !rewards.length) return null
  const { count, error } = await supabaseAdmin.from('loyalty_rule_awards').select('id', { count: 'exact', head: true }).eq('rule_id', rule.id).eq('customer_id', customerId).gte('awarded_at', app.card.since)
  if (error) throw new Error(error.message)
  const tz = biz.data?.timezone as string | null
  const visits: VisitSale[] = visitsOf((sales.data ?? []).map(s => ({ id: s.id as string, day: businessToday(tz, new Date(s.created_at as string)) })))
  return { every: app.card.every, ruleId: rule.id, rewards, rules: all, visits, claimed: count ?? 0 }
}

/** null = this shop has no card, or it could not be read (said in the log); the page then shows none. */
export async function loadCard(businessId: string, customerId: string): Promise<CardView | null> {
  try {
    const s = await state(businessId, customerId)
    if (!s) return null
    const now = cardNow(s.visits, s.every, s.claimed), ids = now.on.map(v => v.id)
    const slots = new Map<string, CardSlot>()
    if (ids.length) {
      const { data, error } = await allRowsFor(ids, some => supabaseAdmin.from('pos_sale_items').select('id, sale_id, product_name, line_total, pos_products(image_url)').in('sale_id', some).order('id'))
      if (error) throw new Error(error.message)
      for (const i of [...(data ?? [])].sort((a, b) => (Number(b.line_total) || 0) - (Number(a.line_total) || 0))) {
        const p = i.pos_products as unknown as { image_url: string | null } | { image_url: string | null }[] | null
        if (!slots.has(i.sale_id as string)) slots.set(i.sale_id as string, { name: (i.product_name as string) || 'Your visit', image_url: (Array.isArray(p) ? p[0]?.image_url : p?.image_url) ?? null })
      }
    }
    return { every: s.every, number: now.number, waiting: now.waiting, slots: now.on.map(v => slots.get(v.id) ?? { name: 'Your visit', image_url: null }), reward_image: null }
  } catch (e) { console.error('[visit-card] could not be read:', (e as Error).message); return null }
}

export type Claim = { ok: true; label: string; points: number; image_url: string | null } | { ok: false; error: string; status: number }
/** Shows the reward and adds its price in points, once: the unique (rule, sale) row is written before any point is. */
export async function claimCard(businessId: string, customerId: string): Promise<Claim> {
  const s = await state(businessId, customerId)
  if (!s) return { ok: false, error: 'This shop has no card running just now.', status: 404 }
  const now = cardNow(s.visits, s.every, s.claimed), sale = fillingSale(s.visits, s.every, now.number), reward = rewardFor(s.rewards, now.number)
  if (!now.waiting || !sale || !reward) return { ok: false, error: 'This card is not full yet.', status: 409 }
  const { error } = await supabaseAdmin.from('loyalty_rule_awards').insert({ rule_id: s.ruleId, business_id: businessId, customer_id: customerId, sale_id: sale, points_awarded: reward.cost })
  if (error?.code === '23505') return { ok: false, error: 'This card was already opened. Pull down to refresh.', status: 409 }
  if (error) { console.error('[visit-card] claim not saved:', error.message); return { ok: false, error: 'That did not go through. Please try again.', status: 500 } }
  await awardPointsViaLedger(customerId, businessId, reward.cost)
  const cfg = s.rules.find(r => r.id === reward.id)?.config
  return { ok: true, label: reward.label, points: reward.cost, image_url: typeof cfg?.image_url === 'string' ? cfg.image_url : null }
}
