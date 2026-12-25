/**
 * Publishing a week: save it, then tell the people whose shifts are new or changed. TEAM-5 moved it here from the publish route, unchanged, so
 * the roster that publishes itself does exactly what the owner's button does. Server only; the caller has checked the business and the right.
 */
import { sendSMS } from '@/lib/clicksend'
import type { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { syncNotices } from './notices-store'
import { summariseRoster, type ShiftEntry } from './roster'
import { shiftNoticeParts, shiftSmsText } from './roster-notify'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { removedShifts, usableShifts } from './roster-shape'
import { toldKey } from './roster-check'
import { carryAnswers, peopleToTell } from './shift-answers'
import { mondayOf } from './schedule-week'
import { readWeek, saveWeek, type SaveWeekResult } from './roster-store'
import { checkWeek, stopped } from './roster-check-load'
import { loadTeamRules } from './team-rules'
import type { Author } from './roster-history'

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

export interface PublishInput { db: ReturnType<typeof createServerSupabaseClient> | typeof supabaseAdmin; bid: string; weekStart: string; shifts: unknown; site: string | null; notifyAll: boolean; /** Whose tap it was, for the week's history. */ by?: Author; /** Aria is publishing by itself. Staff see that on the shift. */ auto?: boolean; /** TEAM-7 — `shifts` is a page's own copy of the week: it is not published over changes that page has not seen (saveWeek). */ guarded?: boolean; /** TEAM-7 — the week as that page loaded it. */ base?: unknown }
export async function publishWeek(i: PublishInput): Promise<{ status: number; body: Record<string, unknown> }> {
  const { bid, weekStart, site } = i, supabase = i.db as typeof supabaseAdmin
  const { data: biz, error: bizErr } = await supabase.from('businesses').select('name').eq('id', bid).maybeSingle()
  if (bizErr) console.error('[roster/publish] business name not read:', bizErr.message)   // the message then says "Your employer"
  const bizName = (biz as { name?: string } | null)?.name ?? 'Your employer'
  const venueTz = await resolveBusinessTimezone(bid)
  // ROSTER-ONE — staff are told only about shifts they can open: the stored shape, or a 400.
  const { shifts, skipped } = usableShifts(i.shifts, venueTz)
  if (skipped) return { status: 400, body: { error: `${skipped} of these shifts have no person or no valid start and end time. Fix them, then publish.` } }
  const summary = summariseRoster(shifts, { timezone: venueTz })

  // TEAM-3 — a stop the owner switched on themselves (Staff, Roster rules). With none on, nothing here refuses a publish.
  try {
    const rules = await loadTeamRules(bid)
    if (rules.block_lapsed || rules.block_rest || rules.block_over_38 || rules.block_training) {
      const no = stopped((await checkWeek(bid, weekStart, shifts, site)).breaches, rules)
      if (no.length) return { status: 409, body: { error: `Not published, because of your own roster rules. ${no.map(b => b.text).join(' ')} Change the shift, or switch the rule off in Roster rules.`, stops: no.map(b => b.text) } }
    }
  } catch (e) { return { status: 500, body: { error: e instanceof Error ? e.message : 'The roster could not be checked.' } } }

  // LIVE-REPAIR-4 C1 — a roster that was not saved must not be announced to staff.
  // TEAM-1 — publishing a small change texted the whole team again. Who needs telling is worked out from what each person was last told.
  const tell = new Set<string>(), removed: Array<{ staff_id: string; name: string; day: string }> = []
  let saved: SaveWeekResult
  try {
    const before = await readWeek(supabase, bid, mondayOf(weekStart), venueTz, site)
    for (const id of i.notifyAll ? new Set(shifts.map(s => s.staff_member_id)) : peopleToTell(carryAnswers(before.shifts, shifts, { wasPublished: before.published, at: '' }).filter(s => !s.absent))) tell.add(id)
    saved = await saveWeek(supabase, {
      stamp: ({ auto_published: _was, ...s }) => ({ ...s, told: toldKey(s), ...(i.auto ? { auto_published: true } : {}) }),
      businessId: bid, weekStart, timezone: venueTz, shifts, totalHours: summary.total_hours, totalCostCents: summary.total_cost_cents, status: 'published', outletId: site, replace: true, by: i.by ?? (i.auto ? { user_id: null, name: 'Aria, by itself' } : undefined),
      guarded: i.guarded === true, strict: true, base: Array.isArray(i.base) ? usableShifts(i.base, venueTz).shifts : undefined,
    })
  } catch (e) {
    return { status: 500, body: { error: e instanceof Error ? e.message : 'Could not read the roster' } }
  }
  // TEAM-7 — the page was behind the saved week. Nothing was written and nobody is told; the page is asked to load the week again.
  if (!saved.ok && 'stale' in saved && saved.stale) return { status: 409, body: { error: saved.error, code: 'roster_changed', stale: saved.stale } }
  if (!saved.ok) return { status: 500, body: { error: 'error' in saved ? saved.error : 'The roster could not be saved.' } }
  // Someone whose shift was taken away sees it in the staff app. The text message wording has no line for that, so the owner is told who.
  const stillOn = new Set(shifts.map(s => s.staff_member_id + s.start_time))
  for (const g of removedShifts(saved.roster?.shifts)) {
    const { staff, name, from } = g.removed_shift
    if (!stillOn.has(staff + from) && Date.parse(from.slice(0, 10)) >= Date.now() - 86_400_000) removed.push({ staff_id: staff, name, day: shiftNoticeParts({ start_time: from, end_time: g.removed_shift.to }, venueTz, 'short').day })
  }

  const shiftsByStaff = new Map<string, ShiftEntry[]>()
  for (const s of Array.isArray(saved.roster?.shifts) ? usableShifts(saved.roster.shifts, venueTz).shifts : shifts) {
    if (s.absent) continue   // TEAM-5 — marked off it, so it is not in their message
    if (!shiftsByStaff.has(s.staff_member_id)) shiftsByStaff.set(s.staff_member_id, [])
    shiftsByStaff.get(s.staff_member_id)!.push(s)
  }

  const staffIds = [...shiftsByStaff.keys()]
  const { data: staffList, error: staffErr } = staffIds.length > 0
    ? await supabase.from('staff_members').select('id,first_name,preferred_name,mobile,personal_email,work_email').in('id', staffIds).eq('business_id', bid)
    : { data: [], error: null }
  if (staffErr) return { status: 500, body: { error: staffErr.message } }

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
    const { error: noteErr } = await supabaseAdmin.from('aria_actions').insert({
      business_id: bid, category: 'staff',
      title: `Roster published: week of ${weekStart}`,
      recommendation: `${shifts.length} shifts, ${notified} staff notified. Cost: $${(summary.total_cost_cents / 100).toFixed(2)}`,
      expected_impact: (summary.total_cost_cents / 100).toFixed(2),
      confidence: 'high', status: 'completed', source: 'roster:publish', priority: 'medium',
      payload: { week_start: weekStart, shift_count: shifts.length, notified },
    })
    if (noteErr) console.error('[roster/publish] the action was not recorded:', noteErr.message)
  } catch (e) { console.error('[non-fatal]', e) }

  // TEAM-3 — the in-app roster notice goes out now, not within 15 minutes. This is what POST /api/staff/notices {sync:true} runs, called
  // here so all three publish screens get it, and a manager's publish too (that route is owner only). The roster is already saved.
  try { await syncNotices(bid) } catch (e) { console.error('[roster/publish] notice sync failed:', e instanceof Error ? e.message : String(e)) }

  return { status: 200, body: { ok: true, notified, summary, unchanged: shiftsByStaff.size - tell.size, unreached, removed } }
}
