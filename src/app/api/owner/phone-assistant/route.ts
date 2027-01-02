export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { resolveMembership } from '@/lib/access/membership'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { capabilityAllowed } from '@/lib/aria/capabilities'
import { resolveBrowserProvider } from '@/lib/browser-helper/providers'
import { callModel } from '@/lib/ai/gateway'
import { loadBook } from '@/lib/owner-phone/helper-store'
import { jsonIn, parse, planPrompt, readPlan, type Plan } from '@/lib/owner-phone/do-it'

// ARIA-PHONE-7 — POST /api/owner/phone-assistant { business_id, text, before?[] } → { plan }
// Turns one request into steps. It carries out NOTHING: the phone does, and each step has its own door (Ask Aria, jobs, errands).
// What the phone understands by itself never comes here. Owner only. The names of the apps on the phone are never sent.
const Body = z.object({ business_id: z.string(), text: z.string().min(1).max(1200), before: z.array(z.object({ who: z.enum(['owner', 'aria']), text: z.string().max(1200) })).max(8).optional(), site: z.boolean().optional(), open: z.object({ title: z.string().max(300), url: z.string().max(3000) }).optional() }).passthrough()

async function _POST(req: Request) {
  const v = await validateBody(req, Body)
  if ('error' in v) return v.error
  const c = await ownerRouteContext(v.data.business_id)
  if (!c.ok) return c.res
  if (!(await resolveMembership(c.userId, c.businessId))?.is_owner) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const text = v.data.text.trim(), quick = v.data.before?.length ? null : parse(text)
  if (quick) return NextResponse.json({ plan: quick })
  const rl = await rateLimit('phone-assistant:' + c.businessId, 60, 3600, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const { data: b, error } = await supabaseAdmin.from('businesses').select('name, suburb, city, timezone').eq('id', c.businessId).maybeSingle()
  if (error) console.error('[owner/phone-assistant] business read failed:', error.message)
  const tz = String(b?.timezone ?? '') || 'Australia/Melbourne'
  let now: string
  try { now = new Date().toLocaleString('en-AU', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }) } catch { now = new Date().toISOString() }
  // what he has shown her goes along by name only. Without it the rest still works
  const book = await loadBook(c.businessId)
  // the Android app has a website view of its own, in front of him: no account and no switch needed
  const canErrand = v.data.site === true || !!resolveBrowserProvider() && await capabilityAllowed(c.businessId, 'errands')
  const said = (v.data.before ?? []).map(x => (x.who === 'owner' ? 'Owner: ' : 'You: ') + x.text).join('\n')
  const r = await callModel({ businessId: c.businessId, agentKey: 'intent_classifier', role: 'chat', model: 'haiku', systemPrompt: planPrompt({ shop: String(b?.name ?? 'the shop'), place: [b?.suburb, b?.city].filter(Boolean).join(', '), now, canErrand, lessons: book?.lessons.map(l => l.name), open: v.data.open }), userPrompt: (said ? 'Earlier:\n' + said + '\n\n' : '') + 'Request: ' + text, maxTokens: 1100, temperature: 0, requestSummary: 'phone_assistant' })
  const plan: Plan | null = readPlan(jsonIn(r.raw ?? ''))
  // when the model is away or unclear the question still goes somewhere useful: to Ask Aria, as he wrote it
  return NextResponse.json({ plan: plan ?? { say: '', question: null, steps: [{ do: 'ask', question: text }] }, unsure: !plan || undefined }, { headers: { 'Cache-Control': 'private, no-store' } })
}
export const POST = withErrorCapture('owner/phone-assistant', _POST)
