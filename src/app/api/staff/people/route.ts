export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — people: private notes, check-ins, goals, dates, who reports to whom, and leaving. Owner only; a manager with every permission is refused too. */
import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logAuditEvent } from '@/lib/audit'
import { mutateDoc } from '@/lib/inbox/store'
import { teamGate } from '@/lib/staff/team-actor'
import { patchHr } from '@/lib/staff/person-hr'
import { todayFor } from '@/lib/staff/onboarding-store'
import { changeFile, comingUp, loadPeople, loadTeam, thanksByPerson, working } from '@/lib/staff/people-store'
import { EMPTY_FILE, healthWords, HOW_ENDED, makesLoop, normalisePeople, orgTree, type PeopleDoc, type PersonFile } from '@/lib/staff/people'

const no = (error: string, status = 400) => NextResponse.json({ error }, { status })
async function _GET() {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const bid = g.actor.businessId, today = await todayFor(bid)
  const [team, doc, thanks, due, outletQ] = await Promise.all([loadTeam(bid), loadPeople(bid), thanksByPerson(bid, today), comingUp(bid, today, 60), supabaseAdmin.from('pos_outlets').select('id,name').eq('business_id', bid).eq('is_active', true).order('name')])
  if (outletQ.error) return no(outletQ.error.message, 500)
  const outlets = (outletQ.data ?? []) as Array<{ id: string; name: string }>, siteName = (id: string) => outlets.find(o => o.id === id)?.name
  const now = team.filter(working)
  return NextResponse.json({
    today, settings: doc.settings, due, outlets, how_ended: HOW_ENDED,
    people: now.map(p => ({ id: p.id, name: p.name, first: p.first, position: p.position, start_date: p.start_date, paused: p.status === 'on_leave', reports_to: p.reports_to, thanks: thanks ? thanks[p.id] ?? 0 : null, file: doc.people[p.id] ?? EMPTY_FILE })),
    org: orgTree(now.map(p => ({ id: p.id, name: p.name, position: p.position, reports_to: p.reports_to, outlets: p.outlets.flatMap(o => siteName(o) ?? []) }))),
    left: team.filter(p => !working(p) && doc.people[p.id]?.leaving).map(p => ({ id: p.id, name: p.name, leaving: doc.people[p.id].leaving })),
  })
}

const YMD = z.string().regex(/^\d{4}-\d{2}-\d{2}$/), who = { staff_member_id: z.string() }, words = (n: number) => z.string().trim().max(n), id = z.string().uuid()
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('settings'), exit_list: z.array(words(120)).max(20).optional(), checkin_weeks: z.number().int().min(1).max(52).nullable().optional() }),
  z.object({ action: z.literal('note'), ...who, text: words(1500).min(1) }),
  z.object({ action: z.literal('checkin'), ...who, on: YMD, kind: z.enum(['checkin', 'review']), went_well: words(1500), work_on: words(1500), next_on: YMD.nullable(), share: z.boolean() }),
  z.object({ action: z.literal('share_checkin'), ...who, id }),
  z.object({ action: z.literal('goal'), ...who, text: words(300).min(2), by: YMD.nullable(), share: z.boolean() }),
  z.object({ action: z.literal('goal_done'), ...who, id, done: z.boolean() }),
  z.object({ action: z.literal('date'), ...who, what: words(120).min(2), on: YMD }),
  z.object({ action: z.literal('date_done'), ...who, id }),
  z.object({ action: z.literal('probation'), ...who, ends: YMD }), z.object({ action: z.literal('probation_outcome'), ...who, staying: z.boolean(), ends: YMD.nullable() }),
  z.object({ action: z.literal('reports_to'), ...who, boss: z.string().nullable() }),
  z.object({ action: z.literal('pause'), ...who, back_on: YMD.nullable() }), z.object({ action: z.literal('unpause'), ...who }),
  z.object({ action: z.literal('leaving'), ...who, last_day: YMD, how: z.enum(HOW_ENDED), ended_by: words(80).min(2) }),
  z.object({ action: z.literal('leaving_tick'), ...who, index: z.number().int().min(0).max(19), done: z.boolean() }),
  z.object({ action: z.literal('leaving_cancel'), ...who }), z.object({ action: z.literal('leaving_finish'), ...who }),
])
async function _POST(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Action)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, bid = g.actor.businessId, now = new Date().toISOString()
  if (b.action === 'settings') {
    const { action: _a, ...patch } = b
    const { doc } = await mutateDoc<PeopleDoc>(bid, 'team_people', normalisePeople, d => ({ doc: normalisePeople({ ...d, settings: { ...d.settings, ...patch } }) }))
    return NextResponse.json({ ok: true, settings: doc.settings })
  }
  const team = await loadTeam(bid), p = team.find(x => x.id === b.staff_member_id && working(x))
  if (!p) return no('That person is not on your team.', 404)
  const today = await todayFor(bid)
  const health = b.action === 'note' ? healthWords(b.text) : b.action === 'checkin' ? healthWords(b.went_well, b.work_on) : b.action === 'goal' ? healthWords(b.text) : b.action === 'date' ? healthWords(b.what) : null
  if (health) return no(health)
  if (b.action === 'checkin' && b.on > today) return no('A check-in is written up after it happens. Put the next one in “Next check-in”.')
  if (b.action === 'checkin' && b.next_on && b.next_on <= b.on) return no('The next check-in is before this one.')
  if (b.action === 'checkin' && !b.went_well && !b.work_on) return no('Write at least one line.')
  if (b.action === 'reports_to') {
    if (b.boss && !team.some(x => x.id === b.boss && working(x))) return no('That manager is not on your team.')
    if (makesLoop(team, p.id, b.boss)) return no(`${p.first} is already above that person, so they cannot also report to them.`)
    const r = await patchHr(bid, p.id, { reports_to: b.boss })
    return 'error' in r ? no(r.error, r.status) : NextResponse.json({ ok: true })
  }
  if (b.action === 'leaving_finish') {
    const f = (await loadPeople(bid)).people[p.id]?.leaving
    if (!f) return no('Start their leaving first.')
    if (f.last_day > today) return no(`Their last day is ${f.last_day.split('-').reverse().join('/')}. Do this on or after it.`)
    const logged = await logAuditEvent(supabaseAdmin, { businessId: bid, userId: g.actor.userId, action: 'team.left', resourceType: 'staff_member', resourceId: p.id, request: req, metadata: { last_day: f.last_day, how: f.how, ended_by: f.ended_by } })
    if (logged.error) return no('This could not be recorded, so nothing was changed. Try again.', 500)
    const { data, error } = await supabaseAdmin.from('staff_members').update({ status: 'terminated', end_date: f.last_day, portal_enabled: false, updated_at: now }).eq('id', p.id).eq('business_id', bid).select('id')
    if (error || !(data ?? []).length) return no('That could not be saved. Nothing was changed.', 500)
  }
  if (b.action === 'pause' || b.action === 'unpause') {
    const on = b.action === 'pause'
    if (b.action === 'pause' && b.back_on && b.back_on <= today) return no('The day they are back has to be after today.')
    const logged = await logAuditEvent(supabaseAdmin, { businessId: bid, userId: g.actor.userId, action: 'team.paused', resourceType: 'staff_member', resourceId: p.id, request: req, metadata: { paused: on, back_on: b.action === 'pause' ? b.back_on : null } })
    if (logged.error) return no('This could not be recorded, so nothing was changed. Try again.', 500)
    const { data, error } = await supabaseAdmin.from('staff_members').update({ status: on ? 'on_leave' : 'active', updated_at: now }).eq('id', p.id).eq('business_id', bid).in('status', on ? ['active', 'probation'] : ['on_leave']).select('id')
    if (error) return no(error.message, 500)
    if (!(data ?? []).length) return no(on ? `${p.first} is already paused.` : `${p.first} is already back.`, 409)
    if (b.action !== 'pause' || !b.back_on) return NextResponse.json({ ok: true })
  }
  const exitList = b.action === 'leaving' ? (await loadPeople(bid)).settings.exit_list : []
  const err = await changeFile(bid, p.id, (f): PersonFile | string => {
    switch (b.action) {
      case 'note': return { ...f, notes: [...f.notes, { id: randomUUID(), at: now, text: b.text }].slice(-300) }
      case 'checkin': return { ...f, checkins: [...f.checkins, { id: randomUUID(), on: b.on, kind: b.kind, went_well: b.went_well, work_on: b.work_on, next_on: b.next_on, shared_at: b.share ? now : null, reply: null, replied_at: null }].slice(-100) }
      case 'share_checkin': return f.checkins.some(c => c.id === b.id) ? { ...f, checkins: f.checkins.map(c => (c.id === b.id ? { ...c, shared_at: c.shared_at ?? now } : c)) } : 'That check-in was not found.'
      case 'goal': return { ...f, goals: [...f.goals, { id: randomUUID(), text: b.text, by: b.by, done_on: null, shared: b.share }].slice(-60) }
      case 'goal_done': return { ...f, goals: f.goals.map(x => (x.id === b.id ? { ...x, done_on: b.done ? today : null } : x)) }
      case 'date': return { ...f, dates: [...f.dates, { id: randomUUID(), what: b.what, on: b.on, done: false }].slice(-60) }
      case 'date_done': return { ...f, dates: f.dates.map(x => (x.id === b.id ? { ...x, done: true } : x)) }
      case 'probation': return { ...f, probation: { ends: b.ends, outcome: null } }
      case 'probation_outcome': return !f.probation ? 'No probation date is set.' : b.staying ? { ...f, probation: { ...f.probation, outcome: 'staying' } } : b.ends && b.ends > f.probation.ends ? { ...f, probation: { ends: b.ends, outcome: null } } : 'Pick a later date to make it longer.'
      case 'leaving': return { ...f, leaving: { last_day: b.last_day, how: b.how, ended_by: b.ended_by, list: f.leaving?.list ?? exitList.map(text => ({ text, done_on: null })), finished_at: null } }
      case 'leaving_tick': return f.leaving?.list[b.index] ? { ...f, leaving: { ...f.leaving, list: f.leaving.list.map((x, i) => (i === b.index ? { ...x, done_on: b.done ? today : null } : x)) } } : 'That line is no longer on the list.'
      case 'leaving_cancel': return { ...f, leaving: null }
      case 'pause': return { ...f, dates: [...f.dates, { id: randomUUID(), what: `${p.first} is due back from a pause. Press “They are back”`, on: b.back_on!, done: false }].slice(-60) }
      case 'leaving_finish': return f.leaving ? { ...f, leaving: { ...f.leaving, finished_at: now } } : f
      default: return 'That is not something this page can do.'
    }
  })
  return err ? no(err, 409) : NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/people', _GET)
export const POST = withErrorCapture('staff/people', _POST)
