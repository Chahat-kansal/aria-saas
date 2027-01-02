export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { applyPolicyToPending } from '@/lib/aria/proactive/rules-store'
import { loadPrefs, savePrefs, deliverToOwner, inQuietHours } from '@/lib/aria/proactive/channels'
import { todaysBrief, shortBrief, buildWeeklyRecap } from '@/lib/aria/proactive/recap'
import { venueClock } from '@/lib/aria/proactive/schedule'
import { sendApproveLinks } from '@/lib/decisions/send-links'
import { needsSignIn } from '@/lib/decisions/link-rule'
import { heldSince, heldText, markTold, weigh, type Weight } from '@/lib/push/allowance'
import { runKey } from '@/lib/aria/proactive/run-key'
import { checkConditionAlerts } from '@/lib/aria/intelligence/alerts'
import { runInboxFlowsTick } from '@/lib/inbox/flow-runner'

/**
 * PARITY-12 P3 — THE PROACTIVE TICK. Runs from every hourly dispatcher (no new vercel.json cron: 23 stay 23).
 *
 *   1 · POLICY  — apply each business's confirmed standing rules + live scoped approvals to waiting decisions.
 *   2 · NUDGES  — decisions waiting in the last 25h that have not buzzed yet → ONE grouped message per business,
 *                 on the channels the owner opted into. Informational cards (observations) never nudge.
 *   3 · BRIEF   — at the owner's brief hour (venue clock), today's batch brief, if one was generated.
 *   4 · RECAP   — on the owner's recap day + hour, the weekly recap (text; audio is played in the app).
 *
 * WHO IS IN SCOPE: steps 2–4 run ONLY for businesses whose owner saved Rules & alerts (an 'owner_channels'
 * row). A new SMS, email or WhatsApp to an owner who never asked for one is customer contact — it is opt-in.
 * Everyone else keeps exactly today's behaviour (the h06 decision-notify-sweep push). Step 1 runs only where
 * a rule or approval exists. Quiet hours: a held message is NOT claimed, so the next tick after the window
 * delivers it — nothing is dropped and nothing goes at 2am.
 */
const RANK: Record<Weight, number> = { always: 0, high: 1, normal: 2, low: 3 }
const INFORMATIONAL_KINDS = new Set(['brain_observation', 'aeo_profile_gaps'])

async function _GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const now = new Date()
  const report = { policy: 0, watchers: 0, inbox_flows: 0, nudged: 0, links: 0, held_quiet: 0, briefs: 0, recaps: 0, errors: [] as string[] }

  // ── 1 · policy ──────────────────────────────────────────────────────────────────────────────────
  const [{ data: ruleBiz, error: rErr }, { data: grantBiz, error: gErr }] = await Promise.all([
    supabaseAdmin.from('aria_standing_rules').select('business_id').eq('status', 'active'),
    supabaseAdmin.from('aria_approval_grants').select('business_id').is('revoked_at', null).gt('expires_at', now.toISOString()),
  ])
  if (rErr) report.errors.push('rules: ' + rErr.message)
  if (gErr) report.errors.push('grants: ' + gErr.message)
  for (const bid of new Set([...(ruleBiz ?? []), ...(grantBiz ?? [])].map(r => r.business_id as string))) {
    try { const r = await applyPolicyToPending(bid, now); report.policy += r.blocked + r.held + r.approved_by_grant; report.errors.push(...r.errors) }
    catch (e) { report.errors.push('policy ' + bid + ': ' + (e as Error).message) }
  }

  // ── 1b · watchers (OTHER-AI-45 P2) — condition alerts checked EVERY HOUR, so "tell me when oat milk drops
  // below par" is heard within the hour, not at the next daily sweep (h08). Same checker, same 4h debounce.
  const { data: watchBiz, error: wErr0 } = await supabaseAdmin.from('aria_condition_alerts').select('business_id').eq('is_active', true)
  if (wErr0) report.errors.push('watchers: ' + wErr0.message)
  for (const bid of new Set((watchBiz ?? []).map(r => r.business_id as string))) {
    try { report.watchers += await checkConditionAlerts(bid) }
    catch (e) { report.errors.push('watchers ' + bid + ': ' + (e as Error).message) }
  }

  // ── 1c · inbox automations (INBOX-1 P4) — waits resuming, schedules on the venue clock, and reactions to
  // new sales / bookings / low stock, read from the ledger AFTER the fact (never in the sale path).
  try {
    const ib = await runInboxFlowsTick(now)
    report.inbox_flows = ib.steps
    report.errors.push(...ib.errors)
  } catch (e) { report.errors.push('inbox flows: ' + (e as Error).message) }

  // ── opted-in owners ─────────────────────────────────────────────────────────────────────────────
  const { data: optedIn, error: oErr } = await supabaseAdmin.from('agent_settings').select('business_id').eq('agent_type', 'owner_channels')
  if (oErr) { report.errors.push('prefs: ' + oErr.message); return NextResponse.json({ ok: false, ...report }) }

  for (const { business_id: bid } of (optedIn ?? []) as Array<{ business_id: string }>) {
    try {
      const prefs = await loadPrefs(bid)
      const { data: biz, error: bErr } = await supabaseAdmin.from('businesses').select('slug, timezone, name').eq('id', bid).maybeSingle()
      if (bErr || !biz) { report.errors.push('biz ' + bid + ': ' + (bErr?.message ?? 'missing')); continue }
      const tz = (biz.timezone as string | null) ?? null
      const slug = (biz.slug as string) ?? ''
      const clock = venueClock(tz, now)
      const quiet = inQuietHours(prefs.quiet, tz, now)

      // ── 1d · M188: a link for each thing that may be approved without signing in, when the owner has asked for them.
      const linked = prefs.approve_links.on && !quiet ? await sendApproveLinks(bid, now).catch((e: Error) => { report.errors.push('links ' + bid + ': ' + e.message); return new Set<string>() }) : new Set<string>()
      report.links += linked.size

      // ── 2 · nudges ──
      if (prefs.nudges.on && !quiet) {
        const since = new Date(now.getTime() - 25 * 3_600_000).toISOString()
        const { data: waiting, error: wErr } = await supabaseAdmin.from('aria_autopilot_actions')
          .select('id, title, description, domain, kind, action_type, category, priority, created_at, action_data, amount_cents, requires_stepup').eq('business_id', bid).eq('status', 'pending').gte('created_at', since).limit(100)
        if (wErr) report.errors.push('waiting ' + bid + ': ' + wErr.message)
        const rows = ((waiting ?? []) as Array<Record<string, unknown>>).filter(r => !INFORMATIONAL_KINDS.has(String(r.kind ?? '')))
        if (rows.length) {
          const { data: sent, error: sErr } = await supabaseAdmin.from('owner_notifications').select('subject_id')
            .eq('subject_type', 'decision').eq('reason', 'decision_waiting').in('subject_id', rows.map(r => r.id as string))
          if (sErr) report.errors.push('ledger ' + bid + ': ' + sErr.message)
          const done = new Set((sent ?? []).map(x => x.subject_id as string))
          // V12 — most important first, so a grouped message opens with it and takes its weight.
          const fresh = sErr ? [] : rows.filter(r => !done.has(r.id as string) && !linked.has(r.id as string)).map(r => ({ r, w: RANK[weigh(r)] })).sort((a, b) => a.w - b.w).map(x => x.r)
          if (fresh.length) {
            const first = fresh[0]
            const single = fresh.length === 1
            // Approve-by-text only for a single decision that is not money and needs no step-up (R1).
            const approvable = single && !needsSignIn(first)
            const amount = typeof first.amount_cents === 'number' ? ' ($' + (Number(first.amount_cents) / 100).toFixed(2) + ')' : ''
            const title = single ? String(first.title ?? 'A decision needs you') : fresh.length + ' decisions need you'
            const r = await deliverToOwner({
              businessId: bid, kind: 'nudge', weight: weigh(first), subjectKey: first.id as string, subjectType: 'decision', reason: 'decision_waiting',
              title, body: single ? title + amount + '\nOpen Aria to look at it.' : fresh.map(x => '• ' + String(x.title ?? 'Decision')).join('\n'),
              short: 'Aria: ' + title + (single ? amount : '') + '.' + (approvable ? '' : ' Open Aria to review.'),
              url: '/owner/' + slug + '/decisions' + (single ? '?open=' + first.id : ''), approvableDecisionId: approvable ? first.id as string : null,
            }, { now })
            if (r.held_quiet) report.held_quiet++
            else if (!r.deduped) {
              report.nudged++
              // The rest of the group keep their own permanent "already buzzed" slot, silently.
              if (fresh.length > 1) {
                const { error: cErr } = await supabaseAdmin.from('owner_notifications').insert(fresh.slice(1).map(x => ({
                  business_id: bid, subject_type: 'decision', subject_id: x.id, reason: 'decision_waiting', title: String(x.title ?? 'Decision'), body: 'Included in a grouped message.', delivered: false,
                })))
                if (cErr && !/duplicate/i.test(cErr.message)) report.errors.push('group claim ' + bid + ': ' + cErr.message)
              }
            }
          }
        }
      }

      // ── 3 · morning brief ──
      if (prefs.brief.on && Math.floor(clock.minutes / 60) >= prefs.brief.hour && prefs.last.brief_date !== clock.date) {
        const brief = await todaysBrief(bid, tz, now)
        if (brief) {
          // V12 — what was held since yesterday, most important first.
          const held = await heldSince(bid, now).catch((e: Error) => { report.errors.push('held ' + bid + ': ' + e.message); return [] }), also = heldText(held)
          const r = await deliverToOwner({
            businessId: bid, kind: 'brief', subjectKey: runKey('brief', bid, clock.date), subjectType: 'job', reason: 'job_done',
            title: 'Your morning brief', body: [also, brief.content].filter(Boolean).join('\n\n'), short: 'Aria: ' + shortBrief(brief.content) + (held.length ? ` ${held.length} more waiting in Decisions.` : ''), url: '/owner/' + slug,
          }, { now })
          if (!r.held_quiet) {
            if (!r.deduped) await markTold(held.map(h => h.id))
            const latest = await loadPrefs(bid)
            latest.last.brief_date = clock.date
            await savePrefs(bid, latest)
            report.briefs++
          }
        }
      }

      // ── 4 · weekly recap ──
      if (prefs.recap.on && clock.weekday === prefs.recap.weekday && Math.floor(clock.minutes / 60) >= prefs.recap.hour && prefs.last.recap_date !== clock.date) {
        const recap = await buildWeeklyRecap(bid, now)
        const r = await deliverToOwner({
          businessId: bid, kind: 'recap', subjectKey: runKey('recap', bid, clock.date), subjectType: 'job', reason: 'job_done',
          title: 'Your week, from Aria', body: recap.text + '\n\nListen to it in Rules & alerts.', short: 'Aria: ' + recap.text.slice(0, 280),
          url: '/owner/' + slug + '/autopilot#recap',
        }, { now })
        if (!r.held_quiet) {
          const latest = await loadPrefs(bid)
          latest.last.recap_date = clock.date
          await savePrefs(bid, latest)
          report.recaps++
        }
      }
    } catch (e) {
      report.errors.push('owner ' + bid + ': ' + (e as Error).message)
    }
  }

  if (report.errors.length) console.error('[cron/proactive-tick] errors:', report.errors.slice(0, 10))
  return NextResponse.json({ ok: report.errors.length === 0, ...report })
}

export const GET = withErrorCapture('cron/proactive-tick', _GET)
