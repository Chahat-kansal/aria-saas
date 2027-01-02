export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { waitUntil } from '@vercel/functions'
import { artifactCaller, NO_STORE } from '@/lib/artifacts/route-auth'
import { generateArtifact, startArtifact } from '@/lib/artifacts/engine'
import { listDedicated, tagHead } from '@/lib/artifacts/dedicated-routes'
import { detectDecisionTool } from '@/lib/artifacts/mini-app/decision-route'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'

// PARITY-8 P5 (C13) — AI mini-apps ("make me a tip-split calculator / waste log / temperature check sheet").
//   GET → this business's apps · POST { request } → 202 { id }; the card / page polls the artifact.

export async function GET() {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  try { return NextResponse.json({ apps: await listDedicated(c.bid, 'tool_app') }, { headers: NO_STORE }) }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE }) }
}

export async function POST(req: Request) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  const parsed = await validateBody(req, z.object({ request: z.unknown() }).passthrough())
  if ('error' in parsed) return parsed.error
  const body = parsed.data as { request?: unknown }
  const request = typeof body.request === 'string' ? body.request.trim().slice(0, 2000) : ''
  if (request.length < 3) return NextResponse.json({ error: 'Say what the tool should do.' }, { status: 400, headers: NO_STORE })
  const rl = await rateLimit('artifact:mini-app:' + c.bid, 20, 3600, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  try {
    const id = await startArtifact({ businessId: c.bid, userId: c.userId, conversationId: null, request, kind: 'mini_app', layout: 'tool_app', title: 'Tool' })
    await tagHead(c.bid, id, 'tool_app')
    waitUntil(generateArtifact(id, { businessId: c.bid, userId: c.userId, conversationId: null, request, kind: 'mini_app', layout: 'tool_app', decision: detectDecisionTool(request) === 'tool' }).then(() => undefined))
    return NextResponse.json({ id, status: 'generating' }, { status: 202, headers: NO_STORE })
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE }) }
}
