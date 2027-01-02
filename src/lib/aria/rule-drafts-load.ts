/** S3-2 — server only. Reads eight weeks, and keeps which drafts have been answered. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { addDaysYmd, businessToday, toAESTStart } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { getRevenueByDay } from '@/lib/aria/revenue-snapshot'
import { createHouseRule } from '@/lib/aria/house-rules'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { draftRules, WEEKS, type RuleDraft } from './rule-drafts'

const DOC = 'rule_drafts' as const
interface Kept { answered: string[] }
const normalise = (raw: unknown): Kept => ({ answered: Array.isArray((raw as Kept | null)?.answered) ? (raw as Kept).answered.filter(k => typeof k === 'string') : [] })

export async function readRuleDrafts(businessId: string, now = new Date()): Promise<RuleDraft[]> {
  const settled = new Set(normalise((await loadDoc(businessId, DOC)).config).answered)
  const tz = await resolveBusinessTimezone(businessId), today = businessToday(tz, now), from = addDaysYmd(today, -7 * WEEKS)
  const [days, products, lines] = await Promise.all([
    getRevenueByDay(businessId, from, addDaysYmd(today, -1), tz),
    allRows<{ id: string; price: number | null; category: string | null }>(supabaseAdmin.from('pos_products').select('id, price, category').eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).order('id')),
    allRows<{ product_id: string | null; discount_percent: number | null; price_overridden: boolean | null }>(supabaseAdmin.from('pos_sale_items').select('id, product_id, discount_percent, price_overridden, pos_sales!inner(created_at, status, business_id)')
      .eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', toAESTStart(from, tz)).order('id') as never),
  ])
  if (products.error || lines.error) throw new Error('till data not read: ' + (products.error ?? lines.error)!.message)
  const cat = new Map((products.data ?? []).map(p => [p.id, p.category]))
  return draftRules({ days, prices: (products.data ?? []).map(p => Number(p.price) || 0), lines: (lines.data ?? []).map(l => ({ category: l.product_id ? cat.get(l.product_id) ?? null : null, odd: Number(l.discount_percent) > 0 || l.price_overridden === true })) }, settled)
}

/** A yes makes the rule, in the owner's words if they changed them. Either answer is kept, so it is asked once. The draft is found again here, never taken from the page. */
export async function answerRuleDraft(businessId: string, key: string, yes: boolean, words: string | null, now = new Date()): Promise<{ ok: boolean; status: number; error?: string }> {
  const d = (await readRuleDrafts(businessId, now)).find(x => x.key === key)
  if (!d) return { ok: false, status: 409, error: 'This one has changed or was already answered. Nothing was saved.' }
  if (yes) {
    const own = words?.trim(), r = await createHouseRule({ businessId, content: own || d.content, topic: d.topic, sourceType: own && own !== d.content ? 'owner_stated' : 'signal' })
    if (!r.ok) { console.error('[rule-drafts] rule not saved:', r.error); return { ok: false, status: 500, error: 'The rule was not saved. Try again.' } }
  }
  await mutateDoc<Kept>(businessId, DOC, normalise, k => ({ doc: { answered: [...new Set([key, ...k.answered])].slice(0, 200) } }))
  return { ok: true, status: 200 }
}
