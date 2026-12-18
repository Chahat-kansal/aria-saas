export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateOptionalBody } from '@/lib/api/validate'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolveMembership } from '@/lib/access/membership'
import { recordDataExport, type ExportKind } from '@/lib/security/export-watch'
import { getBid } from '@/lib/auth/get-bid'

// SCAM-5 — exports built IN THE BROWSER (e.g. Customers → Export CSV) never pass through a server
// route, so the page reports them here. The row count is CLIENT-REPORTED and recorded as such
// (metadata.client_reported = true): it covers the normal path, not someone deliberately skipping
// it. Server-built exports record themselves directly in their own routes.
//
// AUTHZ: the caller must be the owner or an active owner/manager member of THIS business
// (resolveMembership — owner via businesses.user_id, member via pos_users). Anyone else: 403.

const KINDS: ReadonlySet<ExportKind> = new Set(['customers', 'staff'])
const MAX_ROWS = 1_000_000

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authErr } = await supabase.auth.getUser()
  if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateOptionalBody(req, z.object({ business_id: z.unknown(), kind: z.unknown(), row_count: z.unknown(), source: z.unknown() }).passthrough())
  if ('error' in parsed) return parsed.error
  const body = parsed.data as { business_id?: unknown; kind?: unknown; row_count?: unknown; source?: unknown }
  // SCAM-FIX-1 P5 — pages that build a CSV without knowing the business id (staff training audit,
  // POS timesheets) may omit it: the business is then resolved with the canonical getBid (ownership /
  // POS membership verified). resolveMembership below still gates it either way.
  const businessId = typeof body.business_id === 'string' && body.business_id
    ? body.business_id
    : (await getBid(supabase, user.id)) ?? ''
  const kind = String(body.kind ?? '') as ExportKind
  const rowCount = Math.floor(Number(body.row_count))
  if (!businessId || !KINDS.has(kind) || !Number.isFinite(rowCount) || rowCount < 0 || rowCount > MAX_ROWS) {
    return NextResponse.json({ error: 'business_id, kind (customers|staff) and row_count required' }, { status: 400 })
  }

  const membership = await resolveMembership(user.id, businessId)
  if (!membership) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const source = typeof body.source === 'string' && body.source.trim()
    ? body.source.trim().slice(0, 80)
    : `${kind === 'customers' ? 'Customers' : 'Staff'} CSV download`

  const result = await recordDataExport({
    businessId, userId: user.id,
    actor: `${user.email ?? 'An account'}${membership.is_owner ? '' : ` (${membership.role})`}`,
    kind, rowCount, source, request: req, clientReported: true,
  })
  return NextResponse.json({ ok: true, logged: result.logged, flagged: result.flags.length > 0 })
}

export const POST = withErrorCapture('security/export-seen', _POST)
