export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { waitUntil } from '@vercel/functions'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody, zId, validateQuery } from '@/lib/api/validate'
import { guardUrl } from '@/lib/security/url-guard'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ businessId: z.string().optional() }).passthrough()

// M21 — a recipe link to import for a business. The handler keeps its own 'source_url and businessId required'.
const ImportRecipeBody = z.object({
  source_url: z.string().nullish(),
  businessId: z.string().nullish(),
}).passthrough()

// M21 — updating an import: its status and the product it was linked to. The handler keeps its own 'importId required'.
const UpdateImportBody = z.object({
  importId: zId.nullish(),
  status: z.string().nullish(),
  linkedProductId: zId.nullish(),
}).passthrough()

const NO_RECIPE = {
  error: 'no_recipe_found' as const,
  message: "Couldn't read a recipe from this link — try a post that has written ingredients and steps.",
}

async function extractPageText(url: string): Promise<string> {
  // LIVE-REPAIR-3 A8 — SSRF: every hop, including each redirect target, must pass the shared
  // url-guard (http/https only; no localhost/private/link-local/metadata hosts). Redirects are
  // followed by hand (max 5) so a public URL cannot bounce the server into private space.
  let current = url
  let res: Response | null = null
  for (let hop = 0; hop <= 5; hop++) {
    const g = guardUrl(current)
    if (!g.ok) throw new Error('blocked url: ' + g.reason)
    res = await fetch(current, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AriaBot/1.0)' },
      signal: AbortSignal.timeout(10000),
      redirect: 'manual',
    })
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
    if (!loc) break
    current = new URL(loc, current).toString()
    res = null
  }
  if (!res) throw new Error('too many redirects')
  const html = await res.text()
  const og = html.match(/<meta[^>]+property="og:description"[^>]+content="([^"]+)"/i)?.[1] ?? ''
  const meta = html.match(/<meta[^>]+name="description"[^>]+content="([^"]+)"/i)?.[1] ?? ''
  const body = (html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? '')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 3000)
  return [og, meta, body].filter(Boolean).join('\n\n').trim()
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const businessId = searchParams.get('businessId')
  if (!businessId) return NextResponse.json({ error: 'businessId required' }, { status: 400 })
  // LIVE-REPAIR-3 — maybeSingle (0 rows is a normal "not yours"), and a real DB error is a 500.
  const { data: biz, error: bizErr } = await supabase.from('businesses').select('id').eq('id', businessId).eq('user_id', user.id).maybeSingle()
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 })
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data } = await supabaseAdmin.from('recipe_imports')
    .select('id, source_url, source_type, extracted_title, status, created_at')
    .eq('business_id', businessId).order('created_at', { ascending: false }).limit(20)
  return NextResponse.json({ imports: data ?? [] })
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bodyParsed = await validateOptionalBody(req, ImportRecipeBody)
  if ('error' in bodyParsed) return bodyParsed.error
  const body = bodyParsed.data
  const { source_url, businessId } = body
  if (!source_url || !businessId) return NextResponse.json({ error: 'source_url and businessId required' }, { status: 400 })
  // LIVE-REPAIR-3 — maybeSingle (0 rows is a normal "not yours"), and a real DB error is a 500.
  const { data: biz, error: bizErr } = await supabase.from('businesses').select('id').eq('id', businessId).eq('user_id', user.id).maybeSingle()
  if (bizErr) return NextResponse.json({ error: bizErr.message }, { status: 500 })
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (!guardUrl(source_url as string).ok) return NextResponse.json({ error: 'source_url must be a public http(s) link' }, { status: 400 })

  let pageText = ''
  try { pageText = await extractPageText(source_url as string) }
  catch (e) { console.error('[recipes/import] fetch failed:', (e as Error).message) }
  if (pageText.length < 20) return NextResponse.json(NO_RECIPE)

  const sourceType = (source_url as string).includes('instagram.com') ? 'instagram' : 'web'
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 })

  type Ingredient = { item: string; quantity: string; unit: string }
  type Extracted = { title: string; ingredients: Ingredient[]; steps: string[] }
  let extracted: Extracted | null = null
  let inputTokens = 0, outputTokens = 0, aiSuccess = false

  try {
    const res = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 800,
      temperature: 0,
      system: 'You are a recipe extraction assistant. Return ONLY valid JSON, no preamble, no code fences.',
      messages: [{ role: 'user', content: `Extract the recipe. Return ONLY:\n{"title":"...","ingredients":[{"item":"...","quantity":"...","unit":"..."}],"steps":["..."]}\nIf no recipe found: {"title":"","ingredients":[],"steps":[]}\n\nText:\n${pageText.slice(0, 2500)}` }],
    })
    const text = res.content.filter((b: { type: string; text?: string }) => b.type === 'text').map((b: { type: string; text?: string }) => b.text ?? '').join('')
    inputTokens = res.usage.input_tokens
    outputTokens = res.usage.output_tokens
    const clean = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim()
    const s = clean.indexOf('{'), e = clean.lastIndexOf('}')
    if (s >= 0 && e > s) {
      const parsed = JSON.parse(clean.slice(s, e + 1)) as Extracted
      if (parsed.title && Array.isArray(parsed.ingredients) && parsed.ingredients.length > 0) {
        extracted = parsed; aiSuccess = true
      }
    }
  } catch (e) { console.error('[recipes/import] AI failed:', (e as Error).message) }

  waitUntil((async () => {
    try {
      await supabaseAdmin.from('aria_ai_calls').insert({
        business_id: businessId, agent_key: 'recipe_import', provider: 'anthropic',
        model_id: 'claude-sonnet-4-6', role: 'data',
        input_tokens: inputTokens, output_tokens: outputTokens, success: aiSuccess,
      })
    } catch (e) { console.error('[non-fatal]', e) }
  })())

  if (!extracted) {
    await supabaseAdmin.from('recipe_imports').insert({
      business_id: businessId, user_id: user.id, source_url, source_type: sourceType, status: 'failed',
    })
    return NextResponse.json(NO_RECIPE)
  }

  const { data: importRow } = await supabaseAdmin.from('recipe_imports').insert({
    business_id: businessId, user_id: user.id, source_url, source_type: sourceType,
    extracted_title: extracted.title, extracted_ingredients: extracted.ingredients,
    extracted_steps: extracted.steps, status: 'extracted',
  }).select('id').single()

  return NextResponse.json({ importId: importRow?.id ?? null, recipe: extracted })
}

async function _PATCH(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const bodyParsed = await validateOptionalBody(req, UpdateImportBody)
  if ('error' in bodyParsed) return bodyParsed.error
  const body = bodyParsed.data
  const { importId, status, linkedProductId } = body
  if (!importId) return NextResponse.json({ error: 'importId required' }, { status: 400 })
  const { data: row } = await supabaseAdmin.from('recipe_imports').select('id, business_id').eq('id', importId).single()
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', row.business_id as string).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (status) update.status = status
  if (linkedProductId) update.linked_product_id = linkedProductId
  const { error: updErr } = await supabaseAdmin.from('recipe_imports').update(update).eq('id', importId)
  if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

export const GET   = withErrorCapture('recipes/import', _GET)
export const POST  = withErrorCapture('recipes/import', _POST)
export const PATCH = withErrorCapture('recipes/import', _PATCH)
