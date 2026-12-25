export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { businessToday } from '@/lib/date-au'
import { callModel } from '@/lib/ai/gateway'
import { isSoldOut } from '@/lib/products/availability'
import { DIETARY, normaliseApp, SLIDE_COLOURS } from '@/lib/cx/app-doc'

const SEASONS = ['summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter', 'winter', 'winter', 'spring', 'spring', 'spring', 'summer']

/** CX-APP-2 — Aria drafts the season's home screen from the shop's own menu. Nothing is saved: the owner does that. */
async function _POST(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const [items, biz] = await Promise.all([
    supabaseAdmin.from('pos_products').select('id, name, description, image_url, status').eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).not('image_url', 'is', null).order('name').limit(120),
    supabaseAdmin.from('businesses').select('name, timezone, industry').eq('id', businessId).maybeSingle(),
  ])
  if (items.error || biz.error) { console.error('[cx-app/propose] read failed:', (items.error ?? biz.error)?.message); return NextResponse.json({ error: 'Your menu could not be read. Please try again.' }, { status: 500 }) }
  const menu = (items.data ?? []).filter(p => !isSoldOut(p))
  if (menu.length < 2) return NextResponse.json({ error: 'Add photos to at least two items first, so there is something to show.' }, { status: 409 })
  const month = Number(businessToday(biz.data?.timezone as string | null).slice(5, 7)), season = SEASONS[month - 1]!
  const res = await callModel<{ season: string; slides: Array<{ item: number; headline: string; line: string; colour: string }> }>({
    businessId, agentKey: 'cx_app_season', role: 'chat', model: 'haiku',
    systemPrompt: 'You write the front page of a shop\'s ordering app: 4 items from its own menu that suit the season and look good together. Return only JSON: {"season": string up to 24 characters, "slides": [{"item": number from the list, "headline": 2 to 4 warm, plain words, "line": one short sentence up to 90 characters about how it tastes or feels, "colour": one of the given colours, a different one each time}]}. Use only what the list says about an item. No prices, discounts, health, diet or allergy words, no awards, no "best", no dashes. Australian English.',
    userPrompt: JSON.stringify({ shop: biz.data?.name, kind: biz.data?.industry, season: 'Australian ' + season, month, colours: SLIDE_COLOURS, items: menu.map((p, i) => [i, p.name, (p.description ?? '').slice(0, 80)]) }),
    maxTokens: 700,
  }, { season: '', slides: [] })
  const seen = new Set<number>()
  const slides = (Array.isArray(res.data?.slides) ? res.data!.slides : []).filter(s => Number.isInteger(s?.item) && menu[s.item] && !seen.has(s.item) && seen.add(s.item) && !DIETARY.test(String(s.headline) + ' ' + String(s.line)) && !/[$%]/.test(String(s.headline) + String(s.line)))
    .map(s => ({ product_id: menu[s.item]!.id, headline: s.headline, line: s.line, colour: s.colour }))
  const draft = normaliseApp({ home: { on: true, season: res.data?.season || season[0]!.toUpperCase() + season.slice(1), slides } }).home
  if (!res.ok || draft.slides.length < 2) return NextResponse.json({ error: 'Aria could not write one just now. Please try again, or add the items yourself.' }, { status: 502 })
  return NextResponse.json({ home: draft })
}
export const POST = withBusinessContext('cx-app:propose', _POST)
