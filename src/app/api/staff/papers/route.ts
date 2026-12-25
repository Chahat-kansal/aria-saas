export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** TEAM-2 — the owner's first days and recipe sign-offs. Owner only. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody } from '@/lib/api/validate'
import { logAuditEvent } from '@/lib/audit'
import { todayFor } from '@/lib/staff/onboarding-store'
import { requireOwner } from '@/lib/staff/owner-only'
import { ownerPapers, saveWelcome, setRecipes, setStart, signOff, teamOf } from '@/lib/staff/team-papers-store'

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('welcome'), words: z.string().max(1000), video: z.string().max(500), tasks: z.array(z.object({ id: z.string().min(1).max(40), title: z.string().trim().min(1).max(120) })).max(15) }),
  z.object({ action: z.literal('start'), staff_id: z.string(), buddy_id: z.string().nullable(), on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  z.object({ action: z.literal('end_start'), staff_id: z.string() }),
  z.object({ action: z.literal('recipes'), on: z.boolean() }),
  z.object({ action: z.literal('sign_off'), staff_id: z.string(), recipe_id: z.string().uuid(), yes: z.boolean(), words: z.string().max(300).default('') }),
])
const no = (error: string, status = 400) => NextResponse.json({ error }, { status })

async function _GET() {
  const o = await requireOwner()
  if (!o.ok) return no(o.error, o.status)
  return NextResponse.json(await ownerPapers(o.business_id, await todayFor(o.business_id), o.user_id))
}
async function _POST(req: Request) {
  const o = await requireOwner()
  if (!o.ok) return no(o.error, o.status)
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data, bid = o.business_id, team = b.action === 'start' || b.action === 'end_start' || b.action === 'sign_off' ? await teamOf(bid) : []
  if ('staff_id' in b && !team.some(p => p.id === b.staff_id)) return no('That person is not on your team.', 404)
  if (b.action === 'start' && b.buddy_id && (b.buddy_id === b.staff_id || !team.some(p => p.id === b.buddy_id))) return no('Pick someone else on the team as the buddy.')
  const err = b.action === 'welcome' ? await saveWelcome(bid, b)
    : b.action === 'start' ? await setStart(bid, b.staff_id, { buddy_id: b.buddy_id, on: b.on }) : b.action === 'end_start' ? await setStart(bid, b.staff_id, null) : b.action === 'recipes' ? await setRecipes(bid, b.on)
      : await signOff(bid, { staff_id: b.staff_id, recipe_id: b.recipe_id, yes: b.yes, words: b.words, by: team.find(p => p.user_id === o.user_id)?.id ?? null })
  if (err) return no(err, 409)
  if (b.action === 'sign_off') {
    const l = await logAuditEvent(supabaseAdmin, { businessId: bid, userId: o.user_id, action: 'team.sign_off', resourceType: 'staff_member', resourceId: b.staff_id, request: req, metadata: { recipe_id: b.recipe_id, yes: b.yes } })
    if (l.error) console.error('[staff/papers] not logged:', l.error)
  }
  return NextResponse.json({ ok: true })
}
export const GET = withErrorCapture('staff/papers', _GET)
export const POST = withErrorCapture('staff/papers', _POST)
