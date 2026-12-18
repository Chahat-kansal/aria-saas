export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { waitUntil } from '@vercel/functions'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

// M21 — the owner's plain-language description of an invoice, the services catalogue to match
// against and the customer's name. The handler keeps its own 'businessId and text required'.
const DraftAiBody = z.object({
  businessId: z.string().nullish(),
  text: z.string().nullish(),
  services: z.array(z.unknown()).nullish(),
  customerName: z.string().nullish(),
}).passthrough()

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, DraftAiBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { businessId, text, services, customerName } = body
  if (!businessId || !text?.trim()) return NextResponse.json({ error: 'businessId and text required' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses').select('id, name').eq('id', businessId).eq('user_id', user.id).single()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const servicesCatalogue = ((services ?? []) as Array<{ active: boolean; name: string; unit_price: number; gst_applicable: boolean }>)
    .filter((s: { active: boolean }) => s.active)
    .map((s: { name: string; unit_price: number; gst_applicable: boolean }) =>
      `"${s.name}" — $${(Number(s.unit_price) || 0).toFixed(2)} ex-GST${s.gst_applicable ? ' (GST)' : ''}`
    ).join('\n') || 'No catalogue — use custom lines.'

  const prompt = `Business: ${biz.name}
Customer: ${customerName ?? 'unknown'}
Active services catalogue:\n${servicesCatalogue}

Owner's plain-language description:\n"${text}"

Extract invoice line items. Match catalogue items where exact, otherwise create custom lines.
Return ONLY valid JSON — no preamble, no code fences:
{ "lines": [{ "description": "string", "quantity": number, "unit_price": number, "gst_applicable": boolean }] }`

  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 0 })
  let lines: unknown[] = []
  let inputTokens = 0, outputTokens = 0, success = false

  try {
    const res = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 600,
      temperature: 0,
      system: 'You are an invoice line-item extractor. Return ONLY valid JSON. Never compute totals or GST — that is done in code. Only provide description, quantity, unit_price, gst_applicable per line.',
      messages: [{ role: 'user', content: prompt }],
    })
    const text = res.content
      .filter((b: { type: string; text?: string }) => b.type === 'text')
      .map((b: { type: string; text?: string }) => b.text ?? '').join('')
    inputTokens = res.usage.input_tokens
    outputTokens = res.usage.output_tokens
    const clean = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim()
    const s = clean.indexOf('{'), e = clean.lastIndexOf('}')
    lines = JSON.parse(clean.slice(s, e + 1)).lines ?? []
    success = true
  } catch (err) {
    console.error('[draft-ai] failed:', (err as Error).message)
  }

  waitUntil((async () => {
    try {
      await supabaseAdmin.from('aria_ai_calls').insert({
        business_id: businessId, agent_key: 'invoice_draft', provider: 'anthropic',
        model_id: 'claude-sonnet-4-6', role: 'other',
        input_tokens: inputTokens, output_tokens: outputTokens, success,
      })
    } catch (e) { console.error('[non-fatal]', e) }
  })())

  return NextResponse.json({ lines })
}

export const POST = withErrorCapture('invoices/draft-ai', _POST)
