export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery } from '@/lib/api/validate'
import { loadPeople, makeHandOver, mayWords, privateIn } from '@/lib/owner-app/hand-over'
import { ownerMember } from '@/lib/staff/chat'
import { HANDOVER, sendStaffMessage } from '@/lib/staff/messages'
import { pushToStaff } from '@/lib/staff/staff-push'

/** M276 — GET makes the hand-over and sends nothing. POST sends exactly the words the owner had on screen, to the one person they chose. */
const Body = z.object({ business_id: z.string().uuid(), id: z.string().uuid(), to: z.string().uuid(), body: z.string().trim().min(1).max(12_000), /** The "what you may approve" part that was on screen. */ may: z.string().max(2000) })
const Query = z.object({ business_id: z.string().uuid() })
const say = (error: string, status: number) => NextResponse.json({ error }, { status })
/** The owner of this business. A till login or a staff login of it is not. */
async function owner(businessId: string | null): Promise<string | NextResponse> {
  const { data: { user } } = await createServerSupabaseClient().auth.getUser()
  if (!user) return say('You have been signed out. Sign in and try again.', 401)
  const { data, error } = await supabaseAdmin.from('businesses').select('id').eq('id', businessId ?? '').eq('user_id', user.id).maybeSingle()
  if (error) return say('This could not be checked. Please try again.', 500)
  return data ? user.id : say('Only the owner can do this.', 403)
}
async function _GET(req: Request) {
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  const id = q.params.get('business_id'), me = await owner(id)
  if (me instanceof NextResponse) return me
  const h = await makeHandOver(id!, me)
  return NextResponse.json({ today: h.today, body: h.body, people: h.people.map(({ may, ...p }) => ({ ...p, may_text: mayWords(p.name, may) })) }, { headers: { 'Cache-Control': 'no-store' } })
}
async function _POST(req: Request) {
  const b = await validateBody(req, Body); if ('error' in b) return b.error
  const d = b.data, me = await owner(d.business_id); if (me instanceof NextResponse) return me
  const person = (await loadPeople(d.business_id, me)).find(p => p.id === d.to)
  if (!person) return say('That person is not on your team.', 404)
  if (!person.app) return say(`${person.name} does not have the staff app. Copy or share it instead.`, 400)
  if (mayWords(person.name, person.may) !== d.may) return say('What they may approve has changed since you looked. Open this again and check it.', 409)
  const bad = privateIn(d.body); if (bad) return say(bad, 400)
  const sent = await sendStaffMessage({ id: d.id, businessId: d.business_id, senderId: await ownerMember(d.business_id, me), recipientId: person.id, subject: HANDOVER, body: `${d.body}\n\n${d.may}`, isBroadcast: false })
  if (!sent) {
    const { data, error } = await supabaseAdmin.from('staff_messages').select('id').eq('id', d.id).eq('business_id', d.business_id).maybeSingle()
    return !error && data ? NextResponse.json({ ok: true, already: true }) : say('It was not sent. Please try again.', 500)
  }
  const { data: u, error: ue } = await supabaseAdmin.from('staff_members').select('user_id').eq('id', person.id).eq('business_id', d.business_id).maybeSingle()
  if (ue) console.error('[hand-over] no push, login not read:', ue.message)
  const buzzed = u?.user_id ? await pushToStaff(d.business_id, String(u.user_id), { title: 'The owner has handed the shop to you for today', body: 'Open it to see what is on.', url: '/staff/portal/messages', tag: 'hand-over' }).catch(() => 0) : 0
  return NextResponse.json({ ok: true, buzzed: buzzed > 0 }, { status: 201 })
}
export const GET = withErrorCapture('owner/hand-over', _GET)
export const POST = withErrorCapture('owner/hand-over', _POST)
