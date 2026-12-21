export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { MAX_BODY, MAX_KB, deleteKbEntry, listKb, saveKbEntry, searchKb } from '@/lib/inbox/kb'

/** INBOX-1 P5 — the knowledge base: list, add/edit, remove an entry, and "what would Aria find?" for a test question. */
// M21 WALL 11b — the query keys this route reads (all optional; nothing refused yet).
const RouteQuery = z.object({ 'q': z.string().optional() }).passthrough()

async function _GET(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const q = qp.params.get('q')
  if (q) return NextResponse.json({ hits: await searchKb(businessId, q.slice(0, 500), 4) })
  return NextResponse.json({ entries: await listKb(businessId), max: MAX_KB })
}

const Put = z.object({ id: z.string().uuid().nullable().optional(), title: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(MAX_BODY) })
async function _PUT(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const v = await validateBody(req, Put)
  if ('error' in v) return v.error
  if (!v.data.id && (await listKb(businessId)).length >= MAX_KB) return NextResponse.json({ error: 'The knowledge base holds ' + MAX_KB + ' entries — remove one first.' }, { status: 400 })
  return NextResponse.json({ entry: await saveKbEntry(businessId, v.data) })
}

const Del = z.object({ id: z.string().uuid() })
async function _DELETE(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const v = await validateBody(req, Del)
  if ('error' in v) return v.error
  // The owner's own reference text, removed at the owner's request — not customer data.
  await deleteKbEntry(businessId, v.data.id)
  return NextResponse.json({ ok: true })
}

export const GET = withBusinessContext('inbox/kb', _GET)
export const PUT = withBusinessContext('inbox/kb', _PUT)
export const DELETE = withBusinessContext('inbox/kb', _DELETE)
