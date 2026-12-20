export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { guardOutput } from '@/lib/aria/ground-guard'
import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'
import { validateOptionalBody, zNumeric } from '@/lib/api/validate'

// M21 — the three cash figures the cash-flow page has already computed. The handler keeps 'business_id required'.
const CashCommentaryBody = z.object({
  business_id: z.string().nullish(),
  burn_rate: z.number().nullish(),
  runway_days: zNumeric.nullish(),
  lowest_point: z.number().nullish(),
}).passthrough()

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, CashCommentaryBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { business_id, burn_rate, runway_days, lowest_point } = body
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  // FIX-SWEEP-A P1 (RULE 7) — the caller must own the business it asks about. Same owned-business
  // check as the other aria routes (businesses.id + user_id); a business that is not theirs is 404.
  const { data: owned, error: ownErr } = await supabase
    .from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).limit(1).maybeSingle()
  if (ownErr) return NextResponse.json({ error: 'Could not verify business' }, { status: 500 })
  if (!owned) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const runwayText = runway_days !== null && runway_days !== undefined ? runway_days + ' days' : 'positive (no burndown)'
  const prompt = 'Cash flow data for an Australian small business:\n- Daily burn rate: $' + (burn_rate ?? 0).toFixed(2) + '/day\n- Runway: ' + runwayText + '\n- Lowest forecast cash point: $' + (lowest_point ?? 0).toFixed(0) + '\n\nWrite exactly 2 sentences of cash flow commentary. Be specific, practical, and actionable. No fluff or filler phrases.'

  let commentary = 'Monitor your cash position and align supplier payments with your strongest revenue days.'
  try {
    const msg = await trackAICall(
      { route: 'aria/cash-commentary', model: 'claude-haiku-4-5-20251001', businessId: business_id, purpose: 'cash-commentary' },
      () => anthropic.messages.create({ model: 'claude-haiku-4-5-20251001', max_tokens: 150, messages: [{ role: 'user', content: prompt }] })
    )
    const raw = msg.content[0].type === 'text' ? msg.content[0].text.trim() : ''
    if (raw.length > 20) {
      // BUGFIX-FAB-3 — the only valid $ figures are the burn/runway/lowest passed in by the caller.
      const allowed = [Math.round((burn_rate ?? 0) * 100) / 100, Number(runway_days ?? 0), Math.round(lowest_point ?? 0)]
      commentary = (await guardOutput(raw, allowed, { mode: 'strip', businessId: business_id, surface: 'cash-commentary' })).text
    }
  } catch { /* use fallback */ }

  return NextResponse.json({ commentary })
}

export const POST = withErrorCapture('aria/cash-commentary', _POST)
