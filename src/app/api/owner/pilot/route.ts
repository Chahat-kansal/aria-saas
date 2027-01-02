export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { resolveMembership } from '@/lib/access/membership'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { callModel } from '@/lib/ai/gateway'
import { pageText } from '@/lib/errands/page-text'
import { jsonIn } from '@/lib/owner-phone/do-it'
import { noteOf, pilotRules, readPilot } from '@/lib/owner-phone/pilot'

// ARIA-PHONE-8 — POST /api/owner/pilot { business_id, goal, where, page, did, left, pages? } → { move, note }
// One look, one move. It changes NOTHING: the phone makes the move, after lib/owner-phone/pilot has checked it, with the owner's own
// sign-in and behind every rule the page's own routes already have. Owner only.
const Body = z.object({
  business_id: z.string(), goal: z.string().min(1).max(1200), where: z.enum(['aria', 'web']), now: z.string().max(80).optional(),
  page: z.object({ url: z.string().max(3000), title: z.string().max(200), text: z.string().max(8000), items: z.array(z.object({ n: z.number(), tag: z.string().max(20), type: z.string().max(30), text: z.string().max(200), href: z.string().max(4000), name: z.string().max(200), value: z.string().max(200), form: z.string().max(4000), search: z.boolean() })).max(100) }),
  did: z.array(z.string().max(700)).max(16), left: z.number().int().min(0).max(60), pages: z.array(z.object({ href: z.string().max(160), label: z.string().max(80) })).max(220).optional(),
}).passthrough()

async function _POST(req: Request) {
  const v = await validateBody(req, Body)
  if ('error' in v) return v.error
  const c = await ownerRouteContext(v.data.business_id)
  if (!c.ok) return c.res
  if (!(await resolveMembership(c.userId, c.businessId))?.is_owner) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const rl = await rateLimit('phone-pilot:' + c.businessId, 400, 3600, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const d = v.data
  const user = 'NOW: ' + (d.now ?? new Date().toISOString()) + '\nJOB: ' + d.goal + (d.pages?.length ? '\nARIA’S PAGES:\n' + d.pages.map(p => p.href + ' ' + p.label).join('\n') : '') + '\nDONE SO FAR:\n' + (d.did.join('\n') || 'nothing yet') + '\n\n' + pageText(d.page) + '\n\nMoves left: ' + d.left + '. Your one move, as JSON:'
  const r = await callModel({ businessId: c.businessId, agentKey: 'intent_classifier', role: 'chat', model: 'haiku', systemPrompt: pilotRules(d.where), userPrompt: user, maxTokens: 700, temperature: 0, requestSummary: 'phone_pilot' })
  if (!r.raw) return NextResponse.json({ error: 'Aria could not think just then.' }, { status: 503 })
  const raw = jsonIn(r.raw)
  return NextResponse.json({ move: readPilot(raw), note: noteOf(raw) }, { headers: { 'Cache-Control': 'private, no-store' } })
}
export const POST = withErrorCapture('owner/pilot', _POST)
