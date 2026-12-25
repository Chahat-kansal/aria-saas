export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateBody, validateQuery, zId } from '@/lib/api/validate'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { listNotices, markNoticesRead, quietModeOf, syncNotices } from '@/lib/staff/notices-store'
import { countNew } from '@/lib/staff/unread'
import { readOwnFields, saveOwnField } from '@/lib/staff/own-fields'
import { publicPushKey, removeStaffDevice, saveStaffDevice, staffDevices } from '@/lib/staff/staff-push'

/**
 * TEAM-2 — the staff member's notices, and their own phone's notifications.
 * GET   ?count=1  how many new things they have. Otherwise their notices (anything new is noticed first), whether this venue can buzz phones, and their quiet setting.
 * PATCH mark read, or choose when the phone may buzz.
 * PUT   switch notifications on for this phone.  DELETE switch them off for this phone.
 */
const Ask = z.object({ count: z.string().max(5).optional() }).passthrough()
const Patch = z.object({ ids: z.array(zId).max(100).nullish(), all: z.boolean().nullish(), quiet: z.enum(['evenings', 'work_days']).nullish() }).passthrough()
const Sub = z.object({ subscription: z.object({ endpoint: z.string().url().max(1000), keys: z.object({ p256dh: z.string().min(10).max(300), auth: z.string().min(4).max(300) }).passthrough() }).passthrough() }).passthrough()
const Off = z.object({ endpoint: z.string().max(1000) }).passthrough()

async function _GET(req?: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // TEAM-8 — just the number, for the tab. The same count Home and the inbox give.
  const qp = req ? validateQuery(req, Ask) : null
  if (qp && 'error' in qp) return qp.error
  if (qp?.params.get('count')) return NextResponse.json({ count: await countNew(me.business_id, me.staff_member_id) })
  // A failed look for new notices must not hide the ones already there.
  try { await syncNotices(me.business_id) } catch (e) { console.error('[staff/portal/notices] sync failed:', (e as Error).message) }
  const [notices, own, key] = await Promise.all([listNotices(me.business_id, me.staff_member_id), readOwnFields(me.business_id, me.staff_member_id), Promise.resolve(publicPushKey())])
  const devices = key ? (await staffDevices(me.business_id, me.user_id)).map(d => d.endpoint) : []
  return NextResponse.json({ notices, unread: notices.filter(n => !n.read).length, quiet: quietModeOf(own), push: { key, devices } })
}

async function _PATCH(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, Patch)
  if ('error' in parsed) return parsed.error
  const b = parsed.data
  if (b.quiet) {
    const own = await readOwnFields(me.business_id, me.staff_member_id)
    const err = await saveOwnField(me.business_id, me.staff_member_id, 'notices', { ...(own.notices as object | undefined), quiet: b.quiet, set_at: new Date().toISOString() })
    if (err) return NextResponse.json({ error: err }, { status: 500 })
  }
  if (b.all || b.ids?.length) {
    const err = await markNoticesRead(me.business_id, me.staff_member_id, b.all ? 'all' : b.ids!.map(String))
    if (err) return NextResponse.json({ error: err }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}

async function _PUT(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!publicPushKey()) return NextResponse.json({ error: 'Notifications are not set up for this venue yet.' }, { status: 409 })
  const parsed = await validateBody(req, Sub)
  if ('error' in parsed) return parsed.error
  const s = parsed.data.subscription
  const err = await saveStaffDevice(me.business_id, me.user_id, { endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth })
  return err ? NextResponse.json({ error: err }, { status: 500 }) : NextResponse.json({ ok: true })
}

async function _DELETE(req: Request) {
  const me = await resolvePortalIdentity()
  if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = await validateBody(req, Off)
  if ('error' in parsed) return parsed.error
  const err = await removeStaffDevice(me.business_id, me.user_id, parsed.data.endpoint)
  return err ? NextResponse.json({ error: err }, { status: 500 }) : NextResponse.json({ ok: true })
}

export const GET = withErrorCapture('staff/portal/notices', _GET)
export const PATCH = withErrorCapture('staff/portal/notices', _PATCH)
export const PUT = withErrorCapture('staff/portal/notices', _PUT)
export const DELETE = withErrorCapture('staff/portal/notices', _DELETE)
