export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — a staff member's own check-ins and goals: only what the owner chose to share, and their own words back. The owner's notes are never read here. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { todayFor } from '@/lib/staff/onboarding-store'
import { changeFile, loadPeople } from '@/lib/staff/people-store'
import { EMPTY_FILE, healthWords, sharedWith } from '@/lib/staff/people'

async function _GET() {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json(sharedWith((await loadPeople(me.business_id)).people[me.staff_member_id] ?? EMPTY_FILE))
}
const Body = z.discriminatedUnion('action', [z.object({ action: z.literal('reply'), id: z.string().uuid(), text: z.string().trim().min(1).max(1500) }), z.object({ action: z.literal('goal'), id: z.string().uuid(), done: z.boolean() })])
async function _POST(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, today = await todayFor(me.business_id)
  const health = b.action === 'reply' && healthWords(b.text)
  if (health) return NextResponse.json({ error: 'This mentions health. Aria does not keep health details. Talk to your manager about that in person.' }, { status: 400 })
  const err = await changeFile(me.business_id, me.staff_member_id, f => {
    if (b.action === 'goal') return f.goals.some(g => g.id === b.id && g.shared) ? { ...f, goals: f.goals.map(g => (g.id === b.id ? { ...g, done_on: b.done ? today : null } : g)) } : 'That goal was not found.'
    return f.checkins.some(c => c.id === b.id && c.shared_at) ? { ...f, checkins: f.checkins.map(c => (c.id === b.id ? { ...c, reply: b.text, replied_at: new Date().toISOString() } : c)) } : 'That check-in was not found.'
  })
  return err ? NextResponse.json({ error: err }, { status: 404 }) : NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/portal/checkins', _GET)
export const POST = withErrorCapture('staff/portal/checkins', _POST)
