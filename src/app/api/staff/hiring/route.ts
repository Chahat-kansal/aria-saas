export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/**
 * TEAM-3 — hiring, the owner's side. Owner only. Every move of an application is one named action by a person; nothing here
 * runs on a timer, in bulk or from a score. Aria sends no message: the owner sends the link from their own phone.
 */
import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logAuditEvent } from '@/lib/audit'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { teamGate } from '@/lib/staff/team-actor'
import { loadAwardContext } from '@/lib/staff/roster'
import { AWARD_RULES } from '@/lib/staff/award-rules'
import { venueToday } from '@/lib/staff/schedule-week'
import { applicantUrl, businessById, changeApp, changeHiring, GAP_DAYS, jobsUrl, loadHiring, openGaps, summarise } from '@/lib/staff/hiring-store'
import { writeAd } from '@/lib/staff/staff-writer'
import { gapFit, isClosed, KIND_WORDS, normaliseHiring, protectedTopic, topicWords, type Application, type Job } from '@/lib/staff/hiring'

const no = (error: string, status = 400) => NextResponse.json({ error }, { status })
const YMD = /^\d{4}-\d{2}-\d{2}$/, WHEN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

async function _GET() {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const bid = g.actor.businessId
  const [d, b, gaps, ctx] = await Promise.all([loadHiring(bid), businessById(bid), openGaps(bid), loadAwardContext(bid)])
  if (!b) return no('No business', 400)
  // The least an adult on the lowest level can be paid, so a job ad below it is seen before it is seen by anyone else.
  const kinds = ctx.awards.length ? ctx.awards : (Object.keys(AWARD_RULES) as Array<keyof typeof AWARD_RULES>)
  const floors = kinds.map(k => ({ award: AWARD_RULES[k].name, cents: Math.round(Math.min(...AWARD_RULES[k].classifications.map(c => c.hourly)) * 100) }))
  const apps = Object.values(d.apps)
  return NextResponse.json({
    today: venueToday(ctx.timezone as string), business: { id: bid, name: b.name }, link: jobsUrl(b.slug), settings: d.settings, floors, gaps, gap_days: GAP_DAYS,
    jobs: Object.values(d.jobs).sort((x, y) => y.created_at.localeCompare(x.created_at)),
    // Oldest first, always: the order they applied in is the only order.
    applications: apps.sort((x, y) => x.at.localeCompare(y.at)).map(a => ({ ...a, file: a.file ? { kind: a.file.kind } : null, link: applicantUrl(bid, a), fit: gapFit(a.available, gaps), applied_before: apps.some(o => o.id !== a.id && o.at < a.at && o.email.toLowerCase() === a.email.toLowerCase()) })),
  })
}

const msg = z.string().trim().min(10).max(600).refine(s => s.includes('{{link}}'), 'Keep {{link}} in the message.')
const Settings = z.object({ on: z.boolean().optional(), ai_on: z.boolean().optional(), messages: z.object({ interview: msg, trial: msg, offer: msg }).optional() })
async function _PUT(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Settings)
  if ('error' in parsed) return parsed.error
  const { doc } = await changeHiring(g.actor.businessId, d => ({ doc: normaliseHiring({ ...d, settings: { ...d.settings, ...parsed.data } }) }))
  return NextResponse.json({ ok: true, settings: doc.settings })
}

const cents = z.number().int().min(100).max(50000), kind = z.enum(['casual', 'part_time', 'full_time']), app = { app_id: z.string().uuid() }, words = (max: number) => z.string().trim().max(max)
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('draft_job'), title: words(80).min(2), kind, notes: words(3000).min(20) }),
  z.object({ action: z.literal('save_job'), id: z.string().uuid().optional(), title: words(80).min(2), kind, about: words(3000), pay_from_cents: cents.nullable(), pay_to_cents: cents.nullable(), criteria: z.array(words(160)).max(8), questions: z.array(words(200)).max(6), over_18: z.boolean(), open: z.boolean() }),
  z.object({ action: z.literal('shortlist'), ...app }), z.object({ action: z.literal('back_to_new'), ...app }),
  z.object({ action: z.literal('note'), ...app, text: words(600).min(1) }),
  z.object({ action: z.literal('interview'), ...app, times: z.array(z.string().regex(WHEN)).min(1).max(8), place: words(200).min(2) }),
  z.object({ action: z.literal('trial'), ...app, start: z.string().regex(WHEN), end: z.string().regex(WHEN), rate_cents: cents, place: words(200).min(2) }),
  z.object({ action: z.literal('trial_seen'), ...app, text: words(1000).min(2) }),
  z.object({ action: z.literal('offer'), ...app, position: words(80).min(2), kind, start_date: z.string().regex(YMD), rate_cents: cents, words: words(1500) }),
  z.object({ action: z.literal('not_going_ahead'), ...app, reason: words(400).min(5), tell: z.boolean() }),
  z.object({ action: z.literal('summarise'), ...app }), z.object({ action: z.literal('new_link'), ...app }),
  z.object({ action: z.literal('added'), ...app, staff_member_id: z.string() }),
])
async function _POST(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const parsed = await validateBody(req, Action)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, bid = g.actor.businessId, now = new Date().toISOString()
  const stop = (texts: string[]) => { for (const t of texts) { const x = protectedTopic(t); if (x) return no(`“${t.slice(0, 60)}”: ${topicWords(x)}`) } return null }

  if (b.action === 'save_job') {
    const criteria = b.criteria.filter(Boolean), questions = b.questions.filter(Boolean), bad = stop([b.title, ...criteria, ...questions])
    if (bad) return bad
    if (b.pay_from_cents && b.pay_to_cents && b.pay_to_cents < b.pay_from_cents) return no('The top of the pay range is below the bottom.')
    const { result } = await changeHiring<string>(bid, d => {
      const was = b.id ? d.jobs[b.id] : undefined
      if (b.id && !was) return { doc: d, result: '' }
      // A question keeps its id while its words are the same, so answers already given stay beside it.
      const job: Job = { id: was?.id ?? randomUUID(), title: b.title, kind: b.kind, about: b.about, pay_from_cents: b.pay_from_cents, pay_to_cents: b.pay_to_cents, criteria, questions: questions.map(text => ({ id: was?.questions.find(q => q.text === text)?.id ?? randomUUID(), text })), over_18: b.over_18, open: b.open, created_at: was?.created_at ?? now }
      return { doc: { ...d, jobs: { ...d.jobs, [job.id]: job } }, result: job.id }
    })
    return result ? NextResponse.json({ ok: true, id: result }) : no('That job was not found.', 404)
  }

  if (b.action === 'draft_job') {
    if (!(await loadHiring(bid)).settings.ai_on) return no('AI help in hiring is off. Switch it on in Settings first.')
    const bad = protectedTopic(b.notes)
    if (bad) return no(topicWords(bad))
    const d = await writeAd(bid, b.title, KIND_WORDS[b.kind], b.notes)
    return d ? NextResponse.json({ ok: true, draft: d }) : no('Aria could not draft that just now. Your notes are still there.', 503)
  }

  const doc = await loadHiring(bid), cur = doc.apps[b.app_id]
  if (!cur) return no('That application was not found.', 404)
  const tz = await resolveBusinessTimezone(bid), today = venueToday(tz)
  if (b.action === 'summarise') {
    if (!doc.settings.ai_on) return no('Summaries are off. Switch them on in Settings first.')
    const job = doc.jobs[cur.job_id]
    if (!job?.criteria.length) return no('Write what you are looking for on the job first. A summary is only made against your own list.')
    const s = await summarise(bid, cur, job)
    if ('error' in s) return no(s.error, 502)
    const r = await changeApp(bid, cur.id, a => ({ ...a, summary: { at: now, rows: s.rows, left_out: s.left_out } }))
    return 'error' in r ? no(r.error, r.status) : NextResponse.json({ ok: true })
  }
  if (b.action === 'not_going_ahead') { const bad = stop([b.reason]); if (bad) return bad }
  if (b.action === 'note' || b.action === 'trial_seen') { const bad = stop([b.text]); if (bad) return bad }
  if (b.action === 'interview' && b.times.some(t => t.slice(0, 10) < today)) return no('One of those times has already passed.')
  if (b.action === 'trial' && (b.end <= b.start || b.start.slice(0, 10) < today)) return no('Check the trial shift’s start and finish.')
  if (b.action === 'trial' && Date.parse(b.end + 'Z') - Date.parse(b.start + 'Z') > 12 * 3600_000) return no('A trial shift is one shift. That is more than 12 hours.')
  if (b.action === 'offer' && b.start_date < today) return no('The start date has already passed.')
  if (b.action === 'added') {
    const { data, error } = await supabaseAdmin.from('staff_members').select('id').eq('id', b.staff_member_id).eq('business_id', bid).limit(1).maybeSingle()
    if (error) return no('That could not be saved. Try again.', 500)
    if (!data) return no('That person is not on your team.', 404)
  }
  const LABEL: Record<string, string> = { shortlist: 'Shortlisted', back_to_new: 'Moved back to new', interview: 'Asked to an interview', trial: 'Offered a paid trial shift', trial_seen: 'Trial shift notes written', offer: 'Offered the job', not_going_ahead: 'Not going ahead', new_link: 'New private link made', added: 'Added to the team' }
  if (LABEL[b.action]) {
    const logged = await logAuditEvent(supabaseAdmin, { businessId: bid, userId: g.actor.userId, action: 'team.hiring', resourceType: 'application', resourceId: cur.id, request: req, metadata: { what: LABEL[b.action] } })
    if (logged.error) return no('This could not be recorded, so it was not done. Try again.', 500)
  }
  const r = await changeApp(bid, cur.id, a => {
    if (a.stage === 'withdrawn' && b.action !== 'note') return `${a.name} has withdrawn.`
    if (isClosed(a.stage) && !['note', 'back_to_new', 'new_link', 'added'].includes(b.action)) return 'This application is closed. Move it back to new first.'
    const did = (next: Partial<Application>): Application => ({ ...a, ...next, history: [...a.history, { at: now, by: 'owner' as const, what: LABEL[b.action] ?? '' }].slice(-60) })
    switch (b.action) {
      case 'note': return { ...a, notes: [...a.notes, { at: now, text: b.text }].slice(-30) }
      case 'shortlist': return did({ stage: 'shortlisted' })
      case 'back_to_new': return a.staff_member_id ? 'They are already on your team.' : did({ stage: 'new', reason: null, told: false })
      case 'interview': return did({ stage: 'interview', interview: { times: [...new Set(b.times)].sort(), place: b.place, chosen: null } })
      case 'trial': return did({ stage: 'trial', trial: { start: b.start, end: b.end, rate_cents: b.rate_cents, place: b.place, answer: null, seen: '' } })
      case 'trial_seen': return a.trial ? did({ trial: { ...a.trial, seen: b.text } }) : 'There was no trial shift.'
      case 'offer': return did({ stage: 'offer', offer: { position: b.position, kind: b.kind, start_date: b.start_date, rate_cents: b.rate_cents, words: b.words, answer: null, answered_at: null } })
      case 'not_going_ahead': return did({ stage: 'not_going_ahead', reason: b.reason, told: b.tell })
      case 'new_link': return did({ v: a.v + 1 })
      case 'added': return a.staff_member_id ? 'They are already on your team.' : did({ staff_member_id: b.staff_member_id, ...(a.offer?.answer === 'yes' ? { stage: 'hired' as const } : {}) })
      default: return 'That is not something this page can do.'
    }
  })
  return 'error' in r ? no(r.error, r.status) : NextResponse.json({ ok: true, link: applicantUrl(bid, r.app) })
}
export const GET = withErrorCapture('staff/hiring', _GET)
export const PUT = withErrorCapture('staff/hiring', _PUT)
export const POST = withErrorCapture('staff/hiring', _POST)
