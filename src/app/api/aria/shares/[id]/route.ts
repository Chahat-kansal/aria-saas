export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { revokeShare, ShareError, isLive } from '@/lib/sharing/shares'

// PARITY-9 P1 — revoke. One tap, immediate: the public page reads revoked_at on every request.
// Scoped to the owner's business — another business's share id is a 404.

const NO_STORE = { 'Cache-Control': 'private, no-store' }

async function _DELETE(_req: Request, ctx: { params: { id: string } }, { businessId, userId }: BusinessContext) {
  try {
    const s = await revokeShare(businessId, userId, String(ctx?.params?.id ?? ''))
    return NextResponse.json({ ok: true, id: s.id, revoked_at: s.revoked_at, live: isLive(s) }, { headers: NO_STORE })
  } catch (e) {
    const status = e instanceof ShareError ? e.status : 500
    return NextResponse.json({ error: (e as Error).message }, { status, headers: NO_STORE })
  }
}

export const DELETE = withBusinessContext('aria/shares/[id]', _DELETE)
