export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { artifactCaller, NO_STORE } from '@/lib/artifacts/route-auth'
import { editArtifact, refreshArtifact, revertArtifact } from '@/lib/artifacts/engine'
import { changeWorkshop } from '@/lib/artifacts/workshop/run'
import { rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'

const Body = z.object({ instruction: z.string().optional(), find: z.string().max(2000).optional(), text: z.string().max(2000).optional(), nth: z.number().int().min(0).max(5000).optional(), action: z.string().optional(), versionId: z.string().optional(), fromVersionId: z.string().nullable().optional() }).passthrough()

// BRAIN-8 — every change makes a NEW version (history is never rewritten or deleted):
//   { "instruction": "make the headline bigger" }      → "Change this" (edit_instruction recorded)
//   { "action": "refresh" }                             → same design, today's figures (no writer call)
//   { "action": "revert", "versionId": "<uuid>" }       → a new version carrying that version's design
// Runs to completion inside the request (≤ 300 s) and returns the outcome.

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const c = await artifactCaller()
  if (!c.ok) return c.res
  const v = await validateOptionalBody(req, Body)
  if ('error' in v) return v.error
  const body = v.data
  const artifactId = String(params?.id ?? '')
  const rl = await rateLimit('artifact:edit:' + c.bid, 40, 3600, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  try {
    let r
    // FILES-1 — a workshop file is changed in the workshop.
    const w = await changeWorkshop({ businessId: c.bid, userId: c.userId, artifactId, instruction: String(body?.instruction ?? '').trim().slice(0, 4000), versionId: typeof body?.versionId === 'string' ? body.versionId : typeof body?.fromVersionId === 'string' ? body.fromVersionId : null, ...(body?.action === 'refresh' || body?.action === 'revert' ? { action: body.action } : {}) })
    if (w === 'not_found') return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
    if (w) return NextResponse.json({ id: w.artifactId, version_id: w.versionId, version_no: w.versionNo, status: w.status, status_note: w.statusNote, title: w.title, formats: w.formats }, { headers: NO_STORE })
    if (body?.action === 'refresh') r = await refreshArtifact({ businessId: c.bid, userId: c.userId, artifactId })
    else if (body?.action === 'revert') {
      if (typeof body.versionId !== 'string') return NextResponse.json({ error: 'versionId required' }, { status: 400, headers: NO_STORE })
      r = await revertArtifact({ businessId: c.bid, userId: c.userId, artifactId, versionId: body.versionId })
    } else {
      const instruction = typeof body?.instruction === 'string' ? body.instruction.trim().slice(0, 4000) : ''
      // FREE-DESIGN-1 — words tapped and retyped by the owner: { find, text, instruction }. Placed by code, no model.
      const swap = body?.find?.trim() && body.text?.trim() ? { find: body.find, text: body.text, nth: body.nth } : null
      // Tapped, then told what to do with it: { find, nth, instruction }.
      const tapped = !swap && body?.find?.trim() ? { words: body.find, nth: body.nth ?? 0 } : null
      if (instruction.length < 2) return NextResponse.json({ error: 'Say what to change.' }, { status: 400, headers: NO_STORE })
      r = await editArtifact({ businessId: c.bid, userId: c.userId, artifactId, instruction, swap, tapped, fromVersionId: typeof body?.fromVersionId === 'string' ? body.fromVersionId : null })
    }
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status, headers: NO_STORE })
    const o = r.outcome
    return NextResponse.json({ id: o.artifactId, version_id: o.versionId, version_no: o.versionNo, status: o.status, status_note: o.statusNote, title: o.title, formats: o.formats }, { headers: NO_STORE })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500, headers: NO_STORE })
  }
}
