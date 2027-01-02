export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { businessToday } from '@/lib/date-au'
import { allRows } from '@/lib/pos/read-all'
import { pointRewards, type RewardRuleRow } from '@/lib/loyalty/point-rewards'
import { optionCents } from '@/lib/pos/option-price'
import { DIETARY } from '@/lib/cx/app-doc'
import { loadAppOrThrow, outOn, saveApp } from '@/lib/cx/app-settings'
import { ensureScratchRule } from '@/lib/cx/visit-card-store'

const Text = z.string().max(140)
const Patch = z.object({
  home: z.object({ on: z.boolean(), season: Text, slides: z.array(z.object({ product_id: z.string().uuid(), headline: Text, line: Text, colour: z.string().max(9) })).max(6) }).optional(),
  notes: z.object({ product_id: z.string().uuid(), words: z.record(Text) }).optional(),
  out: z.object({ option_id: z.string().uuid(), out: z.boolean() }).optional(),
  card: z.object({ on: z.boolean(), every: z.number().int().min(2).max(20), rewards: z.array(z.string().uuid()).max(6) }).optional(),
  gifts: z.object({ on: z.boolean(), amounts: z.array(z.number().int().min(5).max(500)).min(1).max(6) }).optional(),
  nearby: z.object({ on: z.boolean() }).optional(),
  pulse: z.object({ on: z.boolean() }).optional(),
}).strict()

/** Everything the owner's screen needs: the settings and the shop's own items, options and rewards to choose from. */
async function _GET(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const [app, biz, products, groups, options, links, rules] = await Promise.all([
    loadAppOrThrow(businessId),
    supabaseAdmin.from('businesses').select('slug, name, timezone').eq('id', businessId).maybeSingle(),
    allRows(supabaseAdmin.from('pos_products').select('id, name, description, price, image_url, status, ordering_mode').eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).order('name').order('id')),
    supabaseAdmin.from('pos_modifier_groups').select('id, name, selection_type, max_selections').eq('business_id', businessId).order('name'),
    supabaseAdmin.from('pos_modifiers').select('id, name, group_id, price_cents, price_adjustment, is_default').eq('business_id', businessId).eq('is_active', true).order('display_order', { nullsFirst: false }).order('name'),
    supabaseAdmin.from('pos_product_modifier_groups').select('product_id, group_id, override_max, pos_products!inner(business_id)').eq('pos_products.business_id', businessId),
    supabaseAdmin.from('loyalty_reward_rules').select('id, rule_type, threshold_value, config').eq('business_id', businessId).eq('is_active', true),
  ])
  const failed = biz.error ?? products.error ?? groups.error ?? options.error ?? links.error ?? rules.error
  if (failed) { console.error('[cx-app] read failed:', failed.message); return NextResponse.json({ error: 'This could not be loaded. Please try again.' }, { status: 500 }) }
  return NextResponse.json({
    app, out: Array.from(outOn(app, businessToday(biz.data?.timezone as string | null))), slug: biz.data?.slug ?? null, name: biz.data?.name ?? '',
    products: products.data ?? [], groups: groups.data ?? [], options: (options.data ?? []).map(({ price_cents, price_adjustment, ...o }) => ({ ...o, price: optionCents({ price_cents, price_adjustment }) / 100 })), links: (links.data ?? []).map(l => ({ product_id: l.product_id, group_id: l.group_id, max: l.override_max })),
    rewards: pointRewards((rules.data ?? []) as RewardRuleRow[]).map(r => ({ id: r.id, label: r.label, cost: r.cost })),
  })
}

async function _PATCH(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const parsed = await validateBody(req, Patch)
  if ('error' in parsed) return parsed.error
  const p = parsed.data
  const written = [...(p.home ? [p.home.season, ...p.home.slides.flatMap(s => [s.headline, s.line])] : []), ...Object.values(p.notes?.words ?? {})]
  if (written.some(w => DIETARY.test(w))) return NextResponse.json({ error: 'Allergy and diet words cannot go here. Put them in the item\'s own allergen list, where customers look for them.' }, { status: 400 })
  if (p.home?.on && !p.home.slides.length) return NextResponse.json({ error: 'Add at least one item before switching the home screen on.' }, { status: 400 })
  if (p.card?.on && !p.card.rewards.length) return NextResponse.json({ error: 'Choose at least one reward before switching the card on.' }, { status: 400 })
  // Items and options must be this shop's own.
  const items = [...(p.home?.slides.map(s => s.product_id) ?? []), ...(p.notes ? [p.notes.product_id] : [])]
  if (items.length) {
    const { data, error } = await supabaseAdmin.from('pos_products').select('id').eq('business_id', businessId).in('id', items).limit(items.length)
    if (error) throw new Error(error.message)
    if (new Set((data ?? []).map(d => d.id)).size !== new Set(items).size) return NextResponse.json({ error: 'One of those items is no longer on your menu.' }, { status: 400 })
  }
  if (p.out) {
    const { data, error } = await supabaseAdmin.from('pos_modifiers').select('id').eq('business_id', businessId).eq('id', p.out.option_id).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) return NextResponse.json({ error: 'That option is no longer on your menu.' }, { status: 404 })
  }
  const { data: biz, error: bizErr } = await supabaseAdmin.from('businesses').select('timezone').eq('id', businessId).maybeSingle()
  if (bizErr) throw new Error(bizErr.message)
  const today = businessToday(biz?.timezone as string | null)
  if (p.card) await ensureScratchRule(businessId, p.card.every, p.card.on)
  const app = await saveApp(businessId, cur => {
    const next = { ...cur }
    if (p.home) next.home = p.home
    if (p.notes) next.notes = { ...cur.notes, [p.notes.product_id]: p.notes.words }
    if (p.out) { next.out = Object.fromEntries(Object.entries(cur.out).filter(([, d]) => d >= today)); if (p.out.out) next.out[p.out.option_id] = today; else delete next.out[p.out.option_id] }
    // The first switch-on is day one, and it stays day one: moving it would take visits off customers' cards.
    // A different card length is a new card, so visits and opened cards both count from now (the screen says so).
    if (p.card) next.card = { ...p.card, since: cur.card.since && cur.card.every === p.card.every ? cur.card.since : p.card.on ? new Date().toISOString() : null }
    if (p.gifts) next.gifts = p.gifts
    if (p.nearby) next.nearby = p.nearby
    if (p.pulse) next.pulse = p.pulse
    return next
  })
  return NextResponse.json({ app, out: Array.from(outOn(app, today)) })
}
export const GET = withBusinessContext('cx-app:get', _GET)
export const PATCH = withBusinessContext('cx-app:patch', _PATCH)
