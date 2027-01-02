export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { notifyOwnerBatch, pushToDevices } from '@/lib/push/notifyOwner'
import { heldSince, markTold, weigh, type Weight } from '@/lib/push/allowance'

// OWNER-APP PH-4 — the decision_waiting emit point, implemented as a daily SWEEP.
//
// WHY A SWEEP AND NOT A DIRECT CALL AT CREATION (stated plainly, this is a real trade-off):
// there is no single choke point where a decision becomes 'waiting'. ~30 different agent files
// insert into aria_autopilot_actions directly (inventory, compliance, reputation_defence, bas,
// clv, ...) — the same structural reality PH-2 disclosed for recordEvent's 'proposed' events.
// Rather than touch 30 files (and still miss the 31st written next month), this sweep catches
// EVERY creation path by construction, whoever wrote it.
//
// THE COST, HONESTLY: push latency is up to ~24h, because RULE 4 caps crons at DAILY (sub-daily
// schedules silently break Vercel Pro deploys — a documented incident in this repo). A decision
// created just after the sweep waits until tomorrow's run to buzz. This is a deliberate,
// constraint-driven choice, NOT "real-time push" — do not describe it as such. The in-app Today
// badge remains the immediate signal (push is additive, never the only path to a decision, exactly
// as the brief requires). Real-time-at-creation would need agents to call notifyOwner directly at
// their own insert sites — tracked as future work, not silently claimed here.
//
// COALESCE: this is also the natural home for the brief's grouping rule — a cron run that finds N
// new waiting decisions sends ONE grouped push ("N decisions need you") via notifyOwnerBatch,
// while still writing one ledger row per decision so each keeps its permanent dedupe slot.
//
// BACKLOG GUARD: bounded to decisions created in the last 25h (slight overlap with the daily
// cadence so nothing falls through a gap). Without this, the first run would buzz "350 decisions
// need you" from the pre-existing agent backlog — technically correct, practically the exact
// over-notification failure this sprint exists to prevent.
const LOOKBACK_HOURS = 25

async function _GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  const since = new Date(Date.now() - LOOKBACK_HOURS * 3600_000).toISOString()

  // Only decisions still genuinely waiting, created recently, that have NOT already been notified
  // (the owner_notifications ledger is the source of truth for "already buzzed").
  const { data: candidates } = await supabaseAdmin
    .from('aria_autopilot_actions')
    .select('id, business_id, title, domain, kind, action_type, category, priority')
    .eq('status', 'pending')
    .gte('created_at', since)
    .limit(500)

  const rows = (candidates ?? []) as Array<{ id: string; business_id: string; title: string | null; domain: string | null; kind?: string | null; action_type?: string | null; category?: string | null; priority?: string | null }>
  if (rows.length === 0) return NextResponse.json({ ok: true, candidates: 0, businesses_notified: 0, held_told: await tellHeld() })

  const { data: alreadyNotified } = await supabaseAdmin
    .from('owner_notifications')
    .select('subject_id')
    .eq('subject_type', 'decision')
    .eq('reason', 'decision_waiting')
    .in('subject_id', rows.map(r => r.id))
  const notifiedIds = new Set(((alreadyNotified ?? []) as Array<{ subject_id: string }>).map(r => r.subject_id))

  // Group the un-notified ones per business — each business gets at most ONE interruption per run.
  const byBusiness = new Map<string, Array<{ subject_id: string; title: string; weight: Weight }>>()
  for (const r of rows) {
    if (notifiedIds.has(r.id)) continue
    const list = byBusiness.get(r.business_id) ?? []
    list.push({ subject_id: r.id, title: r.title ?? 'A decision needs you', weight: weigh(r) })
    byBusiness.set(r.business_id, list)
  }

  let businessesNotified = 0
  for (const [business_id, subjects] of byBusiness) {
    const { data: biz } = await supabaseAdmin.from('businesses').select('slug').eq('id', business_id).maybeSingle()
    const slug = (biz?.slug as string) ?? ''
    subjects.sort((a, b) => RANK[a.weight] - RANK[b.weight]) // V12 — the most important one speaks for the group
    await notifyOwnerBatch(business_id, subjects, {
      weight: subjects[0].weight,
      subject_type: 'decision',
      reason: 'decision_waiting',
      urlFor: id => '/owner/' + slug + '/decisions?open=' + id,
      groupedUrl: '/owner/' + slug + '/decisions',
    })
    businessesNotified++
  }

  return NextResponse.json({ ok: true, candidates: rows.length, businesses_notified: businessesNotified, held_told: await tellHeld() })
}

const RANK: Record<Weight, number> = { always: 0, high: 1, normal: 2, low: 3 }
/** V12 — an owner with no morning brief set up hears once a day, in one message, about what was held. */
async function tellHeld(): Promise<number> {
  const { data, error } = await supabaseAdmin.from('owner_notifications').select('business_id').eq('delivered', false).gte('sent_at', new Date(Date.now() - LOOKBACK_HOURS * 3600_000).toISOString()).limit(1000)
  if (error) { console.error('[decision-notify-sweep] held messages not read:', error.message); return 0 }
  const shops = [...new Set((data ?? []).map(r => r.business_id as string))]
  if (!shops.length) return 0
  const [brief, phones] = await Promise.all([
    supabaseAdmin.from('agent_settings').select('business_id').eq('agent_type', 'owner_channels').in('business_id', shops.slice(0, 200)),
    supabaseAdmin.from('push_subscriptions').select('business_id').eq('disabled', false).in('business_id', shops.slice(0, 200)),
  ])
  if (brief.error || phones.error) { console.error('[decision-notify-sweep] held messages not told:', (brief.error ?? phones.error)!.message); return 0 }
  const has = new Set((brief.data ?? []).map(r => r.business_id as string)), phone = new Set((phones.data ?? []).map(r => r.business_id as string))
  let told = 0
  for (const bid of shops) {
    if (has.has(bid) || !phone.has(bid)) continue
    try {
      const held = await heldSince(bid)
      if (!held.length) continue
      const { data: biz, error: bizErr } = await supabaseAdmin.from('businesses').select('slug').eq('id', bid).maybeSingle()
      if (bizErr) throw new Error(bizErr.message)
      const r = await pushToDevices(bid, { title: held.length === 1 ? held[0].title : `${held.length} things waited today`, body: held.length === 1 ? 'Held so your phone stayed quiet. Tap to look at it.' : held.slice(0, 3).map(h => h.title).join('. '), url: '/owner/' + ((biz?.slug as string) ?? '') + '/decisions', tag: 'held:' + bid })
      if (r.status === 'sent' && r.delivered > 0) { await markTold(held.map(h => h.id)); told++ }
    } catch (e) { console.error('[decision-notify-sweep] held messages not told:', (e as Error).message) }
  }
  return told
}

export const GET = withErrorCapture('cron/decision-notify-sweep', _GET)
