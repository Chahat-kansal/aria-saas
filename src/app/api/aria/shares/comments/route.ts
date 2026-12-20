export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { isSubjectKind, ShareError } from '@/lib/sharing/shares'
import { addOwnerComment, listOwnerComments } from '@/lib/sharing/comments'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional(), kind: z.string().optional() }).passthrough()

// PARITY-9 P4 (O4) — the owner's side of comments on a shared chat, document or goal. Business from the
// canon rail; another business's item is a 404 (checkSubject).

const NO_STORE = { 'Cache-Control': 'private, no-store' }

function fail(e: unknown) {
  return NextResponse.json({ error: (e as Error).message }, { status: e instanceof ShareError ? e.status : 500, headers: NO_STORE })
}

async function _GET(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const kind = searchParams.get('kind')
  if (!isSubjectKind(kind)) return NextResponse.json({ error: 'kind must be artifact, conversation or goal' }, { status: 400, headers: NO_STORE })
  try { return NextResponse.json({ comments: await listOwnerComments(businessId, kind, searchParams.get('id') ?? '') }, { headers: NO_STORE }) }
  catch (e) { return fail(e) }
}

const Body = z.object({ kind: z.string(), id: z.string(), body: z.string() })

async function _POST(req: Request, _ctx: unknown, { businessId, userId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  if (!isSubjectKind(b.kind)) return NextResponse.json({ error: 'kind must be artifact, conversation or goal' }, { status: 400, headers: NO_STORE })
  try { return NextResponse.json({ comment: await addOwnerComment(businessId, userId, b.kind, b.id, b.body) }, { status: 201, headers: NO_STORE }) }
  catch (e) { return fail(e) }
}

export const GET = withBusinessContext('aria/shares/comments', _GET)
export const POST = withBusinessContext('aria/shares/comments', _POST)
