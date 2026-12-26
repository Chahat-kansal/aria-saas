export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { businessToday } from '@/lib/date-au'
import { bothOptionPrices } from '@/lib/pos/option-price'
import { changedOptions, startsProblem, type StoredOption } from '@/lib/cx/item-starts'
import { loadAppOrThrow, outOn, saveApp } from '@/lib/cx/app-settings'

// ITEM-STARTS — the owner sets what one item starts with and what each option adds, online and at the till.
//   scope 'item' on a shared list: this item gets its own copy, and every other item keeps the list as it was.
const Price = z.number().min(-100).max(500)
const Body = z.object({
  product_id: z.string().uuid(), group_id: z.string().uuid(), scope: z.enum(['item', 'all']),
  options: z.array(z.object({ id: z.string().uuid(), on: z.boolean(), price: Price, gone: z.boolean().optional() })).min(1).max(100),
  added: z.array(z.object({ name: z.string().trim().min(1).max(60), on: z.boolean(), price: Price })).max(20).default([]),
}).strict()
const no = (error: string, status = 400) => NextResponse.json({ error }, { status })

async function _PATCH(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const p = parsed.data
  const [item, group, options, links] = await Promise.all([
    supabaseAdmin.from('pos_products').select('id, name').eq('id', p.product_id).eq('business_id', businessId).is('deleted_at', null).maybeSingle(),
    supabaseAdmin.from('pos_modifier_groups').select('*').eq('id', p.group_id).eq('business_id', businessId).maybeSingle(),
    supabaseAdmin.from('pos_modifiers').select('*').eq('group_id', p.group_id).eq('business_id', businessId).eq('is_active', true).order('display_order', { nullsFirst: false }).order('name').limit(200),
    supabaseAdmin.from('pos_product_modifier_groups').select('id, product_id, override_max, pos_products!inner(business_id, is_active, deleted_at)').eq('group_id', p.group_id).eq('pos_products.business_id', businessId).limit(1000),
  ])
  const failed = item.error ?? group.error ?? options.error ?? links.error
  if (failed) throw new Error('[item-starts] read failed: ' + failed.message)
  const link = (links.data ?? []).find(l => l.product_id === p.product_id)
  if (!item.data || !group.data || !link) return no('That item no longer uses this list. Please reload the page.', 404)
  const g = group.data, stored = (options.data ?? []) as Array<StoredOption & Record<string, unknown>>
  const problem = startsProblem({ name: g.name, selection_type: g.selection_type, max: link.override_max ?? g.max_selections }, stored, p.options.map(o => ({ ...o, name: '' })), p.added)
  if (problem) return no(problem)

  const last = stored.reduce((m, o) => Math.max(m, Number(o.display_order) || 0), 0)
  const extra = (groupId: string) => p.added.map((a, i) => ({ business_id: businessId, group_id: groupId, name: a.name, ...bothOptionPrices({ price_adjustment: a.price }), is_default: a.on, is_active: true, display_order: last + 1 + i, sort_order: last + 1 + i }))
  const shared = (links.data ?? []).length > 1

  if (shared && p.scope === 'item') {
    const { id: _id, created_at: _c, updated_at: _u, ...copy } = g
    const { data: made, error: madeErr } = await supabaseAdmin.from('pos_modifier_groups').insert({ ...copy, applies_to_product_ids: [], display_name: (g.name + ' (' + item.data.name + ')').slice(0, 120) }).select('id').single()
    if (madeErr) throw new Error('[item-starts] new list: ' + madeErr.message)
    // Nothing points at the new list until the last step, so a failure here leaves the item exactly as it was.
    const undo = async (why: string): Promise<never> => {
      const { error } = await supabaseAdmin.from('pos_modifier_groups').delete().eq('id', made.id).eq('business_id', businessId)
      if (error) console.error('[item-starts] unused list left behind:', made.id, error.message)
      throw new Error('[item-starts] ' + why)
    }
    const rows = stored.flatMap(o => {
      const s = p.options.find(x => x.id === o.id)!
      if (s.gone) return []
      const { id: _i, updated_at: _t, ...rest } = o
      return [{ from: o.id, row: { ...rest, group_id: made.id, is_default: s.on, ...bothOptionPrices({ price_adjustment: s.price }) } }]
    })
    const ids = rows.map(r => ({ from: r.from, id: crypto.randomUUID() }))
    const { error: optErr } = await supabaseAdmin.from('pos_modifiers').insert([...rows.map((r, i) => ({ ...r.row, id: ids[i]!.id })), ...extra(made.id).map(r => ({ ...r, id: crypto.randomUUID() }))])
    if (optErr) await undo('options: ' + optErr.message)
    // What is out today stays out on the copy.
    const { data: biz, error: bizErr } = await supabaseAdmin.from('businesses').select('timezone').eq('id', businessId).maybeSingle()
    if (bizErr) await undo('timezone: ' + bizErr.message)
    const today = businessToday(biz?.timezone as string | null), out = outOn(await loadAppOrThrow(businessId), today), carry = ids.filter(x => out.has(x.from))
    if (carry.length) await saveApp(businessId, cur => ({ ...cur, out: { ...cur.out, ...Object.fromEntries(carry.map(x => [x.id, today])) } }))
    const { data: moved, error: linkErr } = await supabaseAdmin.from('pos_product_modifier_groups').update({ group_id: made.id }).eq('id', link.id).eq('group_id', p.group_id).select('id')
    if (linkErr || !moved?.length) await undo('link: ' + (linkErr?.message ?? 'it moved meanwhile'))
    return NextResponse.json({ ok: true, group_id: made.id, own: true })
  }

  for (const { id, ...change } of changedOptions(stored, p.options.map(o => ({ ...o, name: '' })))) {
    const { error } = await supabaseAdmin.from('pos_modifiers').update({ ...change, ...bothOptionPrices(change), updated_at: new Date().toISOString() }).eq('id', id).eq('business_id', businessId)
    if (error) throw new Error('[item-starts] option: ' + error.message)
  }
  if (p.added.length) {
    const { error } = await supabaseAdmin.from('pos_modifiers').insert(extra(p.group_id))
    if (error) throw new Error('[item-starts] new option: ' + error.message)
  }
  return NextResponse.json({ ok: true, group_id: p.group_id, own: !shared })
}
export const PATCH = withBusinessContext('cx-app:starts', _PATCH)
