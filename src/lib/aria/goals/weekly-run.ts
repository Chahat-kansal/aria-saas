/** V14 + MB15 — reads, judges and keeps the weekly check, and puts at most one change a week in front of the owner. Server only. Nothing is changed for them. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { addDaysYmd, businessToday, toAESTEnd, toAESTStart } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { getRevenueByDay, getRevenueForRange } from '@/lib/aria/revenue-snapshot'
import { createDecision } from '@/lib/decisions/createDecision'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { readFoodCost, type FoodCost } from './food-cost'
import { checkLine, ideaFor, judge, mondayOn, weeksFor, type Check, type WeekGoal } from './weekly'

const DOC = 'goal_checks' as const
export const KIND = 'goal_change'
const KEEP = 26
/** A goal the table has no name for yet is kept as the owner's own measure, and marked here with what it really is. */
export interface GoalNote { measure?: 'food_cost_pct' | null; checks: Check[] }
export interface GoalNotes { goals: Record<string, GoalNote> }
const normalise = (raw: unknown): GoalNotes => {
  const g = (raw as GoalNotes | null)?.goals
  return { goals: g && typeof g === 'object' ? Object.fromEntries(Object.entries(g).map(([id, n]) => [id, { measure: n?.measure ?? null, checks: Array.isArray(n?.checks) ? n.checks.slice(0, KEEP) : [] }])) : {} }
}
export const readGoalNotes = async (businessId: string): Promise<GoalNotes> => normalise((await loadDoc(businessId, DOC)).config)

/** What the form sends → what the table takes. Food cost is kept as "custom, percent" with a note beside it. */
export function splitFood(body: unknown): { body: unknown; food: boolean | null } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  if (!('target_metric' in b)) return { body, food: null }
  return b.target_metric === 'food_cost_pct' ? { body: { ...b, target_metric: 'custom', target_unit: 'pct' }, food: true } : { body, food: false }
}
export async function markFood(businessId: string, goalId: string, food: boolean): Promise<void> {
  await mutateDoc<GoalNotes>(businessId, DOC, normalise, d => {
    const was = d.goals[goalId]
    if ((was?.measure === 'food_cost_pct') === food) return { doc: d }
    return { doc: { goals: { ...d.goals, [goalId]: { measure: food ? 'food_cost_pct' : null, checks: [] } } } } // a new measure starts a new record
  })
}
/** What the table holds → what the owner picked. */
export const withFood = <T extends { id: string; target_metric: string | null }>(g: T, notes: GoalNotes): T => (notes.goals[g.id]?.measure === 'food_cost_pct' && g.target_metric === 'custom' ? { ...g, target_metric: 'food_cost_pct' } : g)

type Row = Record<string, unknown>
const num = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v))

async function newCustomers(businessId: string, from: string, to: string, tz: string): Promise<number> {
  const { count, error } = await supabaseAdmin.from('pos_customers').select('id', { count: 'exact', head: true }).eq('business_id', businessId).is('deleted_at', null).is('merged_into', null).gte('created_at', toAESTStart(from, tz)).lte('created_at', toAESTEnd(to, tz))
  if (error || typeof count !== 'number') throw new Error('customers not counted: ' + (error?.message ?? 'no count'))
  return count
}

async function topItem(businessId: string, from: string, to: string, tz: string) {
  const { data, error } = await allRows<{ product_id: string | null; product_name: string | null; quantity: number | null }>(supabaseAdmin.from('pos_sale_items').select('id, product_id, product_name, quantity, pos_sales!inner(created_at, status, business_id)')
    .eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', toAESTStart(from, tz)).lte('pos_sales.created_at', toAESTEnd(to, tz)).order('id') as never)
  if (error) throw new Error('sale lines not read: ' + error.message)
  const by = new Map<string, { id: string; name: string; sold: number }>()
  for (const l of data ?? []) if (l.product_id) { const x = by.get(l.product_id) ?? { id: l.product_id, name: l.product_name ?? 'your top item', sold: 0 }; x.sold += Number(l.quantity) || 0; by.set(l.product_id, x) }
  return [...by.values()].sort((a, b) => b.sold - a.sold)[0] ?? null
}

/** Every active goal of one shop that has not been checked since Monday. Returns what it did. */
export async function checkGoals(businessId: string, now = new Date()): Promise<{ checked: number; raised: string | null }> {
  const tz = await resolveBusinessTimezone(businessId), today = businessToday(tz, now), monday = mondayOn(today)
  const [notes, { data, error }] = await Promise.all([readGoalNotes(businessId), supabaseAdmin.from('aria_goals').select('id, title, target_metric, target_value, baseline_value, period_start, period_end, created_at').eq('business_id', businessId).eq('status', 'active').not('target_metric', 'is', null).order('created_at').limit(20)])
  if (error) throw new Error('goals not read: ' + error.message)
  const due = ((data ?? []) as Row[]).map(r => withFood(r as never, notes) as Row).map((r): WeekGoal => ({ id: String(r.id), title: String(r.title), metric: String(r.target_metric), target: num(r.target_value), start: (r.period_start as string | null) ?? String(r.created_at).slice(0, 10), end: (r.period_end as string | null) ?? null, typed: num(r.baseline_value) }))
    .filter(g => (notes.goals[g.id]?.checks[0]?.on ?? '') < monday && !(g.end && g.end < addDaysYmd(monday, -7)) && g.start <= today)
  if (!due.length) return { checked: 0, raised: null }

  const done: Array<{ g: WeekGoal; c: Check; food: FoodCost | null }> = []
  for (const g of due) {
    const w = weeksFor(g.start, today), spans: Array<[string, string]> = [[w.from, w.to], ...w.base]
    let food: FoodCost | null = null, week: { value: number | null; why: string | null } = { value: null, why: null }, base: Array<number | null> = []
    if (g.metric === 'revenue' || g.metric === 'avg_ticket') {
      const [a, ...b] = await Promise.all(spans.map(([f, t]) => getRevenueForRange(businessId, f, t, tz))), v = (r: typeof a) => (!r.transaction_count ? null : g.metric === 'revenue' ? Math.round(r.revenue * 100) / 100 : Math.round((r.revenue / r.transaction_count) * 100) / 100)
      week = { value: v(a), why: a.transaction_count ? null : 'there were no sales last week' }; base = b.map(v)
    } else if (g.metric === 'new_customers') {
      const sold = await Promise.all(spans.map(([f, t]) => getRevenueForRange(businessId, f, t, tz))), n = await Promise.all(spans.map(([f, t]) => newCustomers(businessId, f, t, tz)))
      week = { value: n[0], why: null }; base = n.slice(1).map((x, i) => (sold[i + 1].transaction_count ? x : null))
    } else if (g.metric === 'food_cost_pct') {
      const [a, ...b] = await readFoodCost(businessId, spans, tz); food = a
      week = { value: a.pct, why: a.why }; base = b.map(x => x.pct)
    } else {
      const { UNKNOWN } = await import('./progress'); week = { value: null, why: UNKNOWN[g.metric] ?? null }
    }
    done.push({ g, c: judge(g, today, week, base), food })
  }
  await mutateDoc<GoalNotes>(businessId, DOC, normalise, d => ({ doc: { goals: { ...d.goals, ...Object.fromEntries(done.map(({ g, c }) => [g.id, { measure: d.goals[g.id]?.measure ?? null, checks: [c, ...(d.goals[g.id]?.checks ?? []).filter(x => x.from !== c.from)].slice(0, KEEP) }])) } } }))
  return { checked: done.length, raised: await raiseOne(businessId, done, today, tz, now) }
}

/** One change a week for the whole shop, or the week after shows nothing. A no to an idea is kept for a year; a yes for eight weeks. */
async function raiseOne(businessId: string, done: Array<{ g: WeekGoal; c: Check; food: FoodCost | null }>, today: string, tz: string, now: Date): Promise<string | null> {
  const behind = done.filter(d => d.c.behind)
  if (!behind.length) return null
  const { data, error } = await supabaseAdmin.from('aria_autopilot_actions').select('status, action_data, created_at').eq('business_id', businessId).eq('kind', KIND).gte('created_at', new Date(now.getTime() - 365 * 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(200)
  if (error) throw new Error('earlier suggestions not read: ' + error.message)
  const past = (data ?? []) as Array<{ status: string; action_data: { key?: string; goal_id?: string } | null; created_at: string }>, age = (r: { created_at: string }) => (now.getTime() - Date.parse(r.created_at)) / 86_400_000
  if (past.some(r => age(r) < 6.5)) return null
  const refused = new Set(past.filter(r => r.status === 'rejected' || r.status === 'dismissed' || age(r) < 56).map(r => r.action_data?.key ?? ''))
  // The goal that has waited longest for an idea goes first.
  const last = (id: string) => past.find(r => r.action_data?.goal_id === id)?.created_at ?? ''
  for (const { g, c, food } of behind.sort((a, b) => last(a.g.id).localeCompare(last(b.g.id)))) {
    const idea = ideaFor(g, c, {
      food, days: g.metric === 'revenue' ? await getRevenueByDay(businessId, addDaysYmd(mondayOn(today), -28), addDaysYmd(mondayOn(today), -1), tz) : undefined,
      top: g.metric === 'avg_ticket' ? await topItem(businessId, c.from, c.to, tz) : null,
    }, refused)
    if (!idea) continue
    return createDecision({
      business_id: businessId, domain: 'growth', kind: KIND, category: 'revenue', action_type: KIND, agent_type: 'goal_check', priority: 'routine', title: idea.title, actor: 'cron',
      subtitle: `For your goal “${g.title}”. ${idea.why}\n${checkLine(g, c)}`, expires_at: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
      payload: { key: idea.key, goal_id: g.id, week: c.from, ...(idea.product ? { product_id: idea.product.id, product_name: idea.product.name } : {}) },
    })
  }
  return null
}
