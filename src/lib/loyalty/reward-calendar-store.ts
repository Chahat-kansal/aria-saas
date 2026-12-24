/** STEAL-1 P2 — the reads behind reward-calendar.ts, the proposal, and the approved run. */
import { allRowsFor } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveCostBatch, COST_SOURCE_LABEL } from '@/lib/inventory/resolve-cost'
import { createDecision } from '@/lib/decisions/createDecision'
import { formatAuDate } from '@/lib/date-au'
import { findQuietWindows, proposeRewards, typicalMargin, WINDOW_DAYS, type RewardCandidate, type RewardProposal } from './reward-calendar'

export const REWARD_WINDOW_KIND = 'reward_window'
const PAGE = 1000
const MARGIN_SALES = 600

type SaleRow = { id: string; created_at: string; total_amount: number | string | null; tax_amount: number | string | null }

async function recentSales(businessId: string, sinceIso: string): Promise<SaleRow[]> {
  const out: SaleRow[] = []
  let last: string | null = null
  for (;;) {
    let q = supabaseAdmin.from('pos_sales').select('id, created_at, total_amount, tax_amount')
      .eq('business_id', businessId).eq('status', 'completed').gte('created_at', sinceIso)
    if (last) q = q.gt('id', last)
    const { data, error } = await q.order('id', { ascending: true }).limit(PAGE)
    if (error) throw new Error('sales: ' + error.message)
    const rows = (data ?? []) as SaleRow[]
    out.push(...rows)
    if (rows.length < PAGE) return out
    last = rows[rows.length - 1].id
  }
}

async function lastSaleAt(businessId: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.from('pos_sales').select('created_at').eq('business_id', businessId)
    .eq('status', 'completed').order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (error) throw new Error('last sale: ' + error.message)
  return (data?.created_at as string | null) ?? null
}

async function candidates(businessId: string, costs: Awaited<ReturnType<typeof resolveCostBatch>>): Promise<RewardCandidate[]> {
  const [rules, offers] = await Promise.all([
    supabaseAdmin.from('loyalty_reward_rules').select('id, threshold_value, config').eq('business_id', businessId).eq('rule_type', 'redemption').eq('is_active', true),
    // Only offers that are switched off: one that is already showing all week needs no window.
    supabaseAdmin.from('loyalty_offers').select('id, title, description, image_url, point_cost').eq('business_id', businessId).eq('active', false),
  ])
  if (rules.error) throw new Error('rewards: ' + rules.error.message)
  if (offers.error) throw new Error('offers: ' + offers.error.message)
  const out: RewardCandidate[] = []
  for (const r of (rules.data ?? []) as Array<{ id: string; threshold_value: number | string | null; config: Record<string, unknown> | null }>) {
    const c = r.config ?? {}
    const name = typeof c.name === 'string' ? c.name.trim() : ''
    const points = Number(r.threshold_value ?? 0)
    if (!name || !(points > 0)) continue
    const pid = typeof c.product_id === 'string' ? c.product_id : null
    const cost = pid ? costs.get(pid) : undefined
    out.push({
      source: 'reward', id: r.id, name, points,
      description: typeof c.description === 'string' ? c.description : null,
      image_url: typeof c.image_url === 'string' ? c.image_url : null,
      cost: cost?.cost ?? null,
      cost_from: !pid ? 'it is not linked to an item you sell' : cost?.cost ? 'for the linked item, ' + COST_SOURCE_LABEL[cost.source] : 'the linked item has no recorded cost',
    })
  }
  for (const o of (offers.data ?? []) as Array<{ id: string; title: string; description: string | null; image_url: string | null; point_cost: number | null }>) {
    out.push({ source: 'offer', id: o.id, name: o.title, description: o.description, image_url: o.image_url, points: o.point_cost, cost: null, cost_from: 'this offer is not linked to an item you sell' })
  }
  return out
}

export interface PastRun { id: string; title: string; when: string; sales: number; usual: number }
export interface RewardCalendar {
  proposals: Array<RewardProposal & { decision: { id: string; status: string } | null }>
  /** Why there is nothing to propose; null when there is. */
  nothing: string | null
  past: PastRun[]
}

type DecisionRow = { id: string; status: string; title: string | null; action_data: Record<string, unknown> | null }

async function decisionsFor(businessId: string): Promise<DecisionRow[]> {
  const { data, error } = await supabaseAdmin.from('aria_autopilot_actions').select('id, status, title, action_data')
    .eq('business_id', businessId).eq('kind', REWARD_WINDOW_KIND)
    .gte('created_at', new Date(Date.now() - 90 * 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(50)
  if (error) throw new Error('proposals: ' + error.message)
  return (data ?? []) as DecisionRow[]
}

async function pastRuns(businessId: string, rows: DecisionRow[], now: Date): Promise<PastRun[]> {
  const done = rows.filter(r => r.status === 'executed' && typeof r.action_data?.ends_at === 'string' && new Date(r.action_data.ends_at as string) < now).slice(0, 5)
  return Promise.all(done.map(async r => {
    const a = r.action_data as Record<string, unknown>
    const { count, error } = await supabaseAdmin.from('pos_sales').select('id', { count: 'exact', head: true })
      .eq('business_id', businessId).eq('status', 'completed').gte('created_at', a.starts_at as string).lt('created_at', a.ends_at as string)
    if (error) throw new Error('past run: ' + error.message)
    return { id: r.id, title: String(a.reward_name ?? r.title ?? 'Reward'), when: String(a.when ?? ''), sales: count ?? 0, usual: Number(a.usual_sales ?? 0) }
  }))
}

export async function loadRewardCalendar(businessId: string, now = new Date()): Promise<RewardCalendar> {
  const { data: biz, error } = await supabaseAdmin.from('businesses').select('timezone').eq('id', businessId).maybeSingle()
  if (error) throw new Error('business: ' + error.message)
  const tz = (biz?.timezone as string | null) ?? null
  const [sales, decisions] = await Promise.all([
    recentSales(businessId, new Date(now.getTime() - WINDOW_DAYS * 86_400_000).toISOString()), decisionsFor(businessId),
  ])
  const past = await pastRuns(businessId, decisions, now)
  // An empty window still deserves the real date of the last sale, not a shrug.
  const forWindows = sales.length ? sales : await lastSaleAt(businessId).then(at => (at ? [{ created_at: at }] : []))
  const quiet = findQuietWindows(forWindows, tz, now)
  if (!quiet.ok) return { proposals: [], nothing: quiet.reason, past }
  if (quiet.windows.length === 0) return { proposals: [], nothing: 'No time of the week is clearly quieter than the rest, so there is no gap to fill. Nothing is proposed.', past }

  const { data: outlet, error: outletErr } = await supabaseAdmin.from('pos_outlets').select('id').eq('business_id', businessId)
    .eq('is_active', true).order('is_default', { ascending: false }).order('created_at').limit(1).maybeSingle()
  if (outletErr) throw new Error('outlet: ' + outletErr.message)
  const costs = await resolveCostBatch(supabaseAdmin, businessId, (outlet?.id as string | null) ?? null)
  const rewards = await candidates(businessId, costs)
  if (rewards.length === 0) return { proposals: [], nothing: 'Aria found quiet times, but there is no reward or switched-off offer to run. Add one under Rewards or Offers first.', past }

  const sample = [...sales].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, MARGIN_SALES)
  const items = new Map<string, Array<{ qty: number; cost: number | null }>>()
  for (let i = 0; i < sample.length; i += 50) {
    const { data, error: itemErr } = await allRowsFor(sample.slice(i, i + 50).map(s => s.id), some => supabaseAdmin.from('pos_sale_items').select('sale_id, product_id, quantity')
      .eq('business_id', businessId).in('sale_id', some).order('id'))
    if (itemErr) throw new Error('sale items: ' + itemErr.message)
    if ((data ?? []).length >= PAGE) continue // cut off by the row cap: these sales count as not costed
    for (const r of (data ?? []) as Array<{ sale_id: string; product_id: string | null; quantity: number | string | null }>) {
      const list = items.get(r.sale_id) ?? []
      list.push({ qty: Number(r.quantity ?? 0), cost: (r.product_id ? costs.get(r.product_id)?.cost : null) ?? null })
      items.set(r.sale_id, list)
    }
  }
  const margin = typicalMargin(sample.map(s => ({
    total: Number(s.total_amount ?? 0), tax: s.tax_amount === null ? null : Number(s.tax_amount), items: items.get(s.id) ?? [],
  })))
  const proposals = proposeRewards({ windows: quiet.windows, rewards, margin, tz, now }).map(p => {
    const d = decisions.find(r => r.action_data?.key === p.key && ['pending', 'approved', 'executed'].includes(r.status))
    return { ...p, decision: d ? { id: d.id, status: d.status } : null }
  })
  return { proposals, nothing: null, past }
}

/** Puts one proposal in the owner's Decisions. Worked out again here: the caller only names which one. */
export async function askOwnerAbout(businessId: string, key: string): Promise<{ id: string; existing: boolean } | null> {
  const cal = await loadRewardCalendar(businessId)
  const p = cal.proposals.find(x => x.key === key)
  if (!p) return null
  if (p.decision) return { id: p.decision.id, existing: true }
  const id = await createDecision({
    business_id: businessId, domain: 'growth', kind: REWARD_WINDOW_KIND, action_type: REWARD_WINDOW_KIND, category: 'loyalty',
    title: 'Run "' + p.reward.name + '" on ' + p.when + ', ' + formatAuDate(p.date),
    subtitle: p.cost_text + ' ' + p.worth_it_text,
    aria_reason: p.why + ' If you approve, it shows on your customer offers page for those two hours only, in your own wording. No message is sent.',
    payload: {
      key: p.key, source: p.reward.source, source_id: p.reward.id, reward_name: p.reward.name, points: p.reward.points,
      starts_at: p.starts_at, ends_at: p.ends_at, when: p.when, usual_sales: p.window.usual_sales, extra_sales_per_10: p.extra_sales_per_10, unit_cost: p.reward.cost,
    },
    expires_at: p.starts_at, triggered_by: 'reward_calendar', actor: 'owner',
    notify: false, // the owner just tapped it; the panel links straight to it
  })
  if (!id) throw new Error('the proposal could not be saved')
  return { id, existing: false }
}

/**
 * Carries out an APPROVED reward window: the reward's own name and description go on the customer
 * offers page between the two times, and nowhere else. Returns null for any other kind of decision.
 * The offer row takes the decision's id, so running this twice cannot publish it twice.
 */
export async function runApprovedRewardWindow(businessId: string, decisionId: string, now = new Date()): Promise<{ ok: boolean; message: string } | null> {
  const { data: row, error } = await supabaseAdmin.from('aria_autopilot_actions').select('id, kind, status, action_data')
    .eq('id', decisionId).eq('business_id', businessId).maybeSingle()
  if (error) return { ok: false, message: 'Approved, but Aria could not read the proposal. Nothing was put up.' }
  if (!row || row.kind !== REWARD_WINDOW_KIND || row.status !== 'approved') return null
  const a = (row.action_data ?? {}) as Record<string, unknown>
  const starts_at = String(a.starts_at ?? ''), ends_at = String(a.ends_at ?? ''), sourceId = String(a.source_id ?? '')
  if (!sourceId || !(new Date(ends_at) > now)) return { ok: false, message: 'That time has already passed. Nothing was put up.' }
  const gone = { ok: false, message: 'That reward has changed or been switched off since. Nothing was put up.' }

  if (a.source === 'reward') {
    const { data: rule, error: ruleErr } = await supabaseAdmin.from('loyalty_reward_rules').select('threshold_value, config')
      .eq('id', sourceId).eq('business_id', businessId).eq('rule_type', 'redemption').eq('is_active', true).maybeSingle()
    if (ruleErr) return { ok: false, message: 'Approved, but Aria could not read the reward. Nothing was put up.' }
    const c = (rule?.config ?? {}) as Record<string, unknown>
    if (!rule || c.name !== a.reward_name || Number(rule.threshold_value) !== Number(a.points)) return gone
    const { error: insErr } = await supabaseAdmin.from('loyalty_offers').insert({
      id: decisionId, business_id: businessId, title: String(c.name).slice(0, 120),
      description: typeof c.description === 'string' ? c.description.slice(0, 600) : null,
      image_url: typeof c.image_url === 'string' && c.image_url.startsWith('https://') ? c.image_url : null,
      offer_type: 'points_reward', point_cost: Number(rule.threshold_value), active: true, starts_at, ends_at,
    })
    if (insErr && insErr.code !== '23505') { console.error('[reward-calendar] publish failed:', insErr.message); return { ok: false, message: 'Approved, but the reward could not be put up. Nothing is showing to customers.' } }
  } else if (a.source === 'offer') {
    const { data: upd, error: updErr } = await supabaseAdmin.from('loyalty_offers')
      .update({ active: true, starts_at, ends_at, updated_at: now.toISOString() })
      .eq('id', sourceId).eq('business_id', businessId).eq('active', false).eq('title', String(a.reward_name ?? '')).select('id')
    if (updErr) { console.error('[reward-calendar] publish failed:', updErr.message); return { ok: false, message: 'Approved, but the offer could not be put up. Nothing is showing to customers.' } }
    if (!upd?.length) return gone
  } else return gone

  const { error: doneErr } = await supabaseAdmin.from('aria_autopilot_actions').update({ status: 'executed', executed_at: now.toISOString() })
    .eq('id', decisionId).eq('business_id', businessId).eq('status', 'approved')
  if (doneErr) console.error('[reward-calendar] published, but the decision was not marked done:', doneErr.message)
  return { ok: true, message: 'It will show on your customer offers page at that time.' }
}
