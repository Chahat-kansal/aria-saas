export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'
import { waitUntil } from '@vercel/functions'
import { artifactCaller, NO_STORE } from '@/lib/artifacts/route-auth'
import { generateArtifact, startArtifact } from '@/lib/artifacts/engine'
import { runDedicated } from '@/lib/artifacts/dedicated'
import { listDedicated, tagHead } from '@/lib/artifacts/dedicated-routes'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'

// PARITY-7 P3 (C7) — plan boards.
//   GET  → this business's boards
//   POST { request } → Aria drafts one (202, then poll /api/aria/boards/<id>)
//   POST { title }   → a blank To do / Doing / Done board (no model call)

export async function GET() {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  try { return NextResponse.json({ boards: await listDedicated(c.bid, 'board') }, { headers: NO_STORE }) }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE }) }
}

export async function POST(req: Request) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  const parsed = await validateOptionalBody(req, z.object({ request: z.unknown().optional(), title: z.unknown().optional() }).passthrough())
  if ('error' in parsed) return parsed.error
  const body = parsed.data as { request?: unknown; title?: unknown }
  const request = typeof body.request === 'string' ? body.request.trim().slice(0, 2000) : ''
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : ''
  if (request.length < 3 && title.length < 1) return NextResponse.json({ error: 'Say what to plan, or give the board a name.' }, { status: 400, headers: NO_STORE })
  const rl = await rateLimit('artifact:board:' + c.bid, 30, 3600, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  try {
    const id = await startArtifact({ businessId: c.bid, userId: c.userId, conversationId: null, request: request || title, kind: 'other', layout: 'board', title: title || 'Plan board' })
    await tagHead(c.bid, id, 'board')
    if (request.length >= 3) {
      waitUntil(generateArtifact(id, { businessId: c.bid, userId: c.userId, conversationId: null, request, kind: 'other', layout: 'board' }).then(() => undefined))
      return NextResponse.json({ id, status: 'generating' }, { status: 202, headers: NO_STORE })
    }
    const o = await runDedicated(id, { businessId: c.bid, userId: c.userId, conversationId: null, request: title, layout: 'board', keep: true, prior: { title, columns: [{ title: 'To do' }, { title: 'Doing' }, { title: 'Done' }], notes: [], arrows: [] }, createdBy: 'owner' }, {})
    return NextResponse.json({ id, status: o.status }, { status: 201, headers: NO_STORE })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}
