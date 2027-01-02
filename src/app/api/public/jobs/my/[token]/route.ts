export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — an applicant's own page: where they are up to, pick an interview time, answer a trial or an offer, or withdraw. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { clientIp, rateLimit, tooManyRequests } from '@/lib/security/rate-limit'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { naiveWall } from '@/lib/staff/roster-shape'
import { appFromToken, changeApp } from '@/lib/staff/hiring-store'
import { applicantWords, isClosed, type Application } from '@/lib/staff/hiring'

type Ctx = { params: Promise<{ token: string }> | { token: string } }
const no = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { 'cache-control': 'no-store' } })
const GONE = 'This link no longer works. Contact the business you applied to.'
const view = (a: Application, job: string | null, business: string) => ({
  business, job, first_name: a.name.split(' ')[0], stage_words: applicantWords(a, business), closed: isClosed(a.stage), applied_at: a.at,
  interview: a.stage === 'interview' ? a.interview : null, trial: a.stage === 'trial' && a.trial ? { start: a.trial.start, end: a.trial.end, rate_cents: a.trial.rate_cents, place: a.trial.place, answer: a.trial.answer } : null, offer: a.stage === 'offer' || a.stage === 'hired' ? a.offer : null,
})
async function _GET(req: Request, { params }: Ctx) {
  const rl = await rateLimit('applicant:' + clientIp(req), 60, 900, { failClosed: false })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const a = await appFromToken((await params).token)
  return a ? NextResponse.json(view(a.app, a.job?.title ?? null, a.business.name), { headers: { 'cache-control': 'no-store' } }) : no(GONE, 404)
}
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('pick_time'), time: z.string() }), z.object({ action: z.literal('trial'), answer: z.enum(['yes', 'no']) }),
  z.object({ action: z.literal('offer'), answer: z.enum(['yes', 'no']) }), z.object({ action: z.literal('withdraw') }),
])
async function _POST(req: Request, { params }: Ctx) {
  const rl = await rateLimit('applicant-save:' + clientIp(req), 20, 900, { failClosed: true })
  if (!rl.allowed) return tooManyRequests(rl.retryAfter)
  const a = await appFromToken((await params).token)
  if (!a) return no(GONE, 404)
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, now = new Date().toISOString(), wall = naiveWall(now, await resolveBusinessTimezone(a.bid))
  const r = await changeApp(a.bid, a.app.id, (x, d) => {
    const did = (what: string, next: Partial<Application>): Application => ({ ...x, ...next, history: [...x.history, { at: now, by: 'applicant' as const, what }].slice(-60) })
    if (isClosed(x.stage)) return 'This application is closed.'
    if (b.action === 'withdraw') return did('Withdrew', { stage: 'withdrawn' })
    if (b.action === 'pick_time') {
      if (x.stage !== 'interview' || !x.interview?.times.includes(b.time)) return 'That time is no longer offered.'
      if (b.time <= wall) return 'That time has passed. Pick another one.'
      // One person per time: whoever taps first has it.
      if (Object.values(d.apps).some(o => o.id !== x.id && o.stage === 'interview' && o.interview?.chosen === b.time)) return 'Someone has just taken that time. Pick another one.'
      return did('Picked an interview time', { interview: { ...x.interview, chosen: b.time } })
    }
    if (b.action === 'trial') return x.stage === 'trial' && x.trial && !x.trial.answer ? did(`Said ${b.answer} to the trial shift`, { trial: { ...x.trial, answer: b.answer } }) : 'You have already answered this.'
    return x.stage === 'offer' && x.offer && !x.offer.answer ? did(`Said ${b.answer} to the offer`, { offer: { ...x.offer, answer: b.answer, answered_at: now } }) : 'You have already answered this.'
  })
  return 'error' in r ? no(r.error, r.status) : NextResponse.json({ ok: true, ...view(r.app, a.job?.title ?? null, a.business.name) })
}
export const GET = withErrorCapture('public/jobs/my', _GET)
export const POST = withErrorCapture('public/jobs/my', _POST)
