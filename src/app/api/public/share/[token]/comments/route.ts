export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { resolveShare, ShareError } from '@/lib/sharing/shares'
import { addShareComment, listShareComments } from '@/lib/sharing/comments'

// PARITY-9 P4 (O3/O4) — an invited COMMENTER adds a comment. No account: the invite token IS the
// credential (hashed at rest, revocable, expiring). Lives under /api/public/ so the middleware's per-IP
// public rate limit applies. Unknown / revoked / expired → 404; a viewer or public link → 403.

const NO_STORE = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' }
const Body = z.object({ body: z.string() })

async function _POST(req: Request, ctx: { params: { token: string } }) {
  const share = await resolveShare(ctx?.params?.token)
  if (!share) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  try {
    const comment = await addShareComment(share, parsed.data.body)
    return NextResponse.json({ comment, comments: await listShareComments(share) }, { status: 201, headers: NO_STORE })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof ShareError ? e.status : 500, headers: NO_STORE })
  }
}

export const POST = withErrorCapture('public/share/[token]/comments', _POST)
