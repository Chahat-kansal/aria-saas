export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { sendSMS } from '@/lib/clicksend'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { logTeamUse, routeGate } from '@/lib/staff/team-actor'
import { syncNotices } from '@/lib/staff/notices-store'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { summariseRoster } from '@/lib/staff/roster'
import { shiftNoticeParts, shiftSmsText } from '@/lib/staff/roster-notify'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import type { ShiftEntry } from '@/lib/staff/roster'
import { removedShifts, usableShifts } from '@/lib/staff/roster-shape'
import { carryAnswers, peopleToTell, toldKey } from '@/lib/staff/shift-answers'
import { mondayOf } from '@/lib/staff/schedule-week'
import { readWeek, saveWeek, type SaveWeekResult } from '@/lib/staff/roster-store'
import { checkSite } from '@/lib/staff/sites'
import { checkWeek, stopped } from '@/lib/staff/roster-check-load'
import { loadTeamRules } from '@/lib/staff/team-rules'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — the week being published and its shifts. The handler keeps its own messages.
const PublishRosterBody = z.object({
  week_start: z.string().nullish(),
  shifts: z.array(z.unknown()).nullish(),
  /** TEAM-3 — the site this week is for, when there is more than one. */
  outlet_id: z.string().nullish(),
  /** TEAM-1 — true = tell everyone again. Omitted = only people whose shifts are new or moved since they were last told. */
  notify_all: z.boolean().nullish(),
}).passthrough()

async function sendShiftSMS(to: string, message: string): Promise<boolean> {
  const result = await sendSMS(to, message)
  return result.ok
}

async function sendShiftEmail(to: string, staffName: string, bizName: string, weekStart: string, shifts: ShiftEntry[], timezone: string): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY ?? ''
  if (!apiKey) return false
  const shiftLines = [...shifts].sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime())
    .map(s => {
      // REPAIR-6 P7 — venue-zone day and times (were the server's day and the instant's UTC hours).
      const p = shiftNoticeParts(s, timezone, 'long')
      return `<li>${p.day}: ${p.start}–${p.end}${s.role ? ` (${s.role})` : ''}${s.area_name ? ` @ ${s.area_name}` : ''}</li>`
    }).join('')
  const html = `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;"><h2 style="color:#2D5240;">Hi ${staffName},</h2><p>Your roster for <strong>${weekStart}</strong> has been published by ${bizName}.</p><ul style="line-height:2;">${shiftLines}</ul><p style="color:#666;font-size:13px;">Contact your manager for any questions.</p></div>`
  // LIVE-REPAIR-4 — a thrown fetch must not abort the loop after the roster is saved.
  let r: Response
  try {
    r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Aria OS <aria@ariaos.site>', to: [to], subject: `Your roster for ${weekStart} — ${bizName}`, html }),
    })
  } catch (e) {
    console.warn('[roster/publish] email send failed:', e instanceof Error ? e.message : String(e))
    return false
  }
  return r.ok
}

async function _POST(req: Request) {
  // TEAM-3 — the owner as before, or a staff member the owner has let edit roster (team-actor.ts).
  const g = await routeGate('edit_roster')
  if ('denied' in g) return g.denied
  const { db: supabase, user, bid, actor } = g

  const parsed = await validateBody(req, PublishRosterBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const weekStart = String(body.week_start ?? '')
  if (!weekStart) return NextResponse.json({ error: 'week_start required' }, { status: 400 })

  { const refused = await logTeamUse(actor, 'edit_roster', `Published the roster for the week of ${weekStart}`, { type: 'pos_rosters' }); if (refused) return refused }
  const site = await checkSite(bid, body.outlet_id)
  if (site === undefined) return NextResponse.json({ error: 'That site is not one of yours.' }, { status: 404 })
  const { data: biz } = await supabase.from('businesses').select('name').eq('id', bid).maybeSingle()
  const bizName = (biz as { name?: string } | null)?.name ?? 'Your employer'
  const venueTz = await resolveBusinessTimezone(bid)
  // ROSTER-ONE — staff are told only about shifts they can open: the stored shape, or a 400.
  const { shifts, skipped } = usableShifts(body.shifts, venueTz)
  if (skipped) return NextResponse.json({ error: `${skipped} of these shifts have no person or no valid start and end time. Fix them, then publish.` }, { status: 400 })
  const summary = summariseRoster(shifts, { timezone: venueTz })

  // TEAM-3 — a stop the owner switched on themselves (Staff, Roster rules). With none on, nothing here refuses a publish.
  try {
    const rules = await loadTeamRules(bid)
    if (rules.block_lapsed || rules.block_rest || rules.block_over_38 || rules.block_training) {
      const no = stopped((await checkWeek(bid, weekStart, shifts, site)).breaches, rules)
      if (no.length) return NextResponse.json({ error: `Not published, because of your own roster rules. ${no.map(b => b.text).join(' ')} Change the shift, or switch the rule off in Roster rules.`, stops: no.map(b => b.text) }, { status: 409 })
    }
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'The roster could not be checked.' }, { status: 500 }) }

  // LIVE-REPAIR-4 C1 — a roster that was not saved must not be announced to staff.
  // TEAM-1 — publishing a small change texted the whole team again. Who needs telling is worked out from what each person was last told.
  const tell = new Set<string>(), removed: Array<{ staff_id: string; name: string; day: string }> = []
  let saved: SaveWeekResult
  try {
    const before = await readWeek(supabase, bid, mondayOf(weekStart), venueTz, site)
    for (const id of body.notify_all ? new Set(shifts.map(s => s.staff_member_id)) : peopleToTell(carryAnswers(before.shifts, shifts, { wasPublished: before.published, at: '' }))) tell.add(id)
    saved = await saveWeek(supabase, {
      stamp: s => ({ ...s, told: toldKey(s) }),
      businessId: bid, weekStart, timezone: venueTz, shifts, totalHours: summary.total_hours, totalCostCents: summary.total_cost_cents, status: 'published', outletId: site, replace: true,
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not read the roster' }, { status: 500 })
  }
  if (!saved.ok) return NextResponse.json({ error: 'error' in saved ? saved.error : 'The roster could not be saved.' }, { status: 500 })
  // Someone whose shift was taken away sees it in the staff app. The text message wording has no line for that, so the owner is told who.
  const stillOn = new Set(shifts.map(s => s.staff_member_id + s.start_time))
  for (const g of removedShifts(saved.roster?.shifts)) {
    const { staff, name, from } = g.removed_shift
    if (!stillOn.has(staff + from) && Date.parse(from.slice(0, 10)) >= Date.now() - 86_400_000) removed.push({ staff_id: staff, name, day: shiftNoticeParts({ start_time: from, end_time: g.removed_shift.to }, venueTz, 'short').day })
  }

  const shiftsByStaff = new Map<string, ShiftEntry[]>()
  for (const s of shifts) {
    if (!shiftsByStaff.has(s.staff_member_id)) shiftsByStaff.set(s.staff_member_id, [])
    shiftsByStaff.get(s.staff_member_id)!.push(s)
  }

  const staffIds = [...shiftsByStaff.keys()]
  const { data: staffList, error: staffErr } = staffIds.length > 0
    ? await supabase.from('staff_members').select('id,first_name,preferred_name,mobile,personal_email,work_email').in('id', staffIds).eq('business_id', bid)
    : { data: [], error: null }
  if (staffErr) return NextResponse.json({ error: staffErr.message }, { status: 500 })

  let notified = 0
  const unreached: string[] = []
  for (const sm of staffList ?? []) {
    if (!tell.has(String(sm.id))) continue
    const staffShifts = shiftsByStaff.get(String(sm.id)) ?? []
    if (!staffShifts.length) continue
    const name = String((sm as Record<string,unknown>).preferred_name ?? (sm as Record<string,unknown>).first_name ?? '')
    let delivered = false

    const mobile = (sm as Record<string,unknown>).mobile as string | null
    if (mobile) {
      const shiftText = [...staffShifts].sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime())
        .map(s => shiftSmsText(s, venueTz)).join(', ') // REPAIR-6 P7 — venue zone, same wording
      if (await sendShiftSMS(mobile, `Hi ${name}! ${bizName} roster w/c ${weekStart}: ${shiftText}.`.slice(0, 160))) delivered = true
    }

    const email = String((sm as Record<string,unknown>).work_email ?? (sm as Record<string,unknown>).personal_email ?? '')
    if (email) {
      if (await sendShiftEmail(email, name, bizName, weekStart, staffShifts, venueTz)) delivered = true
    }
    // LIVE-REPAIR-4 — a staff member counts as notified only when a send to them reported success.
    if (delivered) notified++
    else unreached.push(name)
  }

  try {
    await supabaseAdmin.from('aria_actions').insert({
      business_id: bid, category: 'staff',
      title: `Roster published: week of ${weekStart}`,
      recommendation: `${shifts.length} shifts, ${notified} staff notified. Cost: $${(summary.total_cost_cents / 100).toFixed(2)}`,
      expected_impact: (summary.total_cost_cents / 100).toFixed(2),
      confidence: 'high', status: 'completed', source: 'roster:publish', priority: 'medium',
      payload: { week_start: weekStart, shift_count: shifts.length, notified },
    })
  } catch (e) { console.error('[non-fatal]', e) }

  // TEAM-3 — the in-app roster notice goes out now, not within 15 minutes. This is what POST /api/staff/notices {sync:true} runs, called
  // here so all three publish screens get it, and a manager's publish too (that route is owner only). The roster is already saved.
  try { await syncNotices(bid) } catch (e) { console.error('[roster/publish] notice sync failed:', e instanceof Error ? e.message : String(e)) }

  return NextResponse.json({ ok: true, notified, summary, unchanged: shiftsByStaff.size - tell.size, unreached, removed })
}

export const POST = withErrorCapture('staff/roster/publish', _POST)
