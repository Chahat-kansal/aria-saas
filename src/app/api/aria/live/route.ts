export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'
import { artifactCaller, NO_STORE } from '@/lib/artifacts/route-auth'
import { startArtifact } from '@/lib/artifacts/engine'
import { runDedicated } from '@/lib/artifacts/dedicated'
import { listDedicated, tagHead } from '@/lib/artifacts/dedicated-routes'
import { cleanTileKeys } from '@/lib/artifacts/live/live'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'

// PARITY-8 P4 (C8) — live-number dashboards. No model call anywhere on this path.
//   GET → this business's live dashboards
//   POST { request?, tiles?, title? } → one, with tiles picked by code from the request (or the owner's list)

export async function GET() {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  try { return NextResponse.json({ dashboards: await listDedicated(c.bid, 'live_numbers') }, { headers: NO_STORE }) }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE }) }
}

export async function POST(req: Request) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  const parsed = await validateOptionalBody(req, z.object({ request: z.unknown().optional(), tiles: z.unknown().optional(), title: z.unknown().optional() }).passthrough())
  if ('error' in parsed) return parsed.error
  const body = parsed.data as { request?: unknown; tiles?: unknown; title?: unknown }
  const request = typeof body.request === 'string' ? body.request.trim().slice(0, 500) : ''
  const tiles = cleanTileKeys(body.tiles)
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : ''
  const rl = await rateLimit('artifact:live:' + c.bid, 30, 3600, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  try {
    const id = await startArtifact({ businessId: c.bid, userId: c.userId, conversationId: null, request: request || title || 'Live numbers', kind: 'chart', layout: 'live_numbers', title: title || 'Live numbers' })
    await tagHead(c.bid, id, 'live_numbers')
    const o = await runDedicated(id, {
      businessId: c.bid, userId: c.userId, conversationId: null, request: request || title || 'my numbers', layout: 'live_numbers',
      ...(tiles.length ? { keep: true, prior: { title: title || 'Your numbers, live', tiles } } : {}), createdBy: 'owner',
    }, {})
    return NextResponse.json({ id, status: o.status, status_note: o.statusNote }, { status: 201, headers: NO_STORE })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}
