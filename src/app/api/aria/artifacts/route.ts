export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { capabilityAllowed, capabilityOffText } from '@/lib/aria/capabilities'
import { waitUntil } from '@vercel/functions'
import { artifactCaller, NO_STORE } from '@/lib/artifacts/route-auth'
import { detectArtifactRequest, provisionalTitle } from '@/lib/artifacts/kinds'
import { generateArtifact, startArtifact } from '@/lib/artifacts/engine'
import { ARTIFACT_KINDS, type ArtifactKind } from '@/lib/artifacts/types'
import { LAYOUT_FOR_KIND } from '@/lib/artifacts/spec'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

const Body = z.object({ request: z.string(), kind: z.string().optional(), conversationId: z.string().nullable().optional() }).passthrough()

// BRAIN-8 — make an artifact. Returns 202 at once with the new artifact's id (status `generating`);
// the pipeline runs after the response (waitUntil, within this function's 300 s). The client polls
// GET /api/aria/artifacts/<id>. 20 per business per hour: each one is a few model calls.

export async function POST(req: Request) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  const v = await validateBody(req, Body)
  if ('error' in v) return v.error
  const body = v.data
  const request = body.request.trim().slice(0, 4000)
  if (request.length < 3) return NextResponse.json({ error: 'Say what you would like made.' }, { status: 400, headers: NO_STORE })
  const rl = await rateLimit('artifact:create:' + c.bid, 20, 3600, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  // PARITY-14+15 P2 — the owner's Documents & files switch.
  if (!(await capabilityAllowed(c.bid, 'artifacts'))) return NextResponse.json({ error: capabilityOffText('artifacts'), disabled: true }, { status: 403, headers: NO_STORE })

  const asked = detectArtifactRequest(request)
  const kind: ArtifactKind = typeof body.kind === 'string' && (ARTIFACT_KINDS as readonly string[]).includes(body.kind) ? body.kind as ArtifactKind : asked?.kind ?? 'pdf'
  const layout = asked && asked.kind === kind ? asked.layout : LAYOUT_FOR_KIND[kind]
  const conversationId = typeof body.conversationId === 'string' ? body.conversationId : null
  try {
    const title = provisionalTitle({ kind, layout, reason: 'api' }, request)
    const id = await startArtifact({ businessId: c.bid, userId: c.userId, conversationId, request, kind, layout, title })
    waitUntil(generateArtifact(id, { businessId: c.bid, userId: c.userId, conversationId, request, kind, layout }).then(() => undefined))
    return NextResponse.json({ id, status: 'generating', kind, title }, { status: 202, headers: NO_STORE })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}
