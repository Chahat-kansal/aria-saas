export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { claimWrites, releaseWrites, writesOf } from '@/lib/decisions/write-claims'
import { waitUntil } from '@vercel/functions'
import { learnFromAnswer } from '@/lib/aria/feedback/settled-rules'
import { CHANGED_SINCE, decisionPrint, readPrint } from '@/lib/decisions/exact'
import { allRows } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { verifyBusinessAccess } from '@/lib/auth/verify-business-access'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { DOMAINS, listOwnerDecisions, toOwnerDecision, isExpired, auditDecisionAction, verifyStepupToken } from '@/lib/owner-app/decisions'
import { recordEvent } from '@/lib/moat/recordEvent'
import { resolveMembership, requireDecisionAction } from '@/lib/access/membership'
import { maskDecisionsForMember, maskDecisionForMember } from '@/lib/access/mask'
import { PATCH as hypothesisPatch } from '@/app/api/aria/hypotheses/[id]/route'
import { executeApprovedConnectorCall } from '@/lib/connectors/broker'
import { OWED_KIND } from '@/lib/payments/owed'
import { refundOnline } from '@/lib/payments/refund'
import { REWARD_WINDOW_KIND, runApprovedRewardWindow } from '@/lib/loyalty/reward-calendar-store'

// OWNER-APP PH-1 — the one read+act route the phone app calls. Method-switched (GET list, POST
// act) per the brief's fn-budget instruction, rather than two separate route files.
//
// Server is authoritative throughout: every read goes through the request-scoped client so RLS's
// existing own_autopilot policy (business_id IN (SELECT id FROM businesses WHERE user_id =
// auth.uid())) enforces tenant scoping on its own, and verifyBusinessAccess (the same helper
// pos/warehouse/replenish and friends already use) is an explicit second check on the write path —
// never trust a client-supplied business_id alone.

// GET /api/owner/decisions?business_id=X&status=waiting&domain=all
async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const business_id = searchParams.get('business_id')
  const status = searchParams.get('status') ?? 'waiting'
  const domain = searchParams.get('domain') ?? 'all'
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const denied = await verifyBusinessAccess(user.id, business_id)
  if (denied) return denied

  // ACCESS-MODEL-1 — RLS already admitted this caller to the rows (owner or linked member).
  // Masking is the SECOND layer: a member sees the row but not the fields their flags forbid.
  const membership = await resolveMembership(user.id, business_id)
  if (!membership) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const decisions = maskDecisionsForMember(
    await listOwnerDecisions(supabase, business_id, { status, domain }),
    membership,
  )

  // Live counts per domain (for the Decisions tab's filter-chip badges) — always counts
  // status='pending' (the brief's 'waiting') regardless of the requested status filter, since the
  // chips show how much is currently awaiting the owner, not how much matches the current view.
  const counts: Record<string, number> = { all: 0, money: 0, people: 0, growth: 0, supply: 0, compliance: 0 }
  const { data: countRows } = await allRows(supabase
    .from('aria_autopilot_actions')
    .select('domain')
    .eq('business_id', business_id)
    .eq('status', 'pending').order('id'))
  for (const r of (countRows ?? []) as Array<{ domain: string | null }>) {
    counts.all++
    if (r.domain && DOMAINS.includes(r.domain as (typeof DOMAINS)[number])) counts[r.domain]++
  }

  return NextResponse.json({ decisions, counts })
}

// POST /api/owner/decisions { business_id, id, action:'approve'|'decline', stepup_token? }
async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({})) as {
    business_id?: string; id?: string; action?: 'approve' | 'decline'; stepup_token?: string; shown?: string; even?: string
  }
  const { business_id, id, action, stepup_token } = body
  if (!business_id || !id || (action !== 'approve' && action !== 'decline')) {
    return NextResponse.json({ error: 'business_id, id, and a valid action are required' }, { status: 400 })
  }

  const denied = await verifyBusinessAccess(user.id, business_id)
  if (denied) return denied

  const { data: row } = await supabase
    .from('aria_autopilot_actions')
    .select('*')
    .eq('id', id).eq('business_id', business_id)
    .maybeSingle()
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  if (row.status !== 'pending' || isExpired({ expires_at: row.expires_at as string | null, status: row.status as string })) {
    return NextResponse.json({ error: 'not_waiting', status: row.status }, { status: 409 })
  }

  // ACCESS-MODEL-1 — THE CAPABILITY GATE, server-side. A manager may act on people/growth/supply/
  // compliance decisions; a MONEY decision is visible to them read-only and any action is rejected
  // here regardless of what the UI showed. Runs BEFORE the status flip, so an out-of-role POST
  // changes nothing. The owner's money step-up below is untouched and still owner-bound.
  const actingMembership = await resolveMembership(user.id, business_id)
  const outOfRole = requireDecisionAction(actingMembership, {
    domain: row.domain as string | null,
    requires_stepup: row.requires_stepup as boolean | null,
  })
  if (outOfRole) return outOfRole

  // S5-2 — a yes is to what was on the screen. A no is a no whatever it says now.
  const shown = action === 'approve' ? readPrint(body.shown) : null
  const changed = (now: Record<string, unknown>) => NextResponse.json({ error: CHANGED_SINCE, changed: true, decision: actingMembership ? maskDecisionForMember(toOwnerDecision(now), actingMembership) : toOwnerDecision(now) }, { status: 409 })
  if (shown && shown !== decisionPrint(row)) return changed(row)

  if (row.requires_stepup && action === 'approve') {
    if (!stepup_token || !verifyStepupToken(stepup_token, user.id)) {
      return NextResponse.json({ error: 'step_up_required' }, { status: 428 })
    }
  }

  // M11P2 — a yes to a price, an order or a roster week another card already had a yes to since. Asked only of a page that can press again (it sends `shown`).
  const writes = shown ? writesOf(row.action_data) : [], claimRef = 'decision:' + id
  if (writes.length) {
    const may = await claimWrites(business_id, { ref: claimRef, who: 'Decisions', made_at: (row.created_at as string | null) ?? null, writes }, body.even)
    if (!may.ok) return NextResponse.json({ error: may.says, already: true, even: may.even }, { status: 409 })
  }

  // MS-MONEY (M93d) — a refund still owed. A yes sends the money, and the card closes only when it went; a no cannot make it not owed.
  if (row.kind === OWED_KIND) {
    if (action === 'decline') return NextResponse.json({ error: 'This money still belongs to the customer, so it stays here until it is refunded.' }, { status: 422 })
    const r = await refundOnline(business_id, 'order', String((row.action_data as { order_id?: string } | null)?.order_id ?? ''), user.id)
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 422 })
    await auditDecisionAction({ business_id, actor_user_id: user.id, decision_id: id, verb: 'approve', before_status: 'pending', after_status: 'executed' })
    await recordEvent({ business_id, entity_type: 'decision', entity_id: id, event_type: 'approved', domain: 'money', amount_cents: Math.round(r.amount * 100), actor: 'owner', payload_summary: { kind: OWED_KIND, domain: 'money', amount_cents: Math.round(r.amount * 100), decided_vs_proposed: false } })
    return NextResponse.json({ decision: { ...toOwnerDecision(row), status: 'executed' }, refund_result: r })
  }

  const before_status = row.status as string
  const after_status = action === 'approve' ? 'approved' : 'rejected'
  const now = new Date().toISOString()

  const { data: updated, error: updateErr } = await supabaseAdmin
    .from('aria_autopilot_actions')
    .update({
      status: after_status,
      resolved_by: user.id,
      resolved_at: now,
      ...(action === 'approve' ? { approved_at: now } : {}),
    })
    .eq('id', id).eq('business_id', business_id).eq('status', 'pending') // re-check status atomically against a double-submit
    .select('*')
    .maybeSingle()

  if ((updateErr || !updated) && writes.length) await releaseWrites(business_id, claimRef)
  if (updateErr || !updated) return NextResponse.json({ error: 'not_waiting', status: row.status }, { status: 409 })

  // Changed between the two statements above: put it back to waiting, as it was found, and ask again. Nothing has been carried out yet.
  if (shown && shown !== decisionPrint(updated)) {
    const { error: backErr } = await supabaseAdmin.from('aria_autopilot_actions').update({ status: 'pending', resolved_by: null, resolved_at: null, approved_at: null }).eq('id', id).eq('business_id', business_id).eq('status', 'approved')
    if (writes.length) await releaseWrites(business_id, claimRef)
    if (backErr) console.error('[decisions] a changed decision was not put back to waiting:', backErr.message)
    return changed({ ...updated, status: 'pending' })
  }

  await auditDecisionAction({
    business_id, actor_user_id: user.id, decision_id: id,
    verb: action, before_status, after_status,
  })
  waitUntil(learnFromAnswer(business_id)) // M87

  // OWNER-APP PH-2, Part B — the outcome/event spine. latency_seconds is a real, computed figure
  // (resolved_at - created_at on the same row, both already-real timestamps), never invented.
  // decided_vs_proposed is always false this sprint — there's no mechanism yet letting the owner
  // edit amount/kind before approving (a straight accept/decline), so recording anything else
  // would be a fabricated signal, not a real one.
  const latencySeconds = Math.round((new Date(now).getTime() - new Date(row.created_at as string).getTime()) / 1000)
  await recordEvent({
    business_id,
    entity_type: 'decision',
    entity_id: id,
    event_type: action === 'approve' ? 'approved' : 'declined',
    domain: (row.domain as string) ?? null,
    amount_cents: (row.amount_cents as number) ?? null,
    actor: 'owner',
    payload_summary: {
      kind: (row.kind as string) ?? (row.action_type as string) ?? undefined,
      domain: (row.domain as string) ?? null,
      amount_cents: (row.amount_cents as number) ?? null,
      decided_vs_proposed: false,
      latency_seconds: latencySeconds,
    },
  })

  // BRAIN-LOOP-1 — if this decision was a surfaced HYPOTHESIS, resolve it through the EXISTING
  // acceptance path (PATCH /api/aria/hypotheses/[id]) rather than a second handler. That route
  // creates the aria_actions row and fires onActionApproved() for the baseline snapshot — the step
  // that finally gives runOutcomeChecks() something to measure. Calling the route in-process is the
  // same pattern owner/ask uses for the Aria brain; cookies are forwarded so it authenticates the
  // same owner and applies its own checks. Fire-and-forget: the owner's decision is already
  // recorded above and must not fail if the hypothesis bridge does.
  const hypothesisId = (row.action_data as Record<string, unknown> | null)?.hypothesis_id as string | undefined
  if (hypothesisId) {
    void (async () => {
      try {
        const patchReq = new Request(new URL('/api/aria/hypotheses/' + hypothesisId, req.url).toString(), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', cookie: req.headers.get('cookie') ?? '' },
          body: JSON.stringify(
            action === 'approve'
              ? { status: 'accepted' }
              : { status: 'rejected', rejection_reason: 'Declined by owner from the Decisions queue' },
          ),
        })
        await hypothesisPatch(patchReq, { params: { id: hypothesisId } })
      } catch (e) { console.error('[decisions] hypothesis bridge failed (non-fatal):', (e as Error).message) }
    })()
  }

  // EXECUTE HOOK: <kind> — approving here only flips status + audits. Actually paying/publishing/
  // dispatching per decision `kind` (supplier_bills, pay_run, roster_publish, leave_request,
  // reel_schedule, winback_campaign, purchase_order, food_safety_signoff, ...) is wired in later,
  // per-kind sprints (post PH-1). This is the seam those sprints hook into.

  // PARITY-11 P2 — the first per-kind EXECUTE HOOK: a connector proposal (send an email, add an
  // event, draft a Xero invoice, a read set to "Ask each time") is carried out by the connector broker
  // now that the owner approved it. The broker re-checks connection + permission at this moment and
  // records 'executed' or the failure on the row. Any other kind: returns null, nothing happens.
  // Additive response field only (connector_result); existing readers are unaffected.
  let connector_result: { status: string; message?: string; data?: unknown } | undefined
  if (action === 'approve' && (updated.kind === 'connector_write' || updated.kind === 'connector_read')) {
    try {
      const r = await executeApprovedConnectorCall(business_id, id, user.id)
      if (r) connector_result = r.status === 'ok' ? { status: 'done', data: r.data } : { status: r.status, message: r.message }
    } catch (e) {
      console.error('[decisions] connector execute failed:', (e as Error).message)
      connector_result = { status: 'error', message: 'Approved, but Aria could not reach the service. Nothing was sent.' }
    }
  }

  // STEAL-1 P2 — an approved reward window goes on the customer offers page for its two hours.
  // Additive response field only, like connector_result above.
  const reward_window_result = action === 'approve' && updated.kind === REWARD_WINDOW_KIND
    ? await runApprovedRewardWindow(business_id, id) : null

  return NextResponse.json({
    decision: actingMembership ? maskDecisionForMember(toOwnerDecision(updated), actingMembership) : toOwnerDecision(updated),
    ...(connector_result ? { connector_result } : {}),
    ...(reward_window_result ? { reward_window_result } : {}),
  })
}

export const GET = withErrorCapture('owner/decisions', _GET)
export const POST = withErrorCapture('owner/decisions', _POST)
