export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, zId } from '@/lib/api/validate'
import { requireOwner } from '@/lib/staff/owner-only'
import { noticeNow, ownerNotices, sendNow, syncNotices } from '@/lib/staff/notices-store'
import { askAbout } from '@/lib/staff/timesheet-query'
import { pushReady } from '@/lib/staff/staff-push'

/**
 * TEAM-2 — the owner's side of team notices.
 * GET  what staff did that the owner was told about, and the notices to staff that are waiting for their morning or
 *      their next work day.
 * POST { id, reason }  send one waiting notice now. "Urgent" is the owner's own choice; the reason is kept with it.
 * POST { sync: true }  look for anything new now (a screen that has just published a roster can call this).
 * POST { ask: { sheet_id, text } }  ask a person about one of their timesheets.
 */
const Body = z.object({ id: zId.nullish(), reason: z.string().max(300).nullish(), sync: z.boolean().nullish(), ask: z.object({ sheet_id: zId, text: z.string().max(400) }).nullish() }).passthrough()

async function _GET() {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  try { await syncNotices(o.business_id) } catch (e) { console.error('[staff/notices] sync failed:', (e as Error).message) }
  return NextResponse.json({ ...(await ownerNotices(o.business_id)), phones_can_buzz: pushReady() })
}

async function _POST(req: Request) {
  const o = await requireOwner()
  if (!o.ok) return NextResponse.json({ error: o.error }, { status: o.status })
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  if (b.id) {
    const r = await sendNow(o.business_id, String(b.id), String(b.reason ?? ''), o.user_id)
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: 409 })
  }
  if (b.ask) {
    // A question about one timesheet. It is kept on the timesheet and the person is told in their app, nowhere else.
    const err = await askAbout(o.business_id, String(b.ask.sheet_id), b.ask.text, o.user_id)
    if (err) return NextResponse.json({ error: err }, { status: 409 })
    await noticeNow(o.business_id)
    return NextResponse.json({ ok: true })
  }
  if (b.sync) return NextResponse.json({ ok: true, ...(await syncNotices(o.business_id)) })
  return NextResponse.json({ error: 'Nothing to do.' }, { status: 400 })
}

export const GET = withErrorCapture('staff/notices', _GET)
export const POST = withErrorCapture('staff/notices', _POST)
