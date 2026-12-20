export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import {
  describeAudit, describeActivityLog, mergeFeed,
  type AuditRow, type ActivityLogRow, type ActivityCategory,
} from '@/lib/security/activity-feed'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ category: z.string().optional(), limit: z.string().optional() }).passthrough()

// SCAM-4 — the owner's readable activity log. OWNER-ONLY: withBusinessContext resolves only a
// business whose businesses.user_id is the caller (resolveOwnerBusinessId); a manager gets 400.
// Reads the two EXISTING stores (audit_logs, activity_log) with supabaseAdmin, always filtered to
// that one business_id. Read-only — this route writes nothing.

const CATEGORIES: ReadonlySet<ActivityCategory> = new Set(['sign_in', 'export', 'view', 'change', 'security_alert', 'operations'])

async function _GET(req: Request, _ctx: unknown, { userId, businessId }: BusinessContext) {
  const url = new URL(req.url)
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const limit = Math.min(Math.max(Number(searchParams.get('limit')) || 200, 1), 500)
  const cat = searchParams.get('category')
  const category = cat && CATEGORIES.has(cat as ActivityCategory) ? (cat as ActivityCategory) : null

  const [auditRes, opsRes, teamRes] = await Promise.all([
    supabaseAdmin.from('audit_logs')
      .select('id, user_id, action, resource_type, resource_id, ip_address, user_agent, metadata, created_at')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false })
      .limit(limit),
    category && category !== 'operations'
      ? Promise.resolve({ data: [] as ActivityLogRow[], error: null })
      : supabaseAdmin.from('activity_log')
        .select('id, action_type, description, metadata, created_at')
        .eq('business_id', businessId)
        .order('created_at', { ascending: false })
        .limit(limit),
    supabaseAdmin.from('pos_users')
      .select('auth_user_id, display_name, name, role')
      .eq('business_id', businessId)
      .not('auth_user_id', 'is', null),
  ])

  if (auditRes.error) return NextResponse.json({ error: auditRes.error.message }, { status: 500 })
  if (opsRes.error) return NextResponse.json({ error: opsRes.error.message }, { status: 500 })
  if (teamRes.error) console.error('[security/activity] team read failed', teamRes.error.message)

  const team = new Map<string, string>()
  for (const t of teamRes.data ?? []) {
    const label = String(t.display_name ?? t.name ?? '').trim()
    if (t.auth_user_id && label) team.set(String(t.auth_user_id), t.role ? `${label} (${t.role})` : label)
  }

  const audit = ((auditRes.data ?? []) as AuditRow[]).map(r => describeAudit(r, userId, team))
  const ops = ((opsRes.data ?? []) as ActivityLogRow[]).map(describeActivityLog)
  let items = mergeFeed(audit, ops, limit)
  if (category) items = items.filter(i => i.category === category)

  return NextResponse.json({ items, flagged: items.filter(i => i.flagged).length })
}

export const GET = withBusinessContext('security/activity', _GET)
