export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logAuditEvent } from '@/lib/audit'
import { createDecision } from '@/lib/decisions/createDecision'
import { processSighting, type Sighting } from '@/lib/security/sign-in-watch'

// SCAM-3 — the dashboard beacon lands here once per browser session. WATCH-AND-WARN ONLY: it
// records the sighting and, for a new device/region, raises ONE "Was this you?" card to the owner.
// It never locks, signs out, or blocks — the response is always 200 for an authenticated owner.
//
// OWNER-ONLY: withBusinessContext resolves via resolveOwnerBusinessId, which returns only a
// business whose businesses.user_id is this user. A member (manager) gets 400 "No business" and is
// never recorded — this watches the OWNER's own account.

export const SIGN_IN_ALERT_KIND = 'security_new_sign_in'

async function _POST(req: Request, _ctx: unknown, { userId, businessId }: BusinessContext) {
  const { data: biz, error: bizErr } = await supabaseAdmin
    .from('businesses').select('timezone').eq('id', businessId).maybeSingle()
  if (bizErr) console.error('[security/session-seen] business tz read failed', bizErr.message)

  const result = await processSighting(
    { userId, userAgent: req.headers.get('user-agent'), headers: req.headers, timezone: (biz?.timezone as string) ?? null },
    {
      async loadHistory(uid, sinceIso) {
        const { data, error } = await supabaseAdmin
          .from('audit_logs')
          .select('metadata, created_at')
          .eq('user_id', uid)
          .eq('action', 'auth.session_seen')
          .gte('created_at', sinceIso)
          .order('created_at', { ascending: false })
          .limit(500)
        if (error) return { rows: [], error: error.message }
        const rows = (data ?? []).map(r => {
          const m = (r.metadata ?? {}) as Record<string, unknown>
          return {
            device_key: String(m.device_key ?? ''),
            location_key: (m.location_key as string | null) ?? null,
            created_at: r.created_at as string,
          } satisfies Sighting & { created_at: string }
        }).filter(r => r.device_key)
        return { rows, error: null }
      },
      async recordSighting(row) {
        return logAuditEvent(supabaseAdmin, {
          businessId, userId, action: 'auth.session_seen', resourceType: 'account', resourceId: userId,
          request: req,
          metadata: {
            device_key: row.device_key, location_key: row.location_key, verdict: row.verdict,
            device: row.device, geo: row.geo,
          },
        })
      },
      async createAlert(copy, payload) {
        const id = await createDecision({
          business_id: businessId,
          domain: 'compliance',
          kind: SIGN_IN_ALERT_KIND,
          title: copy.title,
          subtitle: copy.subtitle,
          aria_reason: copy.reason,
          payload,
          priority: 'urgent',
          // "Yes, it was me" needs the owner's password again — a stolen session alone cannot
          // dismiss its own alert, and a manager can never clear it (requireDecisionAction).
          requires_stepup: true,
          category: 'security',
          agent_type: 'sign_in_watch',
          // Not a proposal: emitting 'proposed' would poison the proposed→resolved moat delta.
          emit: false,
          notify: true,
        })
        if (id) {
          await logAuditEvent(supabaseAdmin, {
            businessId, userId, action: 'security.new_sign_in_alert', resourceType: 'decision', resourceId: id,
            request: req, metadata: payload,
          })
        }
        return id
      },
    },
  )

  return NextResponse.json({ ok: true, verdict: result.verdict, alerted: result.alert_id !== null })
}

export const POST = withBusinessContext('security/session-seen', _POST)
