export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { createShare, isSubjectKind, listShares, publicShare, shareUrl, ShareError } from '@/lib/sharing/shares'

// PARITY-9 P1/P2 — the owner's Share action. Business comes from the canon rail (withBusinessContext →
// resolveOwnerBusinessId), never from the request, so another business's item is a 404 in checkSubject.

const NO_STORE = { 'Cache-Control': 'private, no-store' }

async function _GET(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const url = new URL(req.url)
  const kind = url.searchParams.get('kind')
  const id = url.searchParams.get('id') ?? ''
  if (!isSubjectKind(kind)) return NextResponse.json({ error: 'kind must be artifact, conversation or goal' }, { status: 400, headers: NO_STORE })
  try {
    const rows = await listShares(businessId, kind, id)
    return NextResponse.json({ shares: rows.map(r => publicShare(r)) }, { headers: NO_STORE })
  } catch (e) {
    const status = e instanceof ShareError ? e.status : 500
    return NextResponse.json({ error: (e as Error).message }, { status, headers: NO_STORE })
  }
}

const CreateBody = z.object({
  kind: z.string(),
  id: z.string(),
  mode: z.enum(['link']).default('link'),
  role: z.string().nullish(),
  email: z.string().nullish(),
  expires_days: z.number().int().nullish(),
})

async function _POST(req: Request, _ctx: unknown, { businessId, userId }: BusinessContext) {
  const parsed = await validateBody(req, CreateBody)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  if (!isSubjectKind(b.kind)) return NextResponse.json({ error: 'kind must be artifact, conversation or goal' }, { status: 400, headers: NO_STORE })
  try {
    const { share, token } = await createShare({
      businessId, userId, kind: b.kind, subjectId: b.id, mode: b.mode, role: b.role, email: b.email, expiresDays: b.expires_days,
    })
    const url = shareUrl(token)
    // The raw link is returned ONCE, to the owner who made it. It is not stored anywhere.
    return NextResponse.json({ share: publicShare(share), url }, { status: 201, headers: NO_STORE })
  } catch (e) {
    const status = e instanceof ShareError ? e.status : 500
    return NextResponse.json({ error: (e as Error).message }, { status, headers: NO_STORE })
  }
}

export const GET = withBusinessContext('aria/shares', _GET)
export const POST = withBusinessContext('aria/shares', _POST)
