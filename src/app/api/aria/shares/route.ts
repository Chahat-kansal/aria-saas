export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { capabilityAllowed, capabilityOffText } from '@/lib/aria/capabilities'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { createShare, isSubjectKind, listShares, publicShare, shareUrl, ShareError } from '@/lib/sharing/shares'
import { sendShareInvite } from '@/lib/sharing/invite'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional(), kind: z.string().optional() }).passthrough()

// PARITY-9 P1/P2 — the owner's Share action (a view-only link, or a named invite as viewer/commenter). Business comes from the canon rail (withBusinessContext →
// resolveOwnerBusinessId), never from the request, so another business's item is a 404 in checkSubject.

const NO_STORE = { 'Cache-Control': 'private, no-store' }

async function _GET(req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const kind = searchParams.get('kind')
  const id = searchParams.get('id') ?? ''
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
  mode: z.enum(['link', 'invite']).default('link'),
  role: z.string().nullish(),
  email: z.string().nullish(),
  expires_days: z.number().int().nullish(),
})

async function _POST(req: Request, _ctx: unknown, { businessId, userId }: BusinessContext) {
  const parsed = await validateBody(req, CreateBody)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  if (!isSubjectKind(b.kind)) return NextResponse.json({ error: 'kind must be artifact, conversation or goal' }, { status: 400, headers: NO_STORE })
  // PARITY-14+15 P2 — the owner's Share links switch: no NEW links while off (existing links are not revoked by it).
  if (!(await capabilityAllowed(businessId, 'sharing'))) return NextResponse.json({ error: capabilityOffText('sharing'), disabled: true }, { status: 403, headers: NO_STORE })
  try {
    const { share, token, title } = await createShare({
      businessId, userId, kind: b.kind, subjectId: b.id, mode: b.mode, role: b.role, email: b.email, expiresDays: b.expires_days,
    })
    const url = shareUrl(token)
    // P2 — an invite is emailed once (Resend, via the canonical sendEmail). If email is not connected
    // or the send fails, the invite still exists and the owner is told to send the link themselves.
    let email_sent: boolean | null = null
    let email_note: string | null = null
    if (share.mode === 'invite' && share.invitee_email) {
      const r = await sendShareInvite({ businessId, to: share.invitee_email, title, kind: share.subject_kind, role: share.role === 'commenter' ? 'commenter' : 'viewer', url, expiresAt: share.expires_at })
      email_sent = r.sent
      email_note = r.note
    }
    // The raw link is returned ONCE, to the owner who made it. It is not stored anywhere.
    return NextResponse.json({ share: publicShare(share), url, email_sent, email_note }, { status: 201, headers: NO_STORE })
  } catch (e) {
    const status = e instanceof ShareError ? e.status : 500
    return NextResponse.json({ error: (e as Error).message }, { status, headers: NO_STORE })
  }
}

export const GET = withBusinessContext('aria/shares', _GET)
export const POST = withBusinessContext('aria/shares', _POST)
