export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { addDaysYmd } from '@/lib/date-au'
import { DIETARY } from '@/lib/cx/app-doc'
import { best, COLOURS, DAYS, each, nameProblem, priceRange, ready, startPrice, toBeat, type TryOut } from '@/lib/tryout/tryout'
import { addTryOut, beforeOf, besides, howItGoes, keepIt, leaveIt, loadItems, loadShop, loadTryOuts, plannedPrices, runTryOuts, stopIt } from '@/lib/tryout/store'

// TRY-OUT — one item, two weeks, a new name and price. See lib/tryout. Nothing here asks a model.
const no = (error: string, status = 400) => NextResponse.json({ error }, { status })
const Money = z.number().finite().min(0).max(10_000)
const Body = z.discriminatedUnion('do', [
  z.object({ do: z.literal('start'), product_id: z.string().uuid(), name: z.string().max(60), own: z.boolean(), line: z.string().max(140), price: Money, extra: Money, colour: z.enum(COLOURS), start: z.string().regex(/^\d{4}-\d\d-\d\d$/), claims: z.array(z.string().max(120)).min(1).max(4), agreed: z.literal(true) }).strict(),
  z.object({ do: z.enum(['stop', 'keep', 'leave']), id: z.string().uuid() }).strict(),
])

async function _GET(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  // The five-minute job does this too. Doing it here means the page never shows yesterday's answer.
  const ran = await runTryOuts(businessId)
  if (ran.errors.length) console.error('[try-outs]', ran.errors.join(' · '))
  const [shop, list] = await Promise.all([loadShop(businessId), loadTryOuts(businessId)])
  const current = list.find(t => t.status === 'waiting' || t.status === 'running') ?? (list[0]?.status === 'ended' ? list[0] : null)
  const [items, planned] = await Promise.all([loadItems(businessId, shop), plannedPrices(businessId)])
  const photo = (id: string) => items.find(i => i.id === id)?.image_url ?? null
  const past = await Promise.all(list.filter(t => t !== current && (t.status === 'kept' || t.status === 'back')).slice(0, 6).map(async t => ({ t, image_url: photo(t.product_id), result: (await howItGoes(businessId, t, shop, await besides(businessId, t.product_id))).result })))
  const looked = items.map(i => ({ i, why: ready(i, planned.has(i.id)) })), ok = looked.filter(x => x.why === 'ok').map(x => x.i), pick = best(ok)
  const units = items.reduce((s, i) => s + i.units, 0)
  return NextResponse.json({
    shop: { name: shop.name, today: shop.today },
    current: current && { t: current, image_url: photo(current.product_id), ...(await howItGoes(businessId, current, shop, current.status === 'ended' ? await besides(businessId, current.product_id) : [])) },
    past,
    pick: pick && { id: pick.item.id, less: pick.less },
    items: ok.sort((a, b) => b.units - a.units).slice(0, 60).map(i => ({
      id: i.id, name: i.name, line: i.description ?? '', price: i.price, cost: i.cost!, gst: i.gst, image_url: i.image_url, units: i.units, keep: each(i.price, i.cost!, i.gst), profit: beforeOf(i, 0).profit,
      ...priceRange(i.price), from: startPrice(i.price, ok.filter(o => o.category_id === i.category_id && o.id !== i.id).map(o => o.price)),
    })),
    // What stands in the way when nothing can be tried yet.
    waitingOn: { units, weeks: items[0]?.weeks ?? 0, no_cost: looked.filter(x => x.why === 'no_cost').length, items: items.length },
  })
}

async function _POST(req: Request, _ctx: unknown, { businessId, userId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, shop = await loadShop(businessId)
  if (b.do !== 'start') {
    const t = (await loadTryOuts(businessId)).find(x => x.id === b.id)
    if (!t) return no('That try-out was not found.', 404)
    if (b.do === 'stop') { if (t.status !== 'waiting' && t.status !== 'running') return no('It has already finished.', 409); await stopIt(businessId, t, shop.today); return NextResponse.json({ ok: true }) }
    if (b.do === 'leave') return (await leaveIt(businessId, t.id)) ? NextResponse.json({ ok: true }) : no('That has already been decided.', 409)
    const r = await keepIt(businessId, t)
    return r === 'done' ? NextResponse.json({ ok: true }) : no(r === 'by_hand' ? 'You changed this item yourself since then, so Aria left it alone. Edit it on the item page.' : 'That has already been decided.', 409)
  }
  if (b.start < addDaysYmd(shop.today, 1) || b.start > addDaysYmd(shop.today, 60)) return no('Start it tomorrow or later, so that every day counted is a whole one.')
  const [items, planned] = await Promise.all([loadItems(businessId, shop), plannedPrices(businessId)]), item = items.find(i => i.id === b.product_id)
  if (!item) return no('That item is no longer on your menu.', 404)
  const why = ready(item, planned.has(item.id))
  if (why === 'has_price_plan') return no('This item already has a price change planned. Take that off first.', 409)
  if (why !== 'ok') return no('There are not enough sales or no cost for this item yet, so a try-out could not tell you anything.', 409)
  const name = b.name.trim().replace(/\s+/g, ' '), wrong = nameProblem(name, item.name, b.own)
  if (wrong) return no(wrong)
  if (DIETARY.test(b.line)) return no('Allergy and diet words cannot go here. Put them in the item\'s allergen list.')
  const price = Math.round(b.price * 100) / 100, range = priceRange(item.price)
  if (price < range.min || price > range.max) return no(`Pick a price between $${range.min.toFixed(2)} and $${range.max.toFixed(2)}.`)
  if (name === item.name && price === item.price) return no('Change the name or the price first.')
  const near = new Set(items.filter(i => i.category_id && i.category_id === item.category_id && i.id !== item.id).map(i => i.id))
  const t: TryOut = {
    id: crypto.randomUUID(), product_id: item.id, status: 'waiting', colour: b.colour, start: b.start, end: addDaysYmd(b.start, DAYS - 1),
    was: { name: item.name, line: item.description ?? '', price: item.price }, now: { name, line: b.line.trim(), price }, cost: item.cost!, extra: b.extra, gst: item.gst,
    before: beforeOf(item, items.filter(i => near.has(i.id)).reduce((s, i) => s + i.units, 0)), claims: b.claims, approved_by: userId, approved_at: new Date().toISOString(),
  }
  if (toBeat(t) === null) return no('At that price you would lose money on every one.')
  if (!(await addTryOut(businessId, t))) return no('One item is already being tried. Finish or stop that one first.', 409)
  return NextResponse.json({ ok: true, id: t.id })
}
export const GET = withBusinessContext('try-outs:get', _GET)
export const POST = withBusinessContext('try-outs:post', _POST)
