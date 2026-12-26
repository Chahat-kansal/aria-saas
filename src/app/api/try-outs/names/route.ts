export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { callModel } from '@/lib/ai/gateway'
import { plainNames } from '@/lib/tryout/tryout'

const Body = z.object({ product_id: z.string().uuid() }).strict()

/** TRY-OUT — up to three plain names from the item's own words. Code throws out slogans and anything the shop never mentioned. Saves nothing. */
async function _POST(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const [item, links] = await Promise.all([
    supabaseAdmin.from('pos_products').select('name, description, ingredients, category_id').eq('id', parsed.data.product_id).eq('business_id', businessId).maybeSingle(),
    supabaseAdmin.from('pos_product_modifier_groups').select('group_id, pos_products!inner(business_id)').eq('product_id', parsed.data.product_id).eq('pos_products.business_id', businessId).limit(20),
  ])
  if (item.error || links.error) throw new Error('[try-outs/names] ' + (item.error ?? links.error)!.message)
  if (!item.data) return NextResponse.json({ error: 'That item is no longer on your menu.' }, { status: 404 })
  const groups = (links.data ?? []).map(l => l.group_id as string)
  const [options, beside] = await Promise.all([
    groups.length ? supabaseAdmin.from('pos_modifiers').select('name').eq('business_id', businessId).in('group_id', groups).eq('is_active', true).eq('is_default', true).limit(40) : Promise.resolve({ data: [], error: null }),
    item.data.category_id ? supabaseAdmin.from('pos_products').select('name').eq('business_id', businessId).eq('category_id', item.data.category_id).eq('is_active', true).order('name').limit(20) : Promise.resolve({ data: [], error: null }),
  ])
  if (options.error || beside.error) throw new Error('[try-outs/names] ' + (options.error ?? beside.error)!.message)
  const has = (options.data ?? []).map(o => String(o.name)), facts = [item.data.name, item.data.description, item.data.ingredients, ...has].filter(Boolean).join(' ')
  const res = await callModel<{ names: Array<{ name: string; line: string; claims: string[] }> }>({
    businessId, agentKey: 'try_out_names', role: 'chat', model: 'haiku', maxTokens: 500,
    systemPrompt: 'You rename one item on a small shop\'s board so it sounds worth ordering. Return only JSON: {"names":[{"name": string, "line": string, "claims": string[]}]} with 3 names. NAME: 2 to 4 words a customer would say out loud when ordering, naming what is in it or how it is served, like "Fresh Orange & Mint", "Toasted Ham & Cheese" or "Iced Mocha". Use only what the item\'s own words say is in it. LINE: one plain sentence of at most 14 words saying what the customer gets. CLAIMS: 1 to 3 short statements in the name or line that the owner must confirm are true, such as "The mint is real".',
    userPrompt: JSON.stringify({ item: item.data.name, words: item.data.description, made_of: item.data.ingredients, comes_with: has, others_on_the_board: (beside.data ?? []).map(b => b.name) }),
  }, { names: [] })
  // No names is a normal answer: the owner can always type one.
  return NextResponse.json({ names: res.ok ? plainNames(res.data?.names ?? [], String(item.data.name), facts) : [] })
}
export const POST = withBusinessContext('try-outs:names', _POST)
