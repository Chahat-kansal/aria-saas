/** M204 / M180d — reads the till for the rules in till-draft.ts and stores what they pick as the owner's draft. It never approves, schedules or publishes. Server only. */
import { createHash } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, businessToday, toAESTStart, wallClockReader } from '@/lib/date-au'
import { computeSlowDay } from '@/lib/aria/slow-day'
import { is18Plus, type LicenceItem } from '@/lib/licence/alcohol'
import { LICENCE_COLUMNS } from '@/lib/licence/online'
import { getTierConfig, tierForBalance } from '@/lib/loyalty/tiers'
import { agentSwitch } from '@/lib/agents/switch'
import { PUBLIC_ORIGIN } from '@/lib/public/site-url'
import { pickDraft, subjectOf, TAG, tagFor, type DraftItem, type TillDraft } from './till-draft'

export const SWITCH = 'social_drafts'
const SPAN = 30, WAITING = 3, NOT_AGAIN_DAYS = 21
const idFor = (businessId: string, day: string) => { const h = createHash('sha256').update(`${TAG}|${businessId}|${day}`).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}` }
const ok = <T,>(what: string, r: { data: unknown; error: { message: string } | null }): T => { if (r.error) throw new Error(`${what} read failed: ${r.error.message}`); return r.data as T }

export type Made = { made: TillDraft } | { made: null; why: 'off' | 'not_connected' | 'today_done' | 'waiting' | 'nothing' }
export async function makeTillDraft(businessId: string, now = new Date()): Promise<Made> {
  if (!(await agentSwitch(businessId, SWITCH)).on) return { made: null, why: 'off' }
  const conns = ok<Array<{ platform: string }>>('social_connections', await supabaseAdmin.from('social_connections').select('platform').eq('business_id', businessId).eq('is_active', true).in('platform', ['facebook', 'instagram']))
  if (!conns.length) return { made: null, why: 'not_connected' }
  const tz = await resolveBusinessTimezone(businessId), today = businessToday(tz, now), yesterday = addDaysYmd(today, -1), since = toAESTStart(addDaysYmd(today, -SPAN), tz)
  const past = ok<Array<{ industry_context: string | null; status: string | null; created_at: string }>>('social_posts', await supabaseAdmin.from('social_posts').select('industry_context, status, created_at').eq('business_id', businessId).like('industry_context', TAG + '|%').gte('created_at', toAESTStart(addDaysYmd(today, -NOT_AGAIN_DAYS), tz)).limit(200))
  if (past.some(p => p.industry_context?.endsWith('|' + today))) return { made: null, why: 'today_done' }
  // Unread ones pile up otherwise. It starts again once the owner has used or skipped some.
  if (past.filter(p => p.status === 'draft').length >= WAITING) return { made: null, why: 'waiting' }

  const [biz, sales, products, tier, slow] = await Promise.all([
    supabaseAdmin.from('businesses').select('name, slug').eq('id', businessId).maybeSingle().then(r => ok<{ name: string | null; slug: string | null } | null>('businesses', r)),
    allRows(supabaseAdmin.from('pos_sale_items').select('id, product_id, quantity, returned_quantity, pos_sales!inner(created_at, status, business_id)').eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', since).order('id')).then(r => ok<Array<{ product_id: string | null; quantity: number | null; returned_quantity: number | null; pos_sales: { created_at: string; status: string } | null }>>('pos_sale_items', r as never) ?? []),
    allRows(supabaseAdmin.from('pos_products').select('id, name, image_url, track_stock, track_inventory, stock_quantity, quality_hold, requires_script, is_schedule_drug, show_online, category, ' + LICENCE_COLUMNS).eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).order('id')).then(r => ok<Array<LicenceItem & { id: string; name: string; image_url: string | null; track_stock: boolean | null; track_inventory: boolean | null; stock_quantity: number | null; quality_hold: boolean | null; requires_script: boolean | null; is_schedule_drug: boolean | null; show_online: boolean | null }>>('pos_products', r as never) ?? []),
    newTier(businessId, toAESTStart(yesterday, tz)),
    computeSlowDay(businessId, tz),
  ])
  if (!biz?.slug) return { made: null, why: 'nothing' }
  const clock = wallClockReader(tz), sold = new Map<string, Record<string, number>>(), traded = new Set<string>()
  for (const l of sales) {
    if (l.pos_sales?.status !== 'completed') continue
    const d = clock(l.pos_sales.created_at).toISOString().slice(0, 10), q = Math.max(0, (Number(l.quantity) || 0) - (Number(l.returned_quantity) || 0))
    traded.add(d); if (!l.product_id || d >= today) continue
    const m = sold.get(l.product_id) ?? {}; m[d] = (m[d] ?? 0) + q; sold.set(l.product_id, m)
  }
  // Held back, kept off the shop's pages, or sold only with a script: not something to post about.
  const items: DraftItem[] = products.filter(p => !p.quality_hold && !p.requires_script && !p.is_schedule_drug && p.show_online !== false)
    .map(p => ({ id: p.id, name: p.name, image_url: p.image_url, sold: sold.get(p.id) ?? {}, stock: (p.track_stock || p.track_inventory) && p.stock_quantity != null ? Number(p.stock_quantity) : null, r18: is18Plus(p) }))
  const tomorrow = new Date(addDaysYmd(today, 1) + 'T12:00:00Z').getUTCDay()
  const draft = pickDraft({
    shop: biz.name || 'our shop', url: `${PUBLIC_ORIGIN}/${biz.slug}`, today, yesterday, sameDays: [7, 14, 21, 28].map(n => addDaysYmd(yesterday, -n)).filter(d => traded.has(d)), items, span: SPAN, tier,
    quiet: slow && slow.slowest.dow === tomorrow ? { name: slow.slowest.name, avg: slow.slowest.avgRev, overall: slow.overallDailyAvg } : null, lately: new Set(past.map(p => subjectOf(p.industry_context)).filter((s): s is string => !!s)),
  })
  if (!draft) return { made: null, why: 'nothing' }
  // Instagram takes no post without a picture.
  const has = (p: string) => conns.some(c => c.platform === p), platform = has('instagram') && (draft.image_url || !has('facebook')) ? 'instagram' : 'facebook'
  const { error } = await supabaseAdmin.from('social_posts').insert({ id: idFor(businessId, today), business_id: businessId, platform, caption: draft.caption, hashtags: [], image_url: draft.image_url, post_type: 'image', status: 'draft', approval_status: 'pending', aria_reasoning: draft.why, industry_context: tagFor(draft, today) })
  // Two runs at once: the row's id is the shop and the day, so the second is refused.
  if (error?.code === '23505') return { made: null, why: 'today_done' }
  if (error) throw new Error('social_posts insert failed: ' + error.message)
  return { made: draft }
}
/** The highest level anyone passed since `from`: their points now, less what moved since then, were under it. */
async function newTier(businessId: string, from: string): Promise<'silver' | 'gold' | 'platinum' | null> {
  const moved = ok<Array<{ customer_id: string | null; points_delta: number | null }>>('pos_loyalty_transactions', await allRows(supabaseAdmin.from('pos_loyalty_transactions').select('id, customer_id, points_delta').eq('business_id', businessId).gte('created_at', from).order('id')) as never) ?? []
  const by = new Map<string, number>(); for (const m of moved) if (m.customer_id) by.set(m.customer_id, (by.get(m.customer_id) ?? 0) + (Number(m.points_delta) || 0))
  const ids = [...by].filter(([, n]) => n > 0).map(([id]) => id)
  if (!ids.length) return null
  const [t, people] = [await getTierConfig(businessId), ok<Array<{ id: string; points_balance: number | null }>>('pos_customers', await allRowsFor(ids, some => supabaseAdmin.from('pos_customers').select('id, points_balance').eq('business_id', businessId).in('id', some).order('id')) as never)]
  const rank = { silver: 1, gold: 2, platinum: 3 } as const; let best: keyof typeof rank | null = null
  for (const p of people) { const is = Number(p.points_balance) || 0, now = tierForBalance(is, t), was = tierForBalance(is - by.get(p.id)!, t); if (now && rank[now] > (was ? rank[was] : 0) && (!best || rank[now] > rank[best])) best = now }
  return best
}
/** Every shop with Facebook or Instagram connected, one after another. One shop's failure is logged and does not stop the next. */
export async function runTillDrafts(now = new Date()): Promise<{ shops: number; made: number; failed: number }> {
  const rows = ok<Array<{ business_id: string | null }>>('social_connections', await allRows(supabaseAdmin.from('social_connections').select('id, business_id').eq('is_active', true).in('platform', ['facebook', 'instagram']).order('id')) as never) ?? []
  const shops = [...new Set(rows.map(r => r.business_id).filter((b): b is string => !!b))]; let made = 0, failed = 0
  for (const b of shops) try { if ((await makeTillDraft(b, now)).made) made++ } catch (e) { failed++; console.error('[till-drafts]', b, (e as Error).message) }
  return { shops: shops.length, made, failed }
}
